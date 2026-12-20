import { stripComments } from "../../shaders/program.ts";

export type Scalar = "f32" | "i32" | "u32";

export interface SharedVar {
  readonly name: string;
  readonly scalar: Scalar;
  readonly width: number;
  readonly atomic: boolean;
  readonly dims: readonly number[];
  readonly length: number;
  readonly count: number;
  readonly offset: number;
}

export interface Plan {
  readonly code: string;
  readonly vars: readonly SharedVar[];
  readonly skipped: readonly string[];
  readonly total: number;
  readonly sites: number;
  readonly size: readonly [number, number, number] | null;
}

export const MAX_STEPS = 24;
export const HEADER = 8;
const MAX_ELEMENTS = 4096;

const BUILTINS = {
  global_invocation_id: "vec3u",
  local_invocation_id: "vec3u",
  workgroup_id: "vec3u",
  local_invocation_index: "u32",
  num_workgroups: "vec3u",
} as const;

type Builtin = keyof typeof BUILTINS;

interface TypeInfo {
  readonly scalar: Scalar;
  readonly width: number;
  readonly atomic: boolean;
  readonly dims: readonly number[];
}

function closing(code: string, open: number, a: string, b: string): number {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    const ch = code[i];
    if (ch === a) depth++;
    else if (ch === b) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitTop(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "(" || ch === "<" || ch === "[") depth++;
    else if (ch === ")" || ch === ">" || ch === "]") depth--;
    else if (ch === "," && depth === 0) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  out.push(text.slice(start));
  return out.map((s) => s.trim()).filter((s) => s.length > 0);
}

export function constants(code: string): Map<string, string> {
  const map = new Map<string, string>();
  const re = /\b(?:const|override)\s+([A-Za-z_]\w*)\s*(?::\s*[A-Za-z_][\w<>]*\s*)?=\s*([^;]+);/g;
  for (const m of code.matchAll(re)) if (!map.has(m[1]!)) map.set(m[1]!, m[2]!.trim());
  return map;
}

export function evaluate(expr: string, consts: ReadonlyMap<string, string>, depth = 0): number | null {
  if (depth > 8) return null;
  const tokens = expr.match(/0[xX][0-9a-fA-F]+[iu]?|\d+(?:\.\d+)?[iuf]?|[A-Za-z_]\w*|[-+*/%()]/g);
  if (!tokens || tokens.join("") !== expr.replace(/\s+/g, "")) return null;
  let i = 0;
  const peek = (): string | undefined => tokens[i];
  const primary = (): number | null => {
    const t = tokens[i++];
    if (t === undefined) return null;
    if (t === "(") {
      const v = sum();
      return tokens[i++] === ")" ? v : null;
    }
    if (t === "-") {
      const v = primary();
      return v === null ? null : -v;
    }
    if (/^0[xX]/.test(t)) return parseInt(t.replace(/[iu]$/, ""), 16);
    if (/^\d/.test(t)) return Number(t.replace(/[iuf]$/, ""));
    if ((t === "u32" || t === "i32") && peek() === "(") {
      i++;
      const v = sum();
      return tokens[i++] === ")" && v !== null ? Math.trunc(v) : null;
    }
    const e = consts.get(t);
    return e === undefined ? null : evaluate(e, consts, depth + 1);
  };
  const product = (): number | null => {
    let v = primary();
    while (v !== null && (peek() === "*" || peek() === "/" || peek() === "%")) {
      const op = tokens[i++];
      const r = primary();
      if (r === null || (op !== "*" && r === 0)) return null;
      v = op === "*" ? v * r : op === "/" ? Math.trunc(v / r) : v % r;
    }
    return v;
  };
  const sum = (): number | null => {
    let v = product();
    while (v !== null && (peek() === "+" || peek() === "-")) {
      const op = tokens[i++];
      const r = product();
      if (r === null) return null;
      v = op === "+" ? v + r : v - r;
    }
    return v;
  };
  const v = sum();
  return v !== null && i === tokens.length && Number.isFinite(v) ? v : null;
}

const SCALARS: Record<string, Scalar> = { f: "f32", i: "i32", u: "u32" };

function aliases(code: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of code.matchAll(/\balias\s+([A-Za-z_]\w*)\s*=\s*([^;]+);/g)) map.set(m[1]!, m[2]!.trim());
  return map;
}

function parseType(text: string, consts: ReadonlyMap<string, string>, named: ReadonlyMap<string, string>, depth = 0): TypeInfo | null {
  const t = text.trim();
  const alias = named.get(t);
  if (alias !== undefined) return depth > 8 ? null : parseType(alias, consts, named, depth + 1);
  const arr = /^array\s*<([\s\S]*)>$/.exec(t);
  if (arr) {
    const parts = splitTop(arr[1]!);
    if (parts.length !== 2) return null;
    const elem = parseType(parts[0]!, consts, named, depth + 1);
    const n = evaluate(parts[1]!, consts);
    if (!elem || n === null || n <= 0) return null;
    return { ...elem, dims: [n, ...elem.dims] };
  }
  let m = /^atomic\s*<\s*(u32|i32)\s*>$/.exec(t);
  if (m) return { scalar: m[1] as Scalar, width: 1, atomic: true, dims: [] };
  m = /^(f32|i32|u32)$/.exec(t);
  if (m) return { scalar: m[1] as Scalar, width: 1, atomic: false, dims: [] };
  m = /^vec([234])([fiu])$/.exec(t);
  if (m) return { scalar: SCALARS[m[2]!]!, width: Number(m[1]), atomic: false, dims: [] };
  m = /^vec([234])\s*<\s*(f32|i32|u32)\s*>$/.exec(t);
  if (m) return { scalar: m[2] as Scalar, width: Number(m[1]), atomic: false, dims: [] };
  return null;
}

export function workgroupVars(code: string): { vars: SharedVar[]; skipped: string[] } {
  const clean = stripComments(code);
  const consts = constants(clean);
  const named = aliases(clean);
  const vars: SharedVar[] = [];
  const skipped: string[] = [];
  let offset = 0;
  for (const m of clean.matchAll(/\bvar\s*<\s*workgroup\s*>\s*([A-Za-z_]\w*)\s*:\s*([^;]+);/g)) {
    const info = parseType(m[2]!, consts, named);
    if (!info) {
      skipped.push(m[1]!);
      continue;
    }
    const length = info.dims.reduce((a, b) => a * b, 1);
    const count = Math.min(length, MAX_ELEMENTS - offset);
    if (count <= 0) {
      skipped.push(m[1]!);
      continue;
    }
    vars.push({ name: m[1]!, ...info, length, count, offset });
    offset += count;
  }
  return { vars, skipped };
}

function access(v: SharedVar, index: string): string {
  let out = v.name;
  for (let k = 0; k < v.dims.length; k++) {
    const inner = v.dims.slice(k + 1).reduce((a, b) => a * b, 1);
    const part = inner === 1 ? index : `(${index} / ${inner}u)`;
    out += k === 0 && inner !== 1 ? `[${part}]` : `[${part} % ${v.dims[k]}u]`;
  }
  return v.atomic ? `atomicLoad(&${out})` : out;
}

function encode(v: SharedVar, value: string): string {
  if (v.width === 1) return `vec4u(bitcast<u32>(${value}), 0u, 0u, 0u)`;
  if (v.width === 2) return `vec4u(bitcast<vec2u>(${value}), 0u, 0u)`;
  if (v.width === 3) return `vec4u(bitcast<vec3u>(${value}), 0u)`;
  return `bitcast<vec4u>(${value})`;
}

export function workgroupSize(code: string): [number, number, number] | null {
  const clean = stripComments(code);
  const m = /@compute\b[\s\S]*?\bfn\s+([A-Za-z_]\w*)\s*\(/.exec(clean);
  if (!m) return null;
  const start = Math.max(clean.lastIndexOf(";", m.index), clean.lastIndexOf("}", m.index)) + 1;
  const region = clean.slice(start, m.index + m[0].length);
  const at = /@workgroup_size\s*\(/.exec(region);
  if (!at) return null;
  const open = start + at.index + at[0].length - 1;
  const close = closing(clean, open, "(", ")");
  if (close < 0) return null;
  const consts = constants(clean);
  const parts = splitTop(clean.slice(open + 1, close)).map((p) => evaluate(p, consts));
  if (!parts.length || parts.some((p) => p === null || p < 1)) return null;
  return [parts[0]!, parts[1] ?? 1, parts[2] ?? 1];
}

export function instrument(code: string): Plan | null {
  const clean = stripComments(code);
  const m = /@compute\b[\s\S]*?\bfn\s+([A-Za-z_]\w*)\s*\(/.exec(clean);
  if (!m) return null;
  const open = m.index + m[0].length - 1;
  const close = closing(clean, open, "(", ")");
  if (close < 0) return null;
  const bodyOpen = clean.indexOf("{", close);
  const bodyClose = bodyOpen < 0 ? -1 : closing(clean, bodyOpen, "{", "}");
  if (bodyClose < 0) return null;

  const names = new Map<Builtin, string>();
  const params = splitTop(clean.slice(open + 1, close));
  for (const p of params) {
    const pm = /^((?:@[A-Za-z_]\w*\s*(?:\([^)]*\))?\s*)*)([A-Za-z_]\w*)\s*:\s*([\s\S]+)$/.exec(p);
    if (!pm) return null;
    const b = /@builtin\s*\(\s*([A-Za-z_]\w*)\s*\)/.exec(pm[1]!);
    if (b) {
      if (b[1]! in BUILTINS) names.set(b[1] as Builtin, pm[2]!);
      continue;
    }
    const struct = new RegExp(`\\bstruct\\s+${pm[3]!.trim()}\\s*\\{`).exec(clean);
    if (!struct) return null;
    const sOpen = struct.index + struct[0].length - 1;
    const sClose = closing(clean, sOpen, "{", "}");
    for (const member of splitTop(clean.slice(sOpen + 1, sClose))) {
      const mm = /@builtin\s*\(\s*([A-Za-z_]\w*)\s*\)\s*([A-Za-z_]\w*)\s*:/.exec(member);
      if (mm && mm[1]! in BUILTINS) names.set(mm[1] as Builtin, `${pm[2]}.${mm[2]}`);
    }
  }
  const added: string[] = [];
  for (const key of Object.keys(BUILTINS) as Builtin[]) {
    if (names.has(key)) continue;
    names.set(key, `shd_${key}`);
    added.push(`@builtin(${key}) shd_${key}: ${BUILTINS[key]}`);
  }
  const gid = names.get("global_invocation_id")!;
  const lid = names.get("local_invocation_id")!;
  const wid = names.get("workgroup_id")!;
  const lix = names.get("local_invocation_index")!;
  const nwg = names.get("num_workgroups")!;

  const { vars, skipped } = workgroupVars(code);
  const total = vars.reduce((a, v) => a + v.count, 0);

  const sites: { at: number; line: number }[] = [];
  const body = clean.slice(bodyOpen, bodyClose);
  for (const b of body.matchAll(/\bworkgroupBarrier\s*\(\s*\)\s*;/g)) {
    const at = bodyOpen + b.index + b[0].length;
    sites.push({ at, line: (clean.slice(0, at).match(/\n/g)?.length ?? 0) + 1 });
  }
  const snap = vars.length > 0 && sites.length > 0;

  const head = [
    snap ? "\n  var shd_step = 0u;" : "",
    `\n  if (all(${gid} == shd_sel.gid.xyz)) {`,
    `\n    shd_out[0] = vec4u(${gid}, 1u);`,
    `\n    shd_out[1] = vec4u(${lid}, ${lix});`,
    `\n    shd_out[2] = vec4u(${wid}, 0u);`,
    `\n    shd_out[3] = vec4u(${nwg}, 0u);`,
    "\n  }",
  ].join("");

  const inserts: { at: number; text: string }[] = [{ at: bodyOpen + 1, text: head }];
  if (snap) {
    for (const s of sites) {
      inserts.push({ at: s.at, text: ` shd_take(shd_step, ${s.line}u, ${wid}, ${lix}); workgroupBarrier(); shd_step += 1u;` });
    }
  }
  const kept = params.join(", ");
  const paramText = [kept, ...added].filter((s) => s.length > 0).join(", ");
  let out = clean.slice(0, open + 1) + paramText + clean.slice(close, bodyOpen);
  let cursor = bodyOpen;
  for (const ins of inserts.sort((a, b) => a.at - b.at)) {
    out += clean.slice(cursor, ins.at) + ins.text;
    cursor = ins.at;
  }
  out += clean.slice(cursor);

  const copies = vars.map((v) => {
    if (v.dims.length === 0) return `    shd_out[base + ${v.offset}u] = ${encode(v, access(v, "0u"))};`;
    return `    for (var i = 0u; i < ${v.count}u; i++) {\n      shd_out[base + ${v.offset}u + i] = ${encode(v, access(v, "i"))};\n    }`;
  });
  out += `

struct ShdSelect {
  gid: vec4u,
  wg: vec4u,
}

@group(3) @binding(0) var<uniform> shd_sel: ShdSelect;
@group(3) @binding(1) var<storage, read_write> shd_out: array<vec4u>;
`;
  if (snap) {
    out += `
fn shd_take(step: u32, line: u32, wid: vec3u, lix: u32) {
  if (lix == 0u && all(wid == shd_sel.wg.xyz) && step < ${MAX_STEPS}u) {
    shd_out[${HEADER}u + step] = vec4u(line, step + 1u, 0u, 0u);
    let base = ${HEADER + MAX_STEPS}u + step * ${total}u;
${copies.join("\n")}
  }
}
`;
  }
  return { code: out, vars, skipped, total: snap ? total : 0, sites: snap ? sites.length : 0, size: workgroupSize(code) };
}
