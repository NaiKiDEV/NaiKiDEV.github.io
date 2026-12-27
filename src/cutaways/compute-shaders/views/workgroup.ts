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

const MAX_ELEMENTS = 4096;

interface TypeInfo {
  readonly scalar: Scalar;
  readonly width: number;
  readonly atomic: boolean;
  readonly dims: readonly number[];
}

export function closing(code: string, open: number, a: string, b: string): number {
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

export function splitTop(text: string): string[] {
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
