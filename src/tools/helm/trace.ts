import { isMap, type V } from "./yaml.ts";

export interface Read {
  readonly path: string;
  readonly value: V | undefined;
  readonly missing: boolean;
}

export interface Part {
  readonly kind: "yaml" | "include";
  readonly name: string;
  readonly file: string;
  readonly source: string;
  readonly text: string;
  readonly spans: readonly Span[];
}

export interface Span {
  readonly kind: "text" | "action";
  readonly from: number;
  readonly to: number;
  readonly pos: number;
  readonly reads: readonly Read[];
  readonly parts: readonly Part[];
  readonly pad: number;
}

export interface Gate {
  readonly kind: "if" | "with" | "range";
  readonly pos: number;
  readonly middle: number;
  readonly end: number;
  readonly runs: number;
  readonly other: boolean;
  readonly reads: readonly Read[];
}

export interface Frame {
  readonly spans: Span[];
  readonly gates: Gate[];
}

export interface Trace {
  readonly text: string;
  readonly frame: Frame;
  readonly failed: { readonly reads: readonly Read[]; readonly names: readonly string[] } | null;
}

export interface Collected {
  reads: Read[];
  parts: Part[];
  names: string[];
  pad: number;
}

function join(base: string, key: string): string {
  return base ? `${base}.${key}` : key;
}

export class Recorder {
  readonly stack: Collected[] = [];
  last: string | null = null;
  private readonly ids = new Map<object, string>();

  constructor(root: V) {
    this.name(root, "");
  }

  private name(v: V, path: string): void {
    if (isMap(v)) {
      this.ids.set(v, path);
      for (const [k, child] of v) this.name(child, join(path, k));
    } else if (Array.isArray(v)) {
      this.ids.set(v, path);
      v.forEach((child, i) => this.name(child, `${path}[${i}]`));
    }
  }

  pathOf(v: V | undefined, otherwise: string | null = null): string | null {
    return typeof v === "object" && v !== null ? (this.ids.get(v) ?? otherwise) : otherwise;
  }

  begin(): Collected {
    const c: Collected = { reads: [], parts: [], names: [], pad: 0 };
    this.stack.push(c);
    return c;
  }

  end(): void {
    this.stack.pop();
  }

  read(path: string | null, value: V | undefined): void {
    this.last = path;
    if (!path) return;
    const missing = value === undefined || value === null;
    for (const c of this.stack) {
      if (!c.reads.some((r) => r.path === path)) c.reads.push({ path, value, missing });
    }
  }

  include(name: string): void {
    for (const c of this.stack) if (!c.names.includes(name)) c.names.push(name);
  }

  part(part: Part): void {
    this.stack[this.stack.length - 1]?.parts.push(part);
  }

  pad(n: number): void {
    const c = this.stack[this.stack.length - 1];
    if (c) c.pad = n;
  }
}
