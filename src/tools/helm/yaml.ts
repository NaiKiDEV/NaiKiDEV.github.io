export class Int {
  readonly n: number;
  readonly kind: "int" | "int64";

  constructor(n: number, kind: "int" | "int64" = "int64") {
    this.n = n;
    this.kind = kind;
  }
}

export type V = null | boolean | string | number | Int | V[] | VMap;
export type VMap = Map<string, V>;

export function isMap(v: V | undefined): v is VMap {
  return v instanceof Map;
}

export interface Mark {
  index: number;
  line: number;
  column: number;
}

export class YamlError extends Error {
  readonly problem: string;
  readonly mark: Mark;
  readonly scanner: boolean;
  readonly context: Mark | null;

  constructor(problem: string, mark: Mark, scanner: boolean, context: Mark | null) {
    super(problem);
    this.problem = problem;
    this.mark = mark;
    this.scanner = scanner;
    this.context = context;
  }

  get text(): string {
    let line = 0;
    if (this.mark.line !== 0) line = this.mark.line + (this.scanner ? 1 : 0);
    else if (this.context && this.context.line !== 0) line = this.context.line;
    return `yaml: ${line ? `line ${line}: ` : ""}${this.problem}`;
  }

  get at(): number {
    return this.mark.line + 1;
  }
}

type TokType =
  | "STREAM-START"
  | "STREAM-END"
  | "DOC-START"
  | "DOC-END"
  | "BSS"
  | "BMS"
  | "BE"
  | "FSS"
  | "FSE"
  | "FMS"
  | "FME"
  | "BLOCK-ENTRY"
  | "FLOW-ENTRY"
  | "KEY"
  | "VALUE"
  | "ALIAS"
  | "ANCHOR"
  | "TAG"
  | "SCALAR";

type Style = "plain" | "single" | "double" | "literal" | "folded";

interface Token {
  type: TokType;
  start: Mark;
  end: Mark;
  value: string;
  style: Style;
}

interface SimpleKey {
  possible: boolean;
  required: boolean;
  tokenNumber: number;
  mark: Mark;
}

const blank = (c: string): boolean => c === " " || c === "\t";
const brk = (c: string): boolean => c === "\n";
const breakz = (c: string): boolean => c === "\n" || c === "\0";
const blankz = (c: string): boolean => c === " " || c === "\t" || c === "\n" || c === "\0";
const INDICATORS = "-?:,[]{}#&*!|>'\"%@`";

class Scanner {
  private readonly s: string;
  private i = 0;
  private line = 0;
  private col = 0;
  private tokens: Token[] = [];
  private parsed = 0;
  private flow = 0;
  private indent = -1;
  private indents: number[] = [];
  private allowed = false;
  private keys: SimpleKey[] = [];
  private started = false;
  private ended = false;

  constructor(text: string) {
    this.s = text.replace(/\r\n?/g, "\n");
  }

  private ch(k = 0): string {
    return this.s[this.i + k] ?? "\0";
  }

  private mark(): Mark {
    return { index: this.i, line: this.line, column: this.col };
  }

  private skip(): void {
    this.i++;
    this.col++;
  }

  private skipLine(): void {
    this.i++;
    this.line++;
    this.col = 0;
  }

  private fail(context: Mark | null, problem: string): never {
    throw new YamlError(problem, this.mark(), true, context ?? this.mark());
  }

  peek(): Token {
    this.fetchMore();
    return this.tokens[0] as Token;
  }

  next(): Token {
    this.fetchMore();
    const t = this.tokens.shift() as Token;
    this.parsed++;
    if (t.type === "STREAM-END") this.ended = true;
    return t;
  }

  private valid(k: SimpleKey): boolean {
    if (!k.possible) return false;
    if (k.mark.line < this.line || k.mark.index + 1024 < this.i) {
      if (k.required) this.fail(k.mark, "could not find expected ':'");
      k.possible = false;
      return false;
    }
    return true;
  }

  private fetchMore(): void {
    for (;;) {
      let need = this.tokens.length === 0;
      if (!need) {
        for (let n = this.keys.length - 1; n >= 0; n--) {
          const k = this.keys[n] as SimpleKey;
          if (k.tokenNumber < this.parsed) break;
          if (this.valid(k) && k.tokenNumber === this.parsed) {
            need = true;
            break;
          }
        }
      }
      if (!need || this.ended) return;
      this.fetchNext();
    }
  }

  private add(type: TokType, start: Mark, end: Mark = start, value = "", style: Style = "plain"): void {
    this.tokens.push({ type, start, end, value, style });
  }

  private insert(at: number, token: Token): void {
    this.tokens.splice(at, 0, token);
  }

  private fetchNext(): void {
    if (!this.started) {
      this.started = true;
      this.indent = -1;
      this.keys.push({ possible: false, required: false, tokenNumber: 0, mark: this.mark() });
      this.allowed = true;
      this.add("STREAM-START", this.mark());
      return;
    }
    this.scanToNext();
    this.unroll(this.col);
    const c = this.ch();
    if (c === "\0") return this.fetchStreamEnd();
    if (this.col === 0 && (this.s.startsWith("---", this.i) || this.s.startsWith("...", this.i)) && blankz(this.ch(3))) {
      return this.fetchDocIndicator(this.ch() === "-" ? "DOC-START" : "DOC-END");
    }
    if (c === "[") return this.fetchFlowStart("FSS");
    if (c === "{") return this.fetchFlowStart("FMS");
    if (c === "]") return this.fetchFlowEnd("FSE");
    if (c === "}") return this.fetchFlowEnd("FME");
    if (c === ",") return this.fetchFlowEntry();
    if (c === "-" && blankz(this.ch(1))) return this.fetchBlockEntry();
    if (c === "?" && (this.flow > 0 || blankz(this.ch(1)))) return this.fetchKey();
    if (c === ":" && (this.flow > 0 || blankz(this.ch(1)))) return this.fetchValue();
    if (c === "*") return this.fetchAnchor("ALIAS");
    if (c === "&") return this.fetchAnchor("ANCHOR");
    if (c === "!") return this.fetchTag();
    if (c === "|" && this.flow === 0) return this.fetchBlockScalar(true);
    if (c === ">" && this.flow === 0) return this.fetchBlockScalar(false);
    if (c === "'") return this.fetchFlowScalar(true);
    if (c === '"') return this.fetchFlowScalar(false);
    if (
      !(blankz(c) || INDICATORS.includes(c)) ||
      (c === "-" && !blank(this.ch(1))) ||
      (this.flow === 0 && (c === "?" || c === ":") && !blankz(this.ch(1)))
    ) {
      return this.fetchPlain();
    }
    this.fail(this.mark(), "found character that cannot start any token");
  }

  private scanToNext(): void {
    for (;;) {
      while (this.ch() === " " || ((this.flow > 0 || !this.allowed) && this.ch() === "\t")) this.skip();
      if (this.ch() === "#") while (!breakz(this.ch())) this.skip();
      if (brk(this.ch())) {
        this.skipLine();
        if (this.flow === 0) this.allowed = true;
      } else break;
    }
  }

  private unroll(column: number): void {
    if (this.flow > 0) return;
    while (this.indent > column) {
      this.add("BE", this.mark());
      this.indent = this.indents.pop() ?? -1;
    }
  }

  private roll(column: number, number: number, type: TokType, mark: Mark): void {
    if (this.flow > 0) return;
    if (this.indent < column) {
      this.indents.push(this.indent);
      this.indent = column;
      const token: Token = { type, start: mark, end: mark, value: "", style: "plain" };
      if (number === -1) this.tokens.push(token);
      else this.insert(number - this.parsed, token);
    }
  }

  private top(): SimpleKey {
    return this.keys[this.keys.length - 1] as SimpleKey;
  }

  private saveKey(): void {
    const required = this.flow === 0 && this.indent === this.col;
    if (this.allowed) {
      this.removeKey();
      this.keys[this.keys.length - 1] = { possible: true, required, tokenNumber: this.parsed + this.tokens.length, mark: this.mark() };
    }
  }

  private removeKey(): void {
    const k = this.top();
    if (k.possible && k.required) this.fail(k.mark, "could not find expected ':'");
    k.possible = false;
  }

  private fetchStreamEnd(): void {
    if (this.col !== 0) {
      this.col = 0;
      this.line++;
    }
    this.unroll(-1);
    this.removeKey();
    this.allowed = false;
    this.add("STREAM-END", this.mark());
  }

  private fetchDocIndicator(type: TokType): void {
    this.unroll(-1);
    this.removeKey();
    this.allowed = false;
    const start = this.mark();
    this.skip();
    this.skip();
    this.skip();
    this.add(type, start, this.mark());
  }

  private fetchFlowStart(type: TokType): void {
    this.saveKey();
    this.keys.push({ possible: false, required: false, tokenNumber: 0, mark: this.mark() });
    this.flow++;
    this.allowed = true;
    const start = this.mark();
    this.skip();
    this.add(type, start, this.mark());
  }

  private fetchFlowEnd(type: TokType): void {
    this.removeKey();
    if (this.flow > 0) {
      this.flow--;
      this.keys.pop();
    }
    this.allowed = false;
    const start = this.mark();
    this.skip();
    this.add(type, start, this.mark());
  }

  private fetchFlowEntry(): void {
    this.removeKey();
    this.allowed = true;
    const start = this.mark();
    this.skip();
    this.add("FLOW-ENTRY", start, this.mark());
  }

  private fetchBlockEntry(): void {
    if (this.flow === 0) {
      if (!this.allowed) this.fail(this.mark(), "block sequence entries are not allowed in this context");
      this.roll(this.col, -1, "BSS", this.mark());
    }
    this.removeKey();
    this.allowed = true;
    const start = this.mark();
    this.skip();
    this.add("BLOCK-ENTRY", start, this.mark());
  }

  private fetchKey(): void {
    if (this.flow === 0) {
      if (!this.allowed) this.fail(this.mark(), "mapping keys are not allowed in this context");
      this.roll(this.col, -1, "BMS", this.mark());
    }
    this.removeKey();
    this.allowed = this.flow === 0;
    const start = this.mark();
    this.skip();
    this.add("KEY", start, this.mark());
  }

  private fetchValue(): void {
    const k = this.top();
    if (this.valid(k)) {
      this.insert(k.tokenNumber - this.parsed, { type: "KEY", start: k.mark, end: k.mark, value: "", style: "plain" });
      this.roll(k.mark.column, k.tokenNumber, "BMS", k.mark);
      k.possible = false;
      this.allowed = false;
    } else {
      if (this.flow === 0) {
        if (!this.allowed) this.fail(this.mark(), "mapping values are not allowed in this context");
        this.roll(this.col, -1, "BMS", this.mark());
      }
      this.allowed = this.flow === 0;
    }
    const start = this.mark();
    this.skip();
    this.add("VALUE", start, this.mark());
  }

  private fetchAnchor(type: TokType): void {
    this.saveKey();
    this.allowed = false;
    const start = this.mark();
    this.skip();
    let name = "";
    while (/[0-9A-Za-z_-]/.test(this.ch())) {
      name += this.ch();
      this.skip();
    }
    const c = this.ch();
    if (!name || !(blankz(c) || "?:,]}%@`".includes(c))) {
      this.fail(start, "did not find expected alphabetic or numeric character");
    }
    this.add(type, start, this.mark(), name);
  }

  private fetchTag(): void {
    this.saveKey();
    this.allowed = false;
    const start = this.mark();
    let tag = "";
    while (!blankz(this.ch()) && !(this.flow > 0 && ",[]{}".includes(this.ch()))) {
      tag += this.ch();
      this.skip();
    }
    this.add("TAG", start, this.mark(), tag);
  }

  private fetchBlockScalar(literal: boolean): void {
    this.removeKey();
    this.allowed = true;
    const start = this.mark();
    this.skip();
    let chomp = 0;
    let increment = 0;
    const digit = (): void => {
      if (this.ch() === "0") this.fail(start, "found an indentation indicator equal to 0");
      increment = Number(this.ch());
      this.skip();
    };
    if (this.ch() === "+" || this.ch() === "-") {
      chomp = this.ch() === "+" ? 1 : -1;
      this.skip();
      if (/[0-9]/.test(this.ch())) digit();
    } else if (/[0-9]/.test(this.ch())) {
      digit();
      if (this.ch() === "+" || this.ch() === "-") {
        chomp = this.ch() === "+" ? 1 : -1;
        this.skip();
      }
    }
    while (blank(this.ch())) this.skip();
    if (this.ch() === "#") while (!breakz(this.ch())) this.skip();
    if (!breakz(this.ch())) this.fail(start, "did not find expected comment or line break");
    if (brk(this.ch())) this.skipLine();
    let end = this.mark();
    let indent = increment ? (this.indent >= 0 ? this.indent + increment : increment) : 0;
    const breaks = (): string => {
      let out = "";
      let max = 0;
      for (;;) {
        while ((indent === 0 || this.col < indent) && this.ch() === " ") this.skip();
        if (this.col > max) max = this.col;
        if ((indent === 0 || this.col < indent) && this.ch() === "\t") {
          this.fail(start, "found a tab character where an indentation space is expected");
        }
        if (!brk(this.ch())) break;
        out += "\n";
        this.skipLine();
        end = this.mark();
      }
      if (indent === 0) indent = Math.max(max, this.indent + 1, 1);
      return out;
    };
    let trailing = breaks();
    let text = "";
    let leading = "";
    let leadingBlank = false;
    while (this.col === indent && this.ch() !== "\0") {
      const trailingBlank = blank(this.ch());
      if (!literal && leading.startsWith("\n") && !leadingBlank && !trailingBlank) {
        if (trailing.length === 0) text += " ";
        leading = "";
      } else {
        text += leading;
        leading = "";
      }
      text += trailing;
      trailing = "";
      leadingBlank = blank(this.ch());
      while (!breakz(this.ch())) {
        text += this.ch();
        this.skip();
      }
      if (brk(this.ch())) {
        leading = "\n";
        this.skipLine();
      }
      end = this.mark();
      trailing = breaks();
    }
    if (chomp !== -1) text += leading;
    if (chomp === 1) text += trailing;
    this.add("SCALAR", start, end, text, literal ? "literal" : "folded");
  }

  private fetchFlowScalar(single: boolean): void {
    this.saveKey();
    this.allowed = false;
    const start = this.mark();
    this.skip();
    let text = "";
    const quote = single ? "'" : '"';
    for (;;) {
      if (this.col === 0 && (this.s.startsWith("---", this.i) || this.s.startsWith("...", this.i)) && blankz(this.ch(3))) {
        this.fail(start, "found unexpected document indicator");
      }
      if (this.ch() === "\0") this.fail(start, "found unexpected end of stream");
      let leadingBlanks = false;
      while (!blankz(this.ch())) {
        const c = this.ch();
        if (single && c === "'" && this.ch(1) === "'") {
          text += "'";
          this.skip();
          this.skip();
        } else if (c === quote) break;
        else if (!single && c === "\\" && brk(this.ch(1))) {
          this.skip();
          this.skipLine();
          leadingBlanks = true;
          break;
        } else if (!single && c === "\\") {
          const e = this.ch(1);
          const simple: Record<string, string> = {
            "0": "\0", a: "\x07", b: "\b", t: "\t", "\t": "\t", n: "\n", v: "\v", f: "\f", r: "\r", e: "\x1b",
            " ": " ", '"': '"', "/": "/", "\\": "\\", N: "\x85", _: "\xa0", L: "\u2028", P: "\u2029",
          };
          const width = e === "x" ? 2 : e === "u" ? 4 : e === "U" ? 8 : 0;
          if (simple[e] !== undefined) {
            text += simple[e];
            this.skip();
            this.skip();
          } else if (width) {
            this.skip();
            this.skip();
            let hex = "";
            for (let k = 0; k < width; k++) {
              if (!/[0-9a-fA-F]/.test(this.ch())) this.fail(start, "did not find expected hexdecimal number");
              hex += this.ch();
              this.skip();
            }
            text += String.fromCodePoint(parseInt(hex, 16));
          } else this.fail(start, "found unknown escape character");
        } else {
          text += c;
          this.skip();
        }
      }
      if (this.ch() === quote) break;
      let whitespaces = "";
      let leadingBreak = "";
      let trailingBreaks = "";
      while (blank(this.ch()) || brk(this.ch())) {
        if (blank(this.ch())) {
          if (!leadingBlanks) whitespaces += this.ch();
          this.skip();
        } else if (!leadingBlanks) {
          whitespaces = "";
          leadingBreak = "\n";
          this.skipLine();
          leadingBlanks = true;
        } else {
          trailingBreaks += "\n";
          this.skipLine();
        }
      }
      if (leadingBlanks) {
        if (leadingBreak.startsWith("\n")) text += trailingBreaks.length === 0 ? " " : trailingBreaks;
        else text += leadingBreak + trailingBreaks;
      } else text += whitespaces;
    }
    this.skip();
    this.add("SCALAR", start, this.mark(), text, single ? "single" : "double");
  }

  private fetchPlain(): void {
    this.saveKey();
    this.allowed = false;
    const start = this.mark();
    let end = this.mark();
    let text = "";
    let whitespaces = "";
    let leadingBreak = "";
    let trailingBreaks = "";
    let leadingBlanks = false;
    const indent = this.indent + 1;
    for (;;) {
      if (this.col === 0 && (this.s.startsWith("---", this.i) || this.s.startsWith("...", this.i)) && blankz(this.ch(3))) break;
      if (this.ch() === "#") break;
      while (!blankz(this.ch())) {
        const c = this.ch();
        if ((c === ":" && blankz(this.ch(1))) || (this.flow > 0 && ",?[]{}".includes(c))) break;
        if (leadingBlanks || whitespaces) {
          if (leadingBlanks) {
            if (leadingBreak.startsWith("\n")) text += trailingBreaks.length === 0 ? " " : trailingBreaks;
            else text += leadingBreak + trailingBreaks;
            trailingBreaks = "";
            leadingBreak = "";
            leadingBlanks = false;
          } else {
            text += whitespaces;
            whitespaces = "";
          }
        }
        text += c;
        this.skip();
        end = this.mark();
      }
      if (!(blank(this.ch()) || brk(this.ch()))) break;
      while (blank(this.ch()) || brk(this.ch())) {
        if (blank(this.ch())) {
          if (leadingBlanks && this.col < indent && this.ch() === "\t") {
            this.fail(start, "found a tab character that violates indentation");
          }
          if (!leadingBlanks) whitespaces += this.ch();
          this.skip();
        } else if (!leadingBlanks) {
          whitespaces = "";
          leadingBreak = "\n";
          this.skipLine();
          leadingBlanks = true;
        } else {
          trailingBreaks += "\n";
          this.skipLine();
        }
      }
      if (this.flow === 0 && this.col < indent) break;
    }
    this.add("SCALAR", start, end, text, "plain");
    if (leadingBlanks) this.allowed = true;
  }
}

export interface YNode {
  kind: "scalar" | "seq" | "map" | "alias";
  value: string;
  style: Style;
  tag: string;
  anchor: string;
  items: YNode[];
  pairs: [YNode, YNode][];
  start: Mark;
}

function node(kind: YNode["kind"], start: Mark, extra: Partial<YNode> = {}): YNode {
  return { kind, value: "", style: "plain", tag: "", anchor: "", items: [], pairs: [], start, ...extra };
}

class Parser {
  private readonly sc: Scanner;

  constructor(sc: Scanner) {
    this.sc = sc;
  }

  private fail(problem: string, at: Mark, context: Mark | null = null): never {
    throw new YamlError(problem, at, false, context);
  }

  first(): YNode | null {
    this.sc.next();
    const t = this.sc.peek();
    if (t.type === "STREAM-END") return null;
    if (t.type !== "DOC-START") return this.node(true, false);
    this.sc.next();
    const n = this.sc.peek();
    return n.type === "DOC-START" || n.type === "DOC-END" || n.type === "STREAM-END" ? null : this.node(true, false);
  }

  finish(): void {
    this.sc.peek();
  }

  private empty(at: Mark): YNode {
    return node("scalar", at, { value: "", style: "plain" });
  }

  private node(block: boolean, indentless: boolean): YNode {
    let t = this.sc.peek();
    if (t.type === "ALIAS") {
      this.sc.next();
      return node("alias", t.start, { value: t.value });
    }
    const start = t.start;
    let anchor = "";
    let tag = "";
    while (t.type === "ANCHOR" || t.type === "TAG") {
      this.sc.next();
      if (t.type === "ANCHOR") anchor = t.value;
      else tag = t.value;
      t = this.sc.peek();
    }
    let out: YNode;
    if (indentless && t.type === "BLOCK-ENTRY") out = this.indentless(t.start);
    else if (t.type === "SCALAR") {
      this.sc.next();
      out = node("scalar", t.start, { value: t.value, style: t.style });
    } else if (t.type === "FSS") out = this.flowSeq();
    else if (t.type === "FMS") out = this.flowMap();
    else if (block && t.type === "BSS") out = this.blockSeq();
    else if (block && t.type === "BMS") out = this.blockMap();
    else if (anchor || tag) out = this.empty(t.start);
    else this.fail("did not find expected node content", t.start, start);
    out.anchor = anchor;
    out.tag = tag;
    return out;
  }

  private blockMap(): YNode {
    const open = this.sc.next();
    const out = node("map", open.start);
    for (;;) {
      let t = this.sc.peek();
      if (t.type === "BE") {
        this.sc.next();
        return out;
      }
      if (t.type !== "KEY") this.fail("did not find expected key", t.start, open.start);
      const after = t.end;
      this.sc.next();
      t = this.sc.peek();
      const key = t.type !== "KEY" && t.type !== "VALUE" && t.type !== "BE" ? this.node(true, true) : this.empty(after);
      t = this.sc.peek();
      let value: YNode;
      if (t.type === "VALUE") {
        const mark = t.end;
        this.sc.next();
        t = this.sc.peek();
        value = t.type !== "KEY" && t.type !== "VALUE" && t.type !== "BE" ? this.node(true, true) : this.empty(mark);
      } else value = this.empty(t.start);
      out.pairs.push([key, value]);
    }
  }

  private blockSeq(): YNode {
    const open = this.sc.next();
    const out = node("seq", open.start);
    for (;;) {
      let t = this.sc.peek();
      if (t.type === "BE") {
        this.sc.next();
        return out;
      }
      if (t.type !== "BLOCK-ENTRY") this.fail("did not find expected '-' indicator", t.start, open.start);
      const mark = t.end;
      this.sc.next();
      t = this.sc.peek();
      out.items.push(t.type !== "BLOCK-ENTRY" && t.type !== "BE" ? this.node(true, false) : this.empty(mark));
    }
  }

  private indentless(start: Mark): YNode {
    const out = node("seq", start);
    for (;;) {
      let t = this.sc.peek();
      if (t.type !== "BLOCK-ENTRY") return out;
      const mark = t.end;
      this.sc.next();
      t = this.sc.peek();
      out.items.push(
        t.type !== "BLOCK-ENTRY" && t.type !== "KEY" && t.type !== "VALUE" && t.type !== "BE" ? this.node(true, false) : this.empty(mark),
      );
    }
  }

  private flowSeq(): YNode {
    const open = this.sc.next();
    const out = node("seq", open.start);
    let first = true;
    for (;;) {
      let t = this.sc.peek();
      if (t.type !== "FSE") {
        if (!first) {
          if (t.type === "FLOW-ENTRY") {
            this.sc.next();
            t = this.sc.peek();
          } else this.fail("did not find expected ',' or ']'", t.start, open.start);
        }
        if (t.type === "KEY") {
          const pair = node("map", t.start);
          const after = t.end;
          this.sc.next();
          t = this.sc.peek();
          const key = t.type !== "VALUE" && t.type !== "FLOW-ENTRY" && t.type !== "FSE" ? this.node(false, false) : this.empty(after);
          t = this.sc.peek();
          let value: YNode;
          if (t.type === "VALUE") {
            const mark = t.end;
            this.sc.next();
            t = this.sc.peek();
            value = t.type !== "FLOW-ENTRY" && t.type !== "FSE" ? this.node(false, false) : this.empty(mark);
          } else value = this.empty(t.start);
          pair.pairs.push([key, value]);
          out.items.push(pair);
        } else if (t.type !== "FSE") out.items.push(this.node(false, false));
      }
      if (this.sc.peek().type === "FSE") {
        this.sc.next();
        return out;
      }
      first = false;
    }
  }

  private flowMap(): YNode {
    const open = this.sc.next();
    const out = node("map", open.start);
    let first = true;
    for (;;) {
      let t = this.sc.peek();
      if (t.type !== "FME") {
        if (!first) {
          if (t.type === "FLOW-ENTRY") {
            this.sc.next();
            t = this.sc.peek();
          } else this.fail("did not find expected ',' or '}'", t.start, open.start);
        }
        if (t.type === "KEY") {
          const after = t.end;
          this.sc.next();
          t = this.sc.peek();
          const key = t.type !== "VALUE" && t.type !== "FLOW-ENTRY" && t.type !== "FME" ? this.node(false, false) : this.empty(after);
          t = this.sc.peek();
          let value: YNode;
          if (t.type === "VALUE") {
            const mark = t.end;
            this.sc.next();
            t = this.sc.peek();
            value = t.type !== "FLOW-ENTRY" && t.type !== "FME" ? this.node(false, false) : this.empty(mark);
          } else value = this.empty(t.start);
          out.pairs.push([key, value]);
        } else if (t.type !== "FME") {
          const key = this.node(false, false);
          out.pairs.push([key, this.empty(this.sc.peek().start)]);
        }
      }
      if (this.sc.peek().type === "FME") {
        this.sc.next();
        return out;
      }
      first = false;
    }
  }
}

export function parseFirst(text: string): YNode | null {
  const parser = new Parser(new Scanner(text));
  const root = parser.first();
  parser.finish();
  return root;
}

const BOOL_TRUE = new Set(["y", "Y", "yes", "Yes", "YES", "true", "True", "TRUE", "on", "On", "ON"]);
const BOOL_FALSE = new Set(["n", "N", "no", "No", "NO", "false", "False", "FALSE", "off", "Off", "OFF"]);
const NULLS = new Set(["", "~", "null", "Null", "NULL"]);
const FLOAT_RE = /^[-+]?(\.[0-9]+|[0-9]+(\.[0-9]*)?)([eE][-+]?[0-9]+)?$/;
const SPECIAL_FLOAT: Record<string, number> = {
  ".nan": NaN, ".NaN": NaN, ".NAN": NaN,
  ".inf": Infinity, ".Inf": Infinity, ".INF": Infinity, "+.inf": Infinity, "+.Inf": Infinity, "+.INF": Infinity,
  "-.inf": -Infinity, "-.Inf": -Infinity, "-.INF": -Infinity,
};

export function parseGoInt(text: string): number | null {
  let s = text;
  let sign = 1;
  if (s.startsWith("+") || s.startsWith("-")) {
    if (s[0] === "-") sign = -1;
    s = s.slice(1);
  }
  let base = 10;
  let digits = s;
  if (/^0[xX]/.test(s)) {
    base = 16;
    digits = s.slice(2);
  } else if (/^0[oO]/.test(s)) {
    base = 8;
    digits = s.slice(2);
  } else if (/^0[bB]/.test(s)) {
    base = 2;
    digits = s.slice(2);
  } else if (/^0[0-9]/.test(s)) {
    base = 8;
    digits = s.slice(1);
  }
  const valid = base === 16 ? /^[0-9a-fA-F]+$/ : base === 8 ? /^[0-7]+$/ : base === 2 ? /^[01]+$/ : /^[0-9]+$/;
  if (!valid.test(digits)) return null;
  const n = parseInt(digits, base) * sign + 0;
  if (!Number.isFinite(n) || Math.abs(n) > 2 ** 63) return null;
  return n;
}

export type Resolved = { tag: "null" } | { tag: "bool"; v: boolean } | { tag: "int"; v: number } | { tag: "float"; v: number } | { tag: "str" } | { tag: "timestamp" } | { tag: "merge" };

export function resolve(s: string): Resolved {
  if (NULLS.has(s)) return { tag: "null" };
  if (BOOL_TRUE.has(s)) return { tag: "bool", v: true };
  if (BOOL_FALSE.has(s)) return { tag: "bool", v: false };
  if (s in SPECIAL_FLOAT) return { tag: "float", v: SPECIAL_FLOAT[s] as number };
  if (s === "<<") return { tag: "merge" };
  if (!"+-.0123456789".includes(s[0] ?? "")) return { tag: "str" };
  const plain = s.replace(/_/g, "");
  const i = parseGoInt(plain);
  if (i !== null) return { tag: "int", v: i };
  if (FLOAT_RE.test(plain)) return { tag: "float", v: parseFloat(plain) };
  if (/^[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}(([Tt]| +)[0-9]{1,2}:[0-9]{2}:[0-9]{2}(\.[0-9]*)?( *(Z|[-+][0-9]{1,2}(:[0-9]{2})?))?)?$/.test(s)) {
    return { tag: "timestamp" };
  }
  return { tag: "str" };
}

export function isBase60Float(s: string): boolean {
  return /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+(?:\.[0-9_]*)?$/.test(s);
}

export class ConvertError extends Error {}

function scalarValue(n: YNode): V {
  const tag = n.tag;
  if (tag === "!!str" || tag === "!") return n.value;
  if (n.style !== "plain" && !tag) return n.value;
  const r = resolve(n.value);
  if (tag === "!!int" && r.tag === "int") return r.v;
  if (tag === "!!float" && (r.tag === "int" || r.tag === "float")) return r.v;
  if (tag === "!!bool" && r.tag === "bool") return r.v;
  if (tag === "!!null") return null;
  switch (r.tag) {
    case "null":
      return null;
    case "bool":
      return r.v;
    case "int":
    case "float":
      return r.v;
    default:
      return n.value;
  }
}

export function goPrint(v: V, top = true): string {
  if (v === null) return top ? "<nil>" : "<nil>";
  if (typeof v === "string") return v;
  if (typeof v === "boolean") return String(v);
  if (typeof v === "number") return formatFloat(v);
  if (v instanceof Int) return String(v.n);
  if (Array.isArray(v)) return `[${v.map((x) => goPrint(x, false)).join(" ")}]`;
  const keys = [...v.keys()].sort(byteCompare);
  return `map[${keys.map((k) => `${k}:${goPrint(v.get(k) ?? null, false)}`).join(" ")}]`;
}

export function byteCompare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function formatFloat(n: number): string {
  if (Number.isNaN(n)) return "NaN";
  if (n === Infinity) return "+Inf";
  if (n === -Infinity) return "-Inf";
  if (n === 0) return Object.is(n, -0) ? "-0" : "0";
  const [mant, expText] = n.toExponential().split("e");
  const exp = Number(expText);
  if (exp < -4 || exp >= 21 || exp >= 6) {
    const sign = exp < 0 ? "-" : "+";
    const e = String(Math.abs(exp)).padStart(2, "0");
    return `${mant}e${sign}${e}`;
  }
  return String(n);
}

export interface Located {
  value: V;
  lines: Map<string, number>;
}

export function toValue(n: YNode | null, anchors: Map<string, YNode>, path: string, lines: Map<string, number> | null): V {
  if (!n) return null;
  if (n.anchor) anchors.set(n.anchor, n);
  if (n.kind === "alias") {
    const target = anchors.get(n.value);
    if (!target) throw new ConvertError(`error converting YAML to JSON: yaml: unknown anchor '${n.value}' referenced`);
    return toValue(target, anchors, path, null);
  }
  if (n.kind === "scalar") return scalarValue(n);
  if (n.kind === "seq") return n.items.map((item, i) => toValue(item, anchors, `${path}[${i}]`, lines));
  const out: VMap = new Map();
  for (const [k, v] of n.pairs) {
    const key = k.kind === "scalar" ? scalarValue(k) : k.kind === "alias" ? toValue(k, anchors, path, null) : undefined;
    const value = toValue(v, anchors, "", null);
    let name: string;
    if (typeof key === "string") name = key;
    else if (typeof key === "boolean") name = String(key);
    else if (typeof key === "number") name = Number.isInteger(key) && Math.abs(key) < 2 ** 53 ? String(key) : formatFloat(key);
    else {
      throw new ConvertError(`error converting YAML to JSON: unsupported map key of type: %!s(<nil>), key: <nil>, value: ${goPrint(value)}`);
    }
    const p = path ? `${path}.${name}` : name;
    lines?.set(p, k.start.line + 1);
    out.set(name, toValue(v, anchors, p, lines));
  }
  return out;
}

export function jsonNumber(n: number): string {
  if (Number.isInteger(n) && Math.abs(n) < 1e21) return n.toFixed(0);
  const abs = Math.abs(n);
  if (abs < 1e-6 || abs >= 1e21) {
    const [m, e] = n.toExponential().split("e");
    const exp = Number(e);
    return `${m}e${exp < 0 ? "-" : "+"}${String(Math.abs(exp)).padStart(2, "0")}`;
  }
  return String(n);
}

export function toJson(v: V): string {
  if (v === null) return "null";
  if (typeof v === "boolean") return String(v);
  if (typeof v === "number") {
    if (!Number.isFinite(v)) throw new ConvertError(`json: unsupported value: ${formatFloat(v)}`);
    return jsonNumber(v);
  }
  if (v instanceof Int) return String(v.n);
  if (typeof v === "string") return jsonString(v);
  if (Array.isArray(v)) return `[${v.map(toJson).join(",")}]`;
  const keys = [...v.keys()].sort(byteCompare);
  return `{${keys.map((k) => `${jsonString(k)}:${toJson(v.get(k) ?? null)}`).join(",")}}`;
}

function jsonString(s: string): string {
  let out = '"';
  for (const c of s) {
    const code = c.codePointAt(0) ?? 0;
    if (c === '"') out += '\\"';
    else if (c === "\\") out += "\\\\";
    else if (c === "\n") out += "\\n";
    else if (c === "\r") out += "\\r";
    else if (c === "\t") out += "\\t";
    else if (c === "<" || c === ">" || c === "&" || code === 0x2028 || code === 0x2029 || code < 0x20) {
      out += `\\u${code.toString(16).padStart(4, "0")}`;
    } else out += c;
  }
  return `${out}"`;
}

type EmitScalar = { kind: "int"; text: string } | { kind: "float"; v: number } | { kind: "bool"; v: boolean } | { kind: "null" } | { kind: "str"; v: string };
type Emit = EmitScalar | Emit[] | Map<string, Emit>;

function toEmit(v: V): Emit {
  if (v === null) return { kind: "null" };
  if (typeof v === "boolean") return { kind: "bool", v };
  if (typeof v === "string") return { kind: "str", v };
  if (v instanceof Int) return { kind: "int", text: String(v.n) };
  if (typeof v === "number") {
    const text = jsonNumber(v);
    if (/^-?[0-9]+$/.test(text) && Math.abs(v) <= 2 ** 63) return { kind: "int", text };
    return { kind: "float", v: parseFloat(text) };
  }
  if (Array.isArray(v)) return v.map(toEmit);
  const out = new Map<string, Emit>();
  for (const k of [...v.keys()].sort(byteCompare)) out.set(k, toEmit(v.get(k) ?? null));
  return out;
}

const WIDTH = 80;

interface Analysis {
  multiline: boolean;
  blockPlain: boolean;
  single: boolean;
  block: boolean;
}

function printable(c: string): boolean {
  const code = c.codePointAt(0) ?? 0;
  return code === 0x0a || (code >= 0x20 && code <= 0x7e) || code === 0x85 || (code >= 0xa0 && code <= 0xd7ff) || (code >= 0xe000 && code <= 0xfffd && code !== 0xfeff) || code >= 0x10000;
}

function analyze(value: string): Analysis {
  if (value === "") return { multiline: false, blockPlain: false, single: true, block: false };
  let blockIndicators = false;
  let flowIndicators = false;
  let lineBreaks = false;
  let special = false;
  let leadingSpace = false;
  let leadingBreak = false;
  let trailingSpace = false;
  let trailingBreak = false;
  let breakSpace = false;
  let spaceBreak = false;
  let precededByWhitespace = true;
  let previousSpace = false;
  let previousBreak = false;
  if (value.startsWith("---") || value.startsWith("...")) {
    blockIndicators = true;
    flowIndicators = true;
  }
  const chars = [...value];
  chars.forEach((c, i) => {
    const next = chars[i + 1];
    const followedByWhitespace = next === undefined || next === " " || next === "\t" || next === "\n";
    if (i === 0) {
      if ("#,[]{}&*!|>'\"%@`".includes(c)) {
        flowIndicators = true;
        blockIndicators = true;
      }
      if (c === "?" || c === ":") {
        flowIndicators = true;
        if (followedByWhitespace) blockIndicators = true;
      }
      if (c === "-" && followedByWhitespace) {
        flowIndicators = true;
        blockIndicators = true;
      }
    } else {
      if (",?[]{}".includes(c)) flowIndicators = true;
      if (c === ":") {
        flowIndicators = true;
        if (followedByWhitespace) blockIndicators = true;
      }
      if (c === "#" && precededByWhitespace) {
        flowIndicators = true;
        blockIndicators = true;
      }
    }
    if (!printable(c) || c === "\ufeff") special = true;
    if (c === "\n") lineBreaks = true;
    if (c === " ") {
      if (i === 0) leadingSpace = true;
      if (i === chars.length - 1) trailingSpace = true;
      if (previousBreak) breakSpace = true;
      previousSpace = true;
      previousBreak = false;
    } else if (c === "\n") {
      if (i === 0) leadingBreak = true;
      if (i === chars.length - 1) trailingBreak = true;
      if (previousSpace) spaceBreak = true;
      previousSpace = false;
      previousBreak = true;
    } else {
      previousSpace = false;
      previousBreak = false;
    }
    precededByWhitespace = c === " " || c === "\t" || c === "\n";
  });
  let blockPlain = true;
  let single = true;
  let block = true;
  if (leadingSpace || leadingBreak || trailingSpace || trailingBreak) blockPlain = false;
  if (trailingSpace) block = false;
  if (breakSpace) {
    blockPlain = false;
    single = false;
  }
  if (spaceBreak || special) {
    blockPlain = false;
    single = false;
    block = false;
  }
  if (lineBreaks) blockPlain = false;
  if (blockIndicators) blockPlain = false;
  void flowIndicators;
  return { multiline: lineBreaks, blockPlain, single, block };
}

function canUsePlain(s: string): boolean {
  return resolve(s).tag === "str" && !isBase60Float(s);
}

function foldWords(prefix: number, words: string, indent: string, wrapped: (line: string) => void, first: string): void {
  let column = prefix;
  let line = first;
  let spaces = false;
  const chars = [...words];
  chars.forEach((c, i) => {
    if (c === " ") {
      const next = chars[i + 1];
      if (!spaces && column > WIDTH && next !== " " && i !== 0 && i !== chars.length - 1) {
        wrapped(line);
        line = indent;
        column = indent.length;
      } else {
        line += c;
        column++;
      }
      spaces = true;
    } else {
      line += c;
      column++;
      spaces = false;
    }
  });
  wrapped(line);
}

function emitDouble(s: string): string {
  let out = '"';
  for (const c of s) {
    const code = c.codePointAt(0) ?? 0;
    if (c === '"') out += '\\"';
    else if (c === "\\") out += "\\\\";
    else if (printable(c) && c !== "\n" && c !== "\ufeff") out += c;
    else if (c === "\0") out += "\\0";
    else if (c === "\x07") out += "\\a";
    else if (c === "\b") out += "\\b";
    else if (c === "\t") out += "\\t";
    else if (c === "\n") out += "\\n";
    else if (c === "\v") out += "\\v";
    else if (c === "\f") out += "\\f";
    else if (c === "\r") out += "\\r";
    else if (c === "\x1b") out += "\\e";
    else if (code <= 0xff) out += `\\x${code.toString(16).toUpperCase().padStart(2, "0")}`;
    else if (code <= 0xffff) out += `\\u${code.toString(16).toUpperCase().padStart(4, "0")}`;
    else out += `\\U${code.toString(16).toUpperCase().padStart(8, "0")}`;
  }
  return `${out}"`;
}

function scalarText(e: EmitScalar): string {
  switch (e.kind) {
    case "null":
      return "null";
    case "bool":
      return String(e.v);
    case "int":
      return e.text;
    case "float":
      return Number.isNaN(e.v) ? ".nan" : e.v === Infinity ? ".inf" : e.v === -Infinity ? "-.inf" : formatFloat(e.v);
    default:
      return e.v;
  }
}

function isScalar(e: Emit): e is EmitScalar {
  return !Array.isArray(e) && !(e instanceof Map);
}

function keyText(k: string): string {
  const a = analyze(k);
  if (canUsePlain(k) && a.blockPlain) return k;
  if (!a.multiline && a.single && canUsePlain(k)) return `'${k.replace(/'/g, "''")}'`;
  return emitDouble(k);
}

function writeScalar(e: EmitScalar, column: number, indent: number, lines: string[], head: string): void {
  if (e.kind !== "str") {
    lines.push(head + scalarText(e));
    return;
  }
  const s = e.v;
  const a = analyze(s);
  const pad = " ".repeat(indent);
  if (s.includes("\n") && a.block) {
    const chomp = !s.endsWith("\n") ? "-" : s.endsWith("\n\n") || s === "\n" ? "+" : "";
    const hint = s.startsWith(" ") || s.startsWith("\n") ? "2" : "";
    lines.push(`${head}|${hint}${chomp}`);
    const body = s.endsWith("\n") ? s.slice(0, -1) : s;
    for (const l of body.split("\n")) lines.push(l === "" ? "" : pad + l);
    return;
  }
  const plain = canUsePlain(s);
  if (plain && a.blockPlain) {
    foldWords(column, s, pad, (l) => lines.push(l), head);
    return;
  }
  if (plain && a.single && !a.multiline) {
    foldWords(column, `'${s.replace(/'/g, "''")}'`, pad, (l) => lines.push(l), head);
    return;
  }
  foldWords(column, emitDouble(s), pad, (l) => lines.push(l), head);
}

function writeNode(e: Emit, indent: number, lines: string[], head: string, inSeq: boolean): void {
  if (isScalar(e)) {
    writeScalar(e, head.length, indent + 2, lines, head);
    return;
  }
  if (Array.isArray(e)) {
    if (e.length === 0) {
      lines.push(`${head}[]`);
      return;
    }
    const pad = " ".repeat(indent);
    let first = true;
    for (const item of e) {
      const lead = first && inSeq ? `${head}- ` : `${pad}- `;
      if (!(first && inSeq) && first && head.trim()) lines.push(head.trimEnd());
      first = false;
      writeItem(item, indent, lines, lead);
    }
    return;
  }
  if (e.size === 0) {
    lines.push(`${head}{}`);
    return;
  }
  const pad = " ".repeat(indent);
  let first = true;
  for (const [k, v] of e) {
    const keyHead = (first && inSeq ? head : pad) + `${keyText(k)}:`;
    if (!(first && inSeq) && first && head.trim()) lines.push(head.trimEnd());
    first = false;
    writeValue(v, indent, lines, keyHead);
  }
}

function writeItem(item: Emit, indent: number, lines: string[], lead: string): void {
  if (isScalar(item)) {
    writeScalar(item, lead.length, indent + 2, lines, lead);
    return;
  }
  if (Array.isArray(item) ? item.length === 0 : item.size === 0) {
    lines.push(lead + (Array.isArray(item) ? "[]" : "{}"));
    return;
  }
  writeNode(item, indent + 2, lines, lead, true);
}

function writeValue(v: Emit, indent: number, lines: string[], keyHead: string): void {
  if (isScalar(v)) {
    writeScalar(v, keyHead.length + 1, indent + 2, lines, `${keyHead} `);
    return;
  }
  if (Array.isArray(v)) {
    if (v.length === 0) {
      lines.push(`${keyHead} []`);
      return;
    }
    lines.push(keyHead);
    const pad = " ".repeat(indent);
    for (const item of v) writeItem(item, indent, lines, `${pad}- `);
    return;
  }
  if (v.size === 0) {
    lines.push(`${keyHead} {}`);
    return;
  }
  lines.push(keyHead);
  writeNode(v, indent + 2, lines, "", false);
}

export function toYaml(v: V): string {
  const e = toEmit(v);
  const lines: string[] = [];
  if (isScalar(e)) writeScalar(e, 0, 2, lines, "");
  else if (Array.isArray(e)) {
    if (e.length === 0) lines.push("[]");
    else for (const item of e) writeItem(item, 0, lines, "- ");
  } else if (e.size === 0) lines.push("{}");
  else writeNode(e, 0, lines, "", false);
  return lines.join("\n");
}

export function scalarYaml(v: V): string {
  if (v === null || typeof v !== "object" || v instanceof Int) {
    const text = toYaml(v);
    return text.includes("\n") ? emitDouble(String(v)) : text;
  }
  return Array.isArray(v) ? (v.length ? "" : "[]") : v.size ? "" : "{}";
}

export function keyYaml(k: string): string {
  return keyText(k);
}
