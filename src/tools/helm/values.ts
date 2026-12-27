import { ConvertError, Int, YamlError, goPrint, isMap, parseFirst, toValue, type V, type VMap } from "./yaml.ts";

export interface Src {
  readonly label: string;
  readonly file: string | null;
  readonly detail: string;
}

export interface ANode {
  kind: "scalar" | "list" | "map";
  value: V;
  items: ANode[];
  entries: Map<string, ANode>;
  src: Src;
  line: number;
  over: ANode | null;
}

export interface Removed {
  path: string;
  node: ANode;
  by: ANode;
}

export class ValuesError extends Error {}

export function scalar(value: V, src: Src, line = 0): ANode {
  return { kind: "scalar", value, items: [], entries: new Map(), src, line, over: null };
}

export function fromValue(v: V, src: Src, lines: Map<string, number>, path: string, line = 0): ANode {
  const at = lines.get(path) ?? line;
  if (isMap(v)) {
    const entries = new Map<string, ANode>();
    for (const [k, child] of v) {
      const p = path ? `${path}.${k}` : k;
      entries.set(k, fromValue(child, src, lines, p, at));
    }
    return { kind: "map", value: null, items: [], entries, src, line: at, over: null };
  }
  if (Array.isArray(v)) {
    return { kind: "list", value: null, items: v.map((x, i) => fromValue(x, src, lines, `${path}[${i}]`, at)), entries: new Map(), src, line: at, over: null };
  }
  return scalar(v, src, at);
}

export function toV(a: ANode): V {
  if (a.kind === "scalar") return a.value;
  if (a.kind === "list") return a.items.map(toV);
  const m: VMap = new Map();
  for (const [k, v] of a.entries) m.set(k, toV(v));
  return m;
}

function clone(a: ANode): ANode {
  return { ...a, items: a.items.map(clone), entries: new Map([...a.entries].map(([k, v]) => [k, clone(v)])) };
}

function isNull(a: ANode | undefined): boolean {
  return !!a && a.kind === "scalar" && a.value === null;
}

function goType(a: ANode | undefined): string {
  if (!a) return "nil";
  if (a.kind === "map") return "map[string]interface {}";
  if (a.kind === "list") return "[]interface {}";
  const v = a.value;
  if (v === null) return "nil";
  if (typeof v === "string") return "string";
  if (typeof v === "boolean") return "bool";
  if (typeof v === "number") return "float64";
  if (v instanceof Int) return "int64";
  return "interface {}";
}

export function loadValues(text: string): { value: VMap; lines: Map<string, number> } {
  const body = text.length > 0 && !text.endsWith("\n") ? `${text}\n` : text;
  const docs = body.split(/^---[ \t]*(?:#.*)?$\n?/m);
  let merged: VMap = new Map();
  const lines = new Map<string, number>();
  let offset = 0;
  for (const doc of docs) {
    const local = new Map<string, number>();
    let value: V;
    try {
      value = toValue(parseFirst(doc), new Map(), "", local);
    } catch (e) {
      if (e instanceof YamlError) throw new ValuesError(`cannot unmarshal yaml document: error converting YAML to JSON: ${e.text}`);
      if (e instanceof ConvertError) throw new ValuesError(`cannot unmarshal yaml document: ${e.message}`);
      throw e;
    }
    if (value !== null && !isMap(value)) {
      const kind = Array.isArray(value) ? "array" : typeof value === "string" ? "string" : typeof value === "boolean" ? "bool" : "number";
      throw new ValuesError(`cannot unmarshal yaml document: error unmarshaling JSON: while decoding JSON: json: cannot unmarshal ${kind} into Go value of type map[string]interface {}`);
    }
    for (const [p, l] of local) lines.set(p, l + offset);
    if (isMap(value)) merged = mergePlain(merged, value);
    offset += (doc.match(/\n/g)?.length ?? 0) + 1;
  }
  return { value: merged, lines };
}

function mergePlain(a: VMap, b: VMap): VMap {
  const out: VMap = new Map(a);
  for (const [k, v] of b) {
    const av = out.get(k);
    if (isMap(v) && isMap(av)) out.set(k, mergePlain(av, v));
    else out.set(k, v);
  }
  return out;
}

export function mergeMaps(a: Map<string, ANode>, b: Map<string, ANode>): Map<string, ANode> {
  const out = new Map(a);
  for (const [k, bv] of b) {
    const av = out.get(k);
    if (bv.kind === "map" && av && av.kind === "map") {
      out.set(k, { ...av, entries: mergeMaps(av.entries, bv.entries) });
      continue;
    }
    out.set(k, av ? { ...bv, over: av } : bv);
  }
  return out;
}

type Mode = "set" | "string" | "json" | "file" | "literal";

function typed(text: string): V {
  if (text.toLowerCase() === "true") return true;
  if (text.toLowerCase() === "false") return false;
  if (text.toLowerCase() === "null") return null;
  if (text === "0") return new Int(0);
  if (text.length > 0 && text[0] !== "0" && /^[+-]?[0-9]+$/.test(text)) {
    const n = Number(text);
    if (Math.abs(n) <= 2 ** 63) return new Int(n);
  }
  return text;
}

function jsonValue(v: unknown): V {
  if (v === null) return null;
  if (Array.isArray(v)) return v.map(jsonValue);
  if (typeof v === "object") {
    const m: VMap = new Map();
    for (const [k, x] of Object.entries(v as Record<string, unknown>)) m.set(k, jsonValue(x));
    return m;
  }
  return v as V;
}

function jsonPrefix(s: string): number {
  let i = 0;
  while (/\s/.test(s[i] ?? "")) i++;
  const c = s[i];
  if (c === '"') {
    i++;
    while (i < s.length && s[i] !== '"') i += s[i] === "\\" ? 2 : 1;
    return i + 1;
  }
  if (c === "{" || c === "[") {
    let depth = 0;
    let inString = false;
    for (; i < s.length; i++) {
      const d = s[i];
      if (inString) {
        if (d === "\\") i++;
        else if (d === '"') inString = false;
      } else if (d === '"') inString = true;
      else if (d === "{" || d === "[") depth++;
      else if (d === "}" || d === "]") {
        depth--;
        if (depth === 0) return i + 1;
      }
    }
    return s.length;
  }
  const m = /^[^,\s]*/.exec(s.slice(i));
  return i + (m?.[0].length ?? 0);
}

class Strvals {
  private i = 0;
  private readonly runes: string[];

  private readonly mode: Mode;
  private readonly src: Src;
  private readonly readFile: (path: string) => string | null;

  constructor(text: string, mode: Mode, src: Src, readFile: (path: string) => string | null) {
    this.mode = mode;
    this.src = src;
    this.readFile = readFile;
    this.runes = [...text];
  }

  private read(): string | null {
    return this.i < this.runes.length ? (this.runes[this.i++] as string) : null;
  }

  private unread(): void {
    this.i--;
  }

  private rest(): string {
    return this.runes.slice(this.i).join("");
  }

  private until(stop: string): { v: string; last: string | null } {
    let v = "";
    for (;;) {
      const r = this.read();
      if (r === null) return { v, last: null };
      if (stop.includes(r)) return { v, last: r };
      if (r === "\\") {
        const next = this.read();
        if (next === null) return { v, last: null };
        v += next;
      } else v += r;
    }
  }

  private node(v: V): ANode {
    return scalar(v, this.src);
  }

  private reader(text: string): ANode {
    if (this.mode === "string") return this.node(text);
    if (this.mode === "file") {
      const content = this.readFile(text);
      if (content === null) throw new ValuesError(`open ${text}: no such file or directory`);
      return this.node(content);
    }
    return this.node(typed(text));
  }

  parse(data: Map<string, ANode>): void {
    for (;;) if (this.key(data, 0) === "eof") return;
  }

  private emptyVal(): boolean {
    for (;;) {
      const r = this.read();
      if (r === null || r === ",") return true;
      if (!/\s/.test(r)) {
        this.unread();
        return false;
      }
    }
  }

  private jsonNode(): ANode {
    const s = this.rest();
    const end = jsonPrefix(s);
    let parsed: unknown;
    try {
      parsed = JSON.parse(s.slice(0, end));
    } catch {
      throw new ValuesError("json");
    }
    this.i += [...s.slice(0, end)].length;
    this.emptyVal();
    return fromValue(jsonValue(parsed), this.src, new Map(), "");
  }

  private valList(): ANode[] | "eof" | "notlist" {
    const r = this.read();
    if (r === null) return "eof";
    if (r !== "{") {
      this.unread();
      return "notlist";
    }
    const list: ANode[] = [];
    for (;;) {
      const { v, last } = this.until(",}");
      if (last === null) throw new ValuesError("list must terminate with '}'");
      list.push(this.reader(v));
      if (last === "}") {
        const n = this.read();
        if (n !== null && n !== ",") this.unread();
        return list;
      }
    }
  }

  private list(items: ANode[], existing?: ANode): ANode {
    return { kind: "list", value: null, items, entries: new Map(), src: this.src, line: 0, over: existing ?? null };
  }

  private key(data: Map<string, ANode>, level: number): "more" | "eof" {
    for (;;) {
      const { v: k, last } = this.until(this.mode === "literal" ? "=[." : "=[,.");
      if (last === null) {
        if (k.length === 0) return "eof";
        throw new ValuesError(`key "${k}" has no value`);
      }
      if (last === "[") {
        const i = this.index();
        const existing = data.get(k);
        let items: ANode[] = [];
        if (existing) {
          if (existing.kind !== "list") throw new ValuesError(`unable to parse key: interface conversion: interface {} is ${goType(existing)}, not []interface {}`);
          items = [...existing.items];
        }
        const [list, state] = this.listItem(items, i, level);
        if (k) data.set(k, existing && existing.kind === "list" ? { ...existing, items: list } : this.list(list, existing));
        return state;
      }
      if (last === "=") {
        if (this.mode === "literal") {
          const value = this.rest();
          this.i = this.runes.length;
          this.put(data, k, this.node(value));
          return "eof";
        }
        if (this.mode === "json") {
          if (this.emptyVal()) {
            this.put(data, k, this.node(null));
            return "more";
          }
          this.put(data, k, this.jsonNode());
          return "more";
        }
        const vl = this.valList();
        if (vl === "eof") {
          this.put(data, k, this.node(""));
          return "eof";
        }
        if (vl !== "notlist") {
          this.put(data, k, this.list(vl));
          return "more";
        }
        const { v, last: end } = this.until(",");
        this.put(data, k, this.reader(v));
        return end === null ? "eof" : "more";
      }
      if (last === ",") {
        this.put(data, k, this.node(""));
        throw new ValuesError(`key "${k}" has no value (cannot end with ,)`);
      }
      level++;
      if (level > 30) throw new ValuesError("value name nested level is greater than maximum supported nested level of 30");
      const existing = data.get(k);
      let inner = new Map<string, ANode>();
      if (existing) {
        if (existing.kind !== "map") throw new ValuesError(`unable to parse key: interface conversion: interface {} is ${goType(existing)}, not map[string]interface {}`);
        inner = new Map(existing.entries);
      }
      const state = this.key(inner, level);
      if (inner.size === 0) throw new ValuesError(`key map "${k}" has no value`);
      if (k) data.set(k, existing ? { ...existing, entries: inner } : { kind: "map", value: null, items: [], entries: inner, src: this.src, line: 0, over: null });
      return state;
    }
  }

  private put(data: Map<string, ANode>, k: string, node: ANode): void {
    if (!k) return;
    const old = data.get(k);
    data.set(k, old ? { ...node, over: old } : node);
  }

  private index(): number {
    const { v } = this.until("]");
    if (!/^[+-]?[0-9]+$/.test(v)) throw new ValuesError(`error parsing index: strconv.Atoi: parsing "${v}": invalid syntax`);
    return Number(v);
  }

  private setIndex(list: ANode[], index: number, node: ANode): ANode[] {
    if (index < 0) throw new ValuesError(`negative ${index} index not allowed`);
    if (index > 65536) throw new ValuesError(`index of ${index} is greater than maximum supported index of 65536`);
    const out = [...list];
    while (out.length <= index) out.push(this.node(null));
    const old = list[index];
    out[index] = old ? { ...node, over: old } : node;
    return out;
  }

  private listItem(list: ANode[], i: number, level: number): [ANode[], "more" | "eof"] {
    if (i < 0) throw new ValuesError(`negative ${i} index not allowed`);
    const { v: k, last } = this.until("[.=");
    if (k.length > 0) throw new ValuesError(`unexpected data at end of array index: "${k}"`);
    if (last === null) return [list, "eof"];
    if (last === "=") {
      if (this.mode === "literal") {
        const value = this.rest();
        this.i = this.runes.length;
        return [this.setIndex(list, i, this.node(value)), "eof"];
      }
      if (this.mode === "json") {
        if (this.emptyVal()) return [this.setIndex(list, i, this.node(null)), "more"];
        return [this.setIndex(list, i, this.jsonNode()), "more"];
      }
      const vl = this.valList();
      if (vl === "eof") return [this.setIndex(list, i, this.node("")), "more"];
      if (vl !== "notlist") return [this.setIndex(list, i, this.list(vl)), "more"];
      const { v } = this.until(",");
      return [this.setIndex(list, i, this.reader(v)), "more"];
    }
    if (last === "[") {
      const next = this.index();
      const existing = list[i];
      let crt: ANode[] = [];
      if (existing && !isNull(existing)) {
        if (existing.kind !== "list") throw new ValuesError(`unable to parse key: interface conversion: interface {} is ${goType(existing)}, not []interface {}`);
        crt = existing.items;
      }
      const [inner, state] = this.listItem(crt, next, level);
      return [this.setIndex(list, i, this.list(inner)), state];
    }
    const existing = list[i];
    const inner = existing && existing.kind === "map" ? new Map(existing.entries) : new Map<string, ANode>();
    const state = this.key(inner, level);
    const out = [...list];
    while (out.length <= i) out.push(this.node(null));
    out[i] = existing && existing.kind === "map" ? { ...existing, entries: inner } : { kind: "map", value: null, items: [], entries: inner, src: this.src, line: 0, over: existing ?? null };
    return [out, state];
  }
}

export function applySet(base: Map<string, ANode>, text: string, mode: Mode, src: Src, readFile: (path: string) => string | null): Map<string, ANode> {
  const data = new Map(base);
  if (mode === "json") {
    const trimmed = text.trim();
    if (trimmed.startsWith("{")) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        throw new ValuesError(`failed parsing --set-json data JSON: ${text}`);
      }
      const v = jsonValue(parsed);
      if (!isMap(v)) throw new ValuesError(`failed parsing --set-json data JSON: ${text}`);
      return mergeMaps(data, fromValue(v, src, new Map(), "").entries);
    }
    try {
      new Strvals(text, mode, src, readFile).parse(data);
    } catch (e) {
      if (e instanceof ValuesError) throw new ValuesError(`failed parsing --set-json data ${text}`);
      throw e;
    }
    return data;
  }
  const flag = mode === "set" ? "--set" : `--set-${mode}`;
  try {
    new Strvals(text, mode, src, readFile).parse(data);
  } catch (e) {
    if (e instanceof ValuesError) throw new ValuesError(`failed parsing ${flag} data: ${e.message}`);
    throw e;
  }
  return data;
}

function cleanNil(m: Map<string, ANode>): void {
  for (const [k, v] of m) {
    if (isNull(v)) m.delete(k);
    else if (v.kind === "map") cleanNil(v.entries);
  }
}

export interface Coalesced {
  values: Map<string, ANode>;
  removed: Removed[];
  warnings: string[];
}

export function coalesce(chart: string, defaults: Map<string, ANode>, user: Map<string, ANode>): Coalesced {
  const removed: Removed[] = [];
  const warnings: string[] = [];
  const v = new Map(user);
  const tables = (dst: Map<string, ANode>, src: Map<string, ANode>, prefix: string): void => {
    const originals = new Map(src);
    const nonNil = new Set([...src].filter(([, x]) => !isNull(x)).map(([k]) => k));
    for (const [k, dv] of dst) if (isNull(dv) && !src.has(k)) src.set(k, dv);
    for (const [k, sv] of src) {
      const full = `${prefix}.${k}`;
      const dv = dst.get(k);
      if (dv && isNull(dv) && nonNil.has(k)) {
        dst.delete(k);
        const old = originals.get(k);
        if (old) removed.push({ path: full.slice(chart.length + 1), node: old, by: dv });
      } else if (!dv) dst.set(k, sv);
      else if (sv.kind === "map") {
        if (dv.kind === "map") {
          const merged = new Map(dv.entries);
          tables(merged, new Map(sv.entries), full);
          dst.set(k, { ...dv, entries: merged });
        } else {
          warnings.push(`warning: cannot overwrite table with non table for ${full} (${goPrint(toV(sv))})`);
          if (!dv.over && dv !== sv) dst.set(k, { ...dv, over: sv });
        }
      } else if (dv.kind === "map" && !isNull(sv)) {
        warnings.push(`warning: destination for ${full} is a table. Ignoring non-table value (${goPrint(toV(sv))})`);
      } else if (dv !== sv && !dv.over && !isNull(sv)) dst.set(k, { ...dv, over: sv });
    }
  };
  for (const [key, original] of defaults) {
    const val = clone(original);
    const value = v.get(key);
    if (value) {
      if (isNull(value)) {
        v.delete(key);
        removed.push({ path: key, node: val, by: value });
      } else if (value.kind === "map") {
        if (val.kind !== "map") {
          if (!isNull(val)) warnings.push(`warning: skipped value for ${chart}.${key}: Not a table.`);
        } else {
          cleanNil(val.entries);
          const merged = new Map(value.entries);
          tables(merged, val.entries, `${chart}.${key}`);
          v.set(key, { ...value, entries: merged });
        }
      } else if (!value.over) v.set(key, { ...value, over: val });
    } else {
      if (isNull(val)) continue;
      if (val.kind === "map") cleanNil(val.entries);
      v.set(key, val);
    }
  }
  return { values: v, removed, warnings };
}

export function ordered(entries: Map<string, ANode>, reference: ANode | undefined): [string, ANode][] {
  const ref = reference && reference.kind === "map" ? [...reference.entries.keys()] : [];
  return [...entries].sort(([a], [b]) => {
    const ia = ref.indexOf(a);
    const ib = ref.indexOf(b);
    return (ia === -1 ? 1e6 : ia) - (ib === -1 ? 1e6 : ib);
  });
}
