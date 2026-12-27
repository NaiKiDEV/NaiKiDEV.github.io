export type Expr =
  | { readonly kind: "lit"; readonly value: string | number | boolean | null; readonly line: number }
  | { readonly kind: "tmpl"; readonly parts: readonly (string | Expr)[]; readonly line: number }
  | { readonly kind: "ref"; readonly parts: readonly string[]; readonly line: number }
  | { readonly kind: "list"; readonly items: readonly Expr[]; readonly line: number }
  | { readonly kind: "map"; readonly entries: readonly (readonly [string, Expr])[]; readonly line: number };

export interface Attr {
  readonly name: string;
  readonly expr: Expr;
  readonly line: number;
}

export interface Block {
  readonly type: string;
  readonly labels: readonly string[];
  readonly attrs: readonly Attr[];
  readonly blocks: readonly Block[];
  readonly line: number;
  readonly endLine: number;
}

export class HclError extends Error {
  readonly summary: string;
  readonly detail: string;
  readonly line: number;

  constructor(summary: string, detail: string, line: number) {
    super(summary);
    this.summary = summary;
    this.detail = detail;
    this.line = line;
  }
}

type Tok =
  | { t: "ident"; v: string; line: number }
  | { t: "num"; v: number; line: number }
  | { t: "str"; parts: (string | Tok[])[]; line: number }
  | { t: "punct"; v: string; line: number }
  | { t: "nl"; line: number }
  | { t: "eof"; line: number };

function lex(src: string, startLine = 1): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  let line = startLine;
  while (i < src.length) {
    const c = src[i] ?? "";
    if (c === "\n") {
      out.push({ t: "nl", line });
      line++;
      i++;
      continue;
    }
    if (c === " " || c === "\t" || c === "\r") {
      i++;
      continue;
    }
    if (c === "#" || (c === "/" && src[i + 1] === "/")) {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      const stop = end < 0 ? src.length : end + 2;
      for (let k = i; k < stop; k++) if (src[k] === "\n") line++;
      i = stop;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < src.length && /[A-Za-z0-9_-]/.test(src[j] ?? "")) j++;
      out.push({ t: "ident", v: src.slice(i, j), line });
      i = j;
      continue;
    }
    if (/[0-9]/.test(c)) {
      let j = i + 1;
      while (j < src.length && /[0-9.]/.test(src[j] ?? "")) j++;
      out.push({ t: "num", v: Number(src.slice(i, j)), line });
      i = j;
      continue;
    }
    if (c === '"') {
      const at = line;
      const parts: (string | Tok[])[] = [];
      let buf = "";
      let j = i + 1;
      let closed = false;
      while (j < src.length) {
        const d = src[j] ?? "";
        if (d === "\n") break;
        if (d === "\\") {
          const e = src[j + 1] ?? "";
          buf += e === "n" ? "\n" : e === "t" ? "\t" : e;
          j += 2;
          continue;
        }
        if (d === "$" && src[j + 1] === "{") {
          const end = src.indexOf("}", j + 2);
          if (end < 0) throw new HclError("Invalid template interpolation", "The interpolation sequence is not closed.", line);
          if (buf) parts.push(buf);
          buf = "";
          parts.push(lex(src.slice(j + 2, end), line).filter((tk) => tk.t !== "eof"));
          j = end + 1;
          continue;
        }
        if (d === '"') {
          closed = true;
          j++;
          break;
        }
        buf += d;
        j++;
      }
      if (!closed) throw new HclError("Unterminated template string", "There is no closing quote on this line.", at);
      if (buf || parts.length === 0) parts.push(buf);
      out.push({ t: "str", parts, line: at });
      i = j;
      continue;
    }
    if ("{}[]=,.()".includes(c)) {
      out.push({ t: "punct", v: c, line });
      i++;
      continue;
    }
    throw new HclError("Invalid character", `The character "${c}" is not valid here.`, line);
  }
  out.push({ t: "eof", line });
  return out;
}

class Parser {
  private at = 0;
  private readonly toks: Tok[];

  constructor(toks: Tok[]) {
    this.toks = toks;
  }

  private peek(): Tok {
    return this.toks[this.at] ?? { t: "eof", line: 0 };
  }

  private next(): Tok {
    const tk = this.peek();
    this.at++;
    return tk;
  }

  private skipNl(): void {
    while (this.peek().t === "nl") this.at++;
  }

  private isPunct(v: string): boolean {
    const tk = this.peek();
    return tk.t === "punct" && tk.v === v;
  }

  private expect(v: string, summary: string): Tok {
    const tk = this.next();
    if (tk.t !== "punct" || tk.v !== v) throw new HclError(summary, `Expected "${v}".`, tk.line);
    return tk;
  }

  body(inner: boolean): { attrs: Attr[]; blocks: Block[]; end: number } {
    const attrs: Attr[] = [];
    const blocks: Block[] = [];
    for (;;) {
      this.skipNl();
      const tk = this.peek();
      if (tk.t === "eof") {
        if (inner) throw new HclError("Unclosed configuration block", "There is no closing brace for this block.", tk.line);
        return { attrs, blocks, end: tk.line };
      }
      if (tk.t === "punct" && tk.v === "}") {
        if (!inner) throw new HclError("Argument or block definition required", "An argument or block definition is required here.", tk.line);
        this.next();
        return { attrs, blocks, end: tk.line };
      }
      if (tk.t !== "ident") throw new HclError("Argument or block definition required", "An argument or block definition is required here.", tk.line);
      this.next();
      if (this.isPunct("=")) {
        this.next();
        const expr = this.expr();
        const after = this.peek();
        if (after.t !== "nl" && after.t !== "eof" && !(after.t === "punct" && after.v === "}")) {
          throw new HclError("Missing newline after argument", "An argument definition must end with a newline.", after.line);
        }
        if (attrs.some((a) => a.name === tk.v)) throw new HclError("Attribute redefined", `The argument "${tk.v}" was already set.`, tk.line);
        attrs.push({ name: tk.v, expr, line: tk.line });
        continue;
      }
      const labels: string[] = [];
      for (;;) {
        const l = this.peek();
        if (l.t === "str") {
          this.next();
          labels.push(l.parts.map((p) => (typeof p === "string" ? p : "")).join(""));
        } else if (l.t === "ident") {
          this.next();
          labels.push(l.v);
        } else break;
      }
      this.expect("{", "Invalid block definition");
      const inner2 = this.body(true);
      blocks.push({ type: tk.v, labels, attrs: inner2.attrs, blocks: inner2.blocks, line: tk.line, endLine: inner2.end });
    }
  }

  expr(): Expr {
    const tk = this.next();
    switch (tk.t) {
      case "num":
        return { kind: "lit", value: tk.v, line: tk.line };
      case "str": {
        if (tk.parts.every((p) => typeof p === "string")) return { kind: "lit", value: tk.parts.join(""), line: tk.line };
        const parts = tk.parts.map((p) => {
          if (typeof p === "string") return p;
          const sub = new Parser([...p, { t: "eof", line: tk.line }]);
          const e = sub.expr();
          if (sub.peek().t !== "eof") throw new HclError("Unsupported expression", "Only references are supported inside an interpolation here.", tk.line);
          return e;
        });
        return { kind: "tmpl", parts, line: tk.line };
      }
      case "ident": {
        if (tk.v === "true" || tk.v === "false") return { kind: "lit", value: tk.v === "true", line: tk.line };
        if (tk.v === "null") return { kind: "lit", value: null, line: tk.line };
        const parts = [tk.v];
        for (;;) {
          if (this.isPunct(".")) {
            this.next();
            const p = this.next();
            if (p.t === "ident") parts.push(p.v);
            else if (p.t === "num") parts.push(String(p.v));
            else throw new HclError("Invalid attribute name", "An attribute name is required after a dot.", p.line);
          } else if (this.isPunct("[")) {
            this.next();
            const p = this.next();
            if (p.t === "num") parts.push(String(p.v));
            else if (p.t === "str") parts.push(p.parts.join(""));
            else throw new HclError("Invalid index", "An index must be a number or a string.", p.line);
            this.expect("]", "Invalid index");
          } else if (this.isPunct("(")) {
            throw new HclError("Unsupported expression", `Function calls such as ${tk.v}() are not supported here.`, tk.line);
          } else break;
        }
        return { kind: "ref", parts, line: tk.line };
      }
      case "punct": {
        if (tk.v === "[") {
          const items: Expr[] = [];
          for (;;) {
            this.skipNl();
            if (this.isPunct("]")) {
              this.next();
              break;
            }
            items.push(this.expr());
            this.skipNl();
            if (this.isPunct(",")) this.next();
            else if (!this.isPunct("]")) throw new HclError("Missing item separator", "Expected a comma to mark the beginning of the next item.", this.peek().line);
          }
          return { kind: "list", items, line: tk.line };
        }
        if (tk.v === "{") {
          const entries: [string, Expr][] = [];
          for (;;) {
            this.skipNl();
            if (this.isPunct("}")) {
              this.next();
              break;
            }
            const k = this.next();
            const key = k.t === "ident" ? k.v : k.t === "str" ? k.parts.join("") : null;
            if (key === null) throw new HclError("Invalid object key", "An object key must be a name or a string.", k.line);
            const sep = this.next();
            if (sep.t !== "punct" || (sep.v !== "=" && sep.v !== ":")) throw new HclError("Missing key/value separator", 'Expected an equals sign ("=") to mark the beginning of the attribute value.', sep.line);
            entries.push([key, this.expr()]);
            if (this.isPunct(",")) this.next();
          }
          return { kind: "map", entries, line: tk.line };
        }
        throw new HclError("Invalid expression", "Expected the start of an expression.", tk.line);
      }
      default:
        throw new HclError("Invalid expression", "Expected the start of an expression.", tk.line);
    }
  }
}

export function parse(src: string): Block[] {
  const parser = new Parser(lex(src));
  return parser.body(false).blocks;
}

export function refsOf(expr: Expr): string[][] {
  switch (expr.kind) {
    case "ref":
      return [[...expr.parts]];
    case "tmpl":
      return expr.parts.flatMap((p) => (typeof p === "string" ? [] : refsOf(p)));
    case "list":
      return expr.items.flatMap(refsOf);
    case "map":
      return expr.entries.flatMap(([, e]) => refsOf(e));
    default:
      return [];
  }
}
