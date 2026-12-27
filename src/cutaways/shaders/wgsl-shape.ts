import { stripComments } from "./program.ts";
import { ATTRIBUTES } from "./scene.ts";

export interface Field {
  readonly name: string;
  readonly type: string;
  readonly location: number | null;
  readonly builtin: string | null;
  readonly attrs: string;
}

export interface Param extends Field {
  readonly members: readonly Field[] | null;
}

export type EntryStage = "vertex" | "fragment" | "compute";

export interface EntryShape {
  readonly entry: string;
  readonly params: readonly Param[];
  readonly output: { readonly type: string; readonly builtin: string | null; readonly location: number | null; readonly members: readonly Field[] | null };
  readonly attrAt: number;
  readonly sigStart: number;
  readonly sigEnd: number;
}

function splitTop(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of text) {
    if (ch === "<" || ch === "(") depth++;
    if (ch === ">" || ch === ")") depth--;
    if ((ch === "," || ch === "\n") && depth === 0) {
      if (cur.trim()) out.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function field(text: string): Field | null {
  const m = /^((?:@[A-Za-z_]+(?:\s*\([^)]*\))?\s*)*)([A-Za-z_][A-Za-z0-9_]*)\s*:\s*([\s\S]+)$/.exec(text.trim());
  if (!m) return null;
  const attrs = m[1] ?? "";
  const loc = /@location\s*\(\s*(\d+)/.exec(attrs);
  const bi = /@builtin\s*\(\s*([a-z_]+)/.exec(attrs);
  return { name: m[2]!, type: m[3]!.trim(), location: loc ? Number(loc[1]) : null, builtin: bi ? bi[1]! : null, attrs: attrs.trim() };
}

export function structs(code: string): Map<string, Field[]> {
  const out = new Map<string, Field[]>();
  const re = /\bstruct\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{([\s\S]*?)\}/g;
  for (const m of code.matchAll(re)) {
    const fields = splitTop(m[2]!).map(field).filter((f): f is Field => f !== null);
    out.set(m[1]!, fields);
  }
  return out;
}

export function vertexShape(source: string): EntryShape | null {
  return entryShape(source, "vertex");
}

export function entryShape(source: string, stage: EntryStage): EntryShape | null {
  const code = stripComments(source);
  const attr = new RegExp(`@${stage}\\b`).exec(code);
  if (!attr) return null;
  const fnRe = /\bfn\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
  fnRe.lastIndex = attr.index;
  const fn = fnRe.exec(code);
  if (!fn) return null;
  let depth = 1;
  let i = fn.index + fn[0].length;
  const paramsStart = i;
  for (; i < code.length && depth > 0; i++) {
    if (code[i] === "(") depth++;
    if (code[i] === ")") depth--;
  }
  const paramsText = code.slice(paramsStart, i - 1);
  const brace = code.indexOf("{", i);
  if (brace < 0) return null;
  const retText = code.slice(i, brace).trim();
  const known = structs(code);
  const params: Param[] = [];
  for (const p of splitTop(paramsText)) {
    const f = field(p);
    if (!f) return null;
    params.push({ ...f, members: known.get(f.type) ?? null });
  }
  const rm = /^->\s*((?:@[A-Za-z_]+(?:\s*\([^)]*\))?\s*)*)([\s\S]+)$/.exec(retText);
  if (!rm && stage === "vertex") return null;
  const retType = rm?.[2]!.trim() ?? "";
  const retBuiltin = /@builtin\s*\(\s*([a-z_]+)/.exec(rm?.[1] ?? "");
  const retLocation = /@location\s*\(\s*(\d+)/.exec(rm?.[1] ?? "");
  return {
    entry: fn[1]!,
    params,
    output: { type: retType, builtin: retBuiltin ? retBuiltin[1]! : null, location: retLocation ? Number(retLocation[1]) : null, members: known.get(retType) ?? null },
    attrAt: attr.index,
    sigStart: fn.index,
    sigEnd: brace,
  };
}

export function components(type: string): { count: number; scalar: "f32" | "u32" | "i32" | "bool" | "f16" } | null {
  const t = type.replace(/\s+/g, "");
  const short = /^vec([234])([fuih])$/.exec(t);
  if (short) {
    const s = { f: "f32", u: "u32", i: "i32", h: "f16" }[short[2] as "f" | "u" | "i" | "h"] as "f32" | "u32" | "i32" | "f16";
    return { count: Number(short[1]), scalar: s };
  }
  const long = /^vec([234])<(f32|u32|i32|bool|f16)>$/.exec(t);
  if (long) return { count: Number(long[1]), scalar: long[2] as "f32" };
  if (/^(f32|u32|i32|bool|f16)$/.test(t)) return { count: 1, scalar: t as "f32" };
  return null;
}

export function asVec4(expr: string, type: string): string | null {
  const c = components(type);
  if (!c) return null;
  const conv = (e: string, n: number): string => {
    if (c.scalar === "f32") return e;
    if (c.scalar === "bool") return n === 1 ? `select(0.0, 1.0, ${e})` : `select(vec${n}f(0.0), vec${n}f(1.0), ${e})`;
    return n === 1 ? `f32(${e})` : `vec${n}f(${e})`;
  };
  const v = conv(expr, c.count);
  if (c.count === 1) return `vec4f(${v}, 0.0, 0.0, 0.0)`;
  if (c.count === 2) return `vec4f(${v}, 0.0, 0.0)`;
  if (c.count === 3) return `vec4f(${v}, 0.0)`;
  return `vec4f(${v})`;
}

export function blank(text: string): string {
  return text.replace(/[^\n]/g, " ");
}

export function stripIoAttrs(text: string): string {
  return text.replace(/@(location|builtin|interpolate|invariant|blend_src|workgroup_size)\b(\s*\([^)]*\))?/g, (m) => blank(m));
}

export function demoteEntry(source: string, shape: EntryShape): string {
  const word = /^@[a-z]+/.exec(source.slice(shape.attrAt))![0].length;
  const head = source.slice(0, shape.attrAt);
  const attr = source.slice(shape.attrAt, shape.attrAt + word);
  const mid = source.slice(shape.attrAt + word, shape.sigStart);
  return head + blank(attr) + stripIoAttrs(mid) + stripIoAttrs(source.slice(shape.sigStart, shape.sigEnd)) + source.slice(shape.sigEnd);
}

export function passThrough(params: readonly Param[], skip: (p: Param) => string | null = () => null): { args: string[]; signature: string[] } {
  const args: string[] = [];
  const signature: string[] = [];
  params.forEach((p, i) => {
    const given = skip(p);
    if (given !== null) {
      args.push(given);
      return;
    }
    signature.push(`${p.attrs} wrap_a${i}: ${p.type}`);
    args.push(`wrap_a${i}`);
  });
  return { args, signature };
}

export function readAttribute(location: number, type: string): string | null {
  const a = ATTRIBUTES.find((x) => x.location === location);
  const c = components(type);
  if (!a || !c || c.scalar !== "f32") return null;
  const parts: string[] = [];
  for (let k = 0; k < c.count; k++) parts.push(k < a.size ? `mirror_data[mirror_base + ${a.offset + k}u]` : k === 3 ? "1.0" : "0.0");
  return c.count === 1 ? parts[0]! : `vec${c.count}f(${parts.join(", ")})`;
}

export interface ProbePlan {
  readonly code: string;
  readonly varyings: readonly Field[];
  readonly stride: number;
}

export function rasterProbeModule(source: string, withVaryings: boolean): ProbePlan {
  const shape = withVaryings ? vertexShape(source) : null;
  const varyings = (shape?.output.members ?? []).filter((m) => m.location !== null && asVec4("x", m.type) !== null);
  const stride = 1 + varyings.length;
  const members = varyings.map((v, i) => `  ${v.attrs} probe_v${i}: ${v.type},`);
  const writes = varyings.map((v, i) => `      probe_values[base + ${i + 1}u] = ${asVec4(`input.probe_v${i}`, v.type)};`);
  const code = [
    "struct ProbeIn {",
    "  @builtin(position) probe_position: vec4f,",
    "  @builtin(front_facing) probe_front: bool,",
    ...members,
    "}",
    "struct ProbeDraw { index: u32, x: u32, y: u32, slots: u32 }",
    "@group(3) @binding(0) var<uniform> probe_draw: ProbeDraw;",
    "@group(3) @binding(1) var<storage, read_write> probe_counts: array<atomic<u32>>;",
    "@group(3) @binding(2) var<storage, read_write> probe_hits: array<atomic<u32>>;",
    "@group(3) @binding(3) var<storage, read_write> probe_values: array<vec4f>;",
    "@fragment",
    "fn probe_main(input: ProbeIn) {",
    "  let side = select(1u, 0u, input.probe_front);",
    "  atomicAdd(&probe_counts[probe_draw.index * 2u + side], 1u);",
    "  if (u32(input.probe_position.x) == probe_draw.x && u32(input.probe_position.y) == probe_draw.y) {",
    "    let slot = atomicAdd(&probe_hits[0], 1u);",
    "    if (slot < probe_draw.slots) {",
    `      let base = slot * ${stride}u;`,
    "      probe_values[base] = vec4f(f32(probe_draw.index), input.probe_position.z, select(0.0, 1.0, input.probe_front), 0.0);",
    ...writes,
    "    }",
    "  }",
    "}",
  ].join("\n");
  return { code, varyings, stride };
}

export interface FragmentWrap {
  readonly shape: EntryShape;
  readonly code: string;
  readonly signature: readonly string[];
  readonly call: string;
  readonly position: string;
}

export function wrapFragment(source: string): FragmentWrap | null {
  const shape = entryShape(source, "fragment");
  if (!shape) return null;
  const { args, signature } = passThrough(shape.params);
  let position = "";
  shape.params.forEach((p, i) => {
    if (p.builtin === "position") position = `wrap_a${i}`;
    const member = p.members?.find((m) => m.builtin === "position");
    if (member) position = `wrap_a${i}.${member.name}`;
  });
  if (!position) {
    position = "wrap_position";
    signature.push("@builtin(position) wrap_position: vec4f");
  }
  const call = `${shape.entry}(${args.join(", ")})`;
  return { shape, code: demoteEntry(source, shape), signature, call: shape.output.type ? `_ = ${call};` : `${call};`, position };
}

function closing(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    if (text[i] === "}" && --depth === 0) return i;
  }
  return text.length;
}

export function markBranch(source: string, shape: EntryShape, name: string): string {
  const clean = stripComments(source);
  let depth = 0;
  let end = clean.length;
  for (let i = shape.sigEnd; i < clean.length; i++) {
    if (clean[i] === "{") depth++;
    if (clean[i] === "}" && --depth === 0) {
      end = i;
      break;
    }
  }
  const body = clean.slice(shape.sigEnd, end);
  const all = [...body.matchAll(/\bif\b[^{;]*\{/g)];
  const found = all.find((m) => /^\}\s*else\b/.test(body.slice(closing(body, m.index + m[0].length - 1)))) ?? all[0];
  if (!found) return source;
  const at = shape.sigEnd + found.index;
  const open = at + found[0].length;
  return `${source.slice(0, at)}${name} = 2u; ${source.slice(at, open)} ${name} = 1u;${source.slice(open)}`;
}
