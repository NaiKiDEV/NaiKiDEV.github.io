import { Recorder, type Frame, type Span, type Trace } from "./trace.ts";
import { ConvertError, Int, byteCompare, goPrint, isMap, parseFirst, toJson, toValue, toYaml, YamlError, type V, type VMap } from "./yaml.ts";

export interface GoErr {
  readonly msg: string;
  readonly wrapped: GoErr | null;
  readonly exec: boolean;
}

export function goErr(msg: string, wrapped: GoErr | null = null, exec = false): GoErr {
  return { msg, wrapped, exec };
}

export class ParseError extends Error {
  readonly file: string;
  readonly line: number;
  readonly detail: string;

  constructor(file: string, line: number, detail: string) {
    super(`template: ${file}:${line}: ${detail}`);
    this.file = file;
    this.line = line;
    this.detail = detail;
  }
}

export class ExecPanic extends Error {
  readonly err: GoErr;
  readonly file: string;
  readonly line: number;

  constructor(err: GoErr, file: string, line: number) {
    super(err.msg);
    this.err = err;
    this.file = file;
    this.line = line;
  }
}

class FuncError extends Error {
  readonly err: GoErr;

  constructor(err: GoErr) {
    super(err.msg);
    this.err = err;
  }
}

class Control {
  readonly kind: "break" | "continue";

  constructor(kind: "break" | "continue") {
    this.kind = kind;
  }
}

type Val = V | undefined;

type ItemType =
  | "text" | "left" | "right" | "space" | "ident" | "field" | "var" | "dot" | "string" | "raw" | "number" | "bool" | "nil"
  | "pipe" | "lparen" | "rparen" | "assign" | "declare" | "char" | "eof" | "error"
  | "if" | "else" | "end" | "range" | "with" | "define" | "template" | "block" | "break" | "continue";

interface Item {
  type: ItemType;
  val: string;
  pos: number;
}

const KEYWORDS = new Set(["if", "else", "end", "range", "with", "define", "template", "block", "break", "continue"]);
const SPACE = (c: string | undefined): boolean => c === " " || c === "\t" || c === "\r" || c === "\n";
const ALNUM = (c: string | undefined): boolean => c !== undefined && /[\p{L}\p{N}_]/u.test(c);

function lex(input: string): Item[] {
  const items: Item[] = [];
  let pos = 0;
  const push = (type: ItemType, val: string, at: number): void => {
    items.push({ type, val, pos: at });
  };
  const rightTrim = (p: number): boolean => SPACE(input[p]) && input[p + 1] === "-" && input.startsWith("}}", p + 2);
  const terminator = (p: number): boolean => {
    const c = input[p];
    return c === undefined || SPACE(c) || ".,|:)(".includes(c) || input.startsWith("}}", p);
  };
  for (;;) {
    const x = input.indexOf("{{", pos);
    if (x < 0) {
      if (pos < input.length) push("text", input.slice(pos), pos);
      push("eof", "", input.length);
      return items;
    }
    const trimLeft = input[x + 2] === "-" && SPACE(input[x + 3]);
    let text = input.slice(pos, x);
    if (trimLeft) text = text.replace(/[ \t\r\n]+$/, "");
    if (text) push("text", text, pos);
    let p = x + 2 + (trimLeft ? 2 : 0);
    if (input.startsWith("/*", p)) {
      const close = input.indexOf("*/", p + 2);
      if (close < 0) {
        push("error", "unclosed comment", x);
        return items;
      }
      p = close + 2;
      let trim = false;
      if (rightTrim(p)) {
        trim = true;
        p += 4;
      } else if (input.startsWith("}}", p)) p += 2;
      else {
        push("error", "comment ends before closing delimiter", x);
        return items;
      }
      if (trim) while (SPACE(input[p])) p++;
      pos = p;
      continue;
    }
    push("left", "{{", x);
    let paren = 0;
    for (;;) {
      const trim = rightTrim(p);
      if (trim || input.startsWith("}}", p)) {
        if (paren > 0) {
          push("error", "unclosed left paren", p);
          return items;
        }
        push("right", "}}", p);
        p += trim ? 4 : 2;
        if (trim) while (SPACE(input[p])) p++;
        break;
      }
      const c = input[p];
      const start = p;
      if (c === undefined) {
        push("error", "unclosed action", x);
        return items;
      }
      if (SPACE(c)) {
        let n = 0;
        while (SPACE(input[p])) {
          p++;
          n++;
        }
        if (input[p] === "-" && input.startsWith("}}", p + 1)) {
          p--;
          if (n === 1) continue;
          push("space", input.slice(start, p), start);
          continue;
        }
        push("space", input.slice(start, p), start);
        continue;
      }
      if (c === "=") {
        push("assign", "=", p++);
        continue;
      }
      if (c === ":") {
        if (input[p + 1] !== "=") {
          push("error", "expected :=", p);
          return items;
        }
        push("declare", ":=", p);
        p += 2;
        continue;
      }
      if (c === "|") {
        push("pipe", "|", p++);
        continue;
      }
      if (c === '"') {
        p++;
        for (;;) {
          const d = input[p];
          if (d === undefined || d === "\n") {
            push("error", "unterminated quoted string", start);
            return items;
          }
          if (d === "\\") p += 2;
          else if (d === '"') break;
          else p++;
        }
        p++;
        push("string", input.slice(start, p), start);
        continue;
      }
      if (c === "`") {
        const close = input.indexOf("`", p + 1);
        if (close < 0) {
          push("error", "unterminated raw quoted string", start);
          return items;
        }
        p = close + 1;
        push("raw", input.slice(start, p), start);
        continue;
      }
      if (c === "$") {
        p++;
        while (ALNUM(input[p])) p++;
        if (!terminator(p)) {
          push("error", `bad character U+${(input.codePointAt(p) ?? 0).toString(16).toUpperCase().padStart(4, "0")} '${input[p]}'`, p);
          return items;
        }
        push("var", input.slice(start, p), start);
        continue;
      }
      if (c === "." && !/[0-9]/.test(input[p + 1] ?? "")) {
        p++;
        if (terminator(p)) {
          push("dot", ".", start);
          continue;
        }
        while (ALNUM(input[p])) p++;
        if (!terminator(p)) {
          push("error", `bad character U+${(input.codePointAt(p) ?? 0).toString(16).toUpperCase().padStart(4, "0")} '${input[p]}'`, p);
          return items;
        }
        push("field", input.slice(start, p), start);
        continue;
      }
      if (c === "." || c === "+" || c === "-" || /[0-9]/.test(c)) {
        const m = /^[+-]?(0[xX][0-9a-fA-F_]*(\.[0-9a-fA-F_]*)?([pP][+-]?[0-9_]+)?|0[bB][01_]+|0[oO][0-7_]+|[0-9_]*(\.[0-9_]*)?([eE][+-]?[0-9_]+)?)i?/.exec(input.slice(p));
        const text = m?.[0] ?? "";
        p += text.length;
        if (!text || ALNUM(input[p])) {
          push("error", `bad number syntax: "${input.slice(start, p + 1)}"`, start);
          return items;
        }
        push("number", text, start);
        continue;
      }
      if (ALNUM(c)) {
        while (ALNUM(input[p])) p++;
        if (!terminator(p)) {
          push("error", `bad character U+${(input.codePointAt(p) ?? 0).toString(16).toUpperCase().padStart(4, "0")} '${input[p]}'`, p);
          return items;
        }
        const word = input.slice(start, p);
        if (KEYWORDS.has(word)) push(word as ItemType, word, start);
        else if (word === "true" || word === "false") push("bool", word, start);
        else if (word === "nil") push("nil", word, start);
        else push("ident", word, start);
        continue;
      }
      if (c === "(") {
        push("lparen", "(", p++);
        paren++;
        continue;
      }
      if (c === ")") {
        push("rparen", ")", p++);
        paren--;
        if (paren < 0) {
          push("error", "unexpected right paren", start);
          return items;
        }
        continue;
      }
      if (c.charCodeAt(0) < 128 && c.charCodeAt(0) >= 32) {
        push("char", c, p++);
        continue;
      }
      push("error", `unrecognized character in action: U+${(c.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")} '${c}'`, p);
      return items;
    }
    pos = p;
  }
}

type Arg =
  | { t: "field"; idents: string[]; pos: number }
  | { t: "var"; idents: string[]; pos: number }
  | { t: "dot"; pos: number }
  | { t: "nil"; pos: number }
  | { t: "bool"; v: boolean; pos: number }
  | { t: "number"; text: string; float: boolean; v: number; pos: number }
  | { t: "string"; quoted: string; v: string; pos: number }
  | { t: "ident"; name: string; pos: number }
  | { t: "pipe"; pipe: Pipe; pos: number }
  | { t: "chain"; node: Arg; fields: string[]; pos: number };

interface Cmd {
  args: Arg[];
  pos: number;
}

interface Pipe {
  decl: string[];
  assign: boolean;
  cmds: Cmd[];
  pos: number;
}

type Node =
  | { t: "text"; text: string; pos: number }
  | { t: "action"; pipe: Pipe; pos: number }
  | { t: "if" | "with" | "range"; pipe: Pipe; list: Node[]; elseList: Node[] | null; pos: number; middle: number; end: number }
  | { t: "template"; name: string; pipe: Pipe | null; pos: number; namePos: number }
  | { t: "break" | "continue"; pos: number }
  | { t: "end" | "else"; pos: number };

type Block = Extract<Node, { list: Node[] }>;

export interface Template {
  name: string;
  file: string;
  text: string;
  root: Node[];
}

function itemString(i: Item): string {
  if (i.type === "eof") return "EOF";
  if (i.type === "error") return i.val;
  if (KEYWORDS.has(i.type)) return `<${i.val}>`;
  if (i.val.length > 10) return `${goQuote(i.val.slice(0, 10))}...`;
  return goQuote(i.val);
}

function unquote(raw: string): string {
  if (raw.startsWith("`")) return raw.slice(1, -1);
  return raw.slice(1, -1).replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|[0-7]{3}|.)/g, (_, e: string) => {
    const simple: Record<string, string> = { n: "\n", t: "\t", r: "\r", a: "\x07", b: "\b", f: "\f", v: "\v", "\\": "\\", '"': '"', "'": "'" };
    if (simple[e] !== undefined) return simple[e];
    if (/^[xuU]/.test(e)) return String.fromCodePoint(parseInt(e.slice(1), 16));
    if (/^[0-7]{3}$/.test(e)) return String.fromCharCode(parseInt(e, 8));
    return e;
  });
}

function argString(a: Arg): string {
  switch (a.t) {
    case "field":
      return `.${a.idents.join(".")}`;
    case "var":
      return a.idents.join(".");
    case "dot":
      return ".";
    case "nil":
      return "nil";
    case "bool":
      return String(a.v);
    case "number":
      return a.text;
    case "string":
      return a.quoted;
    case "ident":
      return a.name;
    case "pipe":
      return `(${pipeString(a.pipe)})`;
    case "chain":
      return `${argString(a.node)}.${a.fields.join(".")}`;
  }
}

function cmdString(c: Cmd): string {
  return c.args.map(argString).join(" ");
}

function pipeString(p: Pipe): string {
  const decl = p.decl.length ? `${p.decl.join(", ")} ${p.assign ? "=" : ":="} ` : "";
  return decl + p.cmds.map(cmdString).join(" | ");
}

export function lineAt(text: string, pos: number): number {
  let n = 1;
  for (let i = 0; i < pos && i < text.length; i++) if (text[i] === "\n") n++;
  return n;
}

class TreeParser {
  private items: Item[];
  private at = 0;
  private vars: string[] = ["$"];
  private rangeDepth = 0;
  private lastPos = 0;

  private readonly file: string;
  private readonly text: string;
  private readonly hasFunc: (name: string) => boolean;
  private readonly sink: (t: Template) => void;

  constructor(file: string, text: string, hasFunc: (name: string) => boolean, sink: (t: Template) => void) {
    this.file = file;
    this.text = text;
    this.hasFunc = hasFunc;
    this.sink = sink;
    this.items = lex(text);
  }

  private fail(msg: string): never {
    throw new ParseError(this.file, lineAt(this.text, this.lastPos), msg);
  }

  private next(): Item {
    const it = this.items[this.at] ?? ({ type: "eof", val: "", pos: this.text.length } as Item);
    this.at++;
    this.lastPos = it.pos;
    return it;
  }

  private backup(n = 1): void {
    this.at -= n;
  }

  private peek(): Item {
    const it = this.next();
    this.backup();
    return it;
  }

  private nextNonSpace(): Item {
    let it = this.next();
    while (it.type === "space") it = this.next();
    return it;
  }

  private peekNonSpace(): Item {
    const it = this.nextNonSpace();
    this.backup();
    return it;
  }

  private unexpected(it: Item, context: string): never {
    if (it.type === "error") this.fail(it.val);
    this.fail(`unexpected ${itemString(it)} in ${context}`);
  }

  private expect(type: ItemType, context: string): Item {
    const it = this.nextNonSpace();
    if (it.type !== type) this.unexpected(it, context);
    return it;
  }

  parse(): Node[] {
    const root: Node[] = [];
    while (this.peek().type !== "eof") {
      if (this.peek().type === "left") {
        const mark = this.at;
        this.next();
        if (this.nextNonSpace().type === "define") {
          this.definition();
          continue;
        }
        this.at = mark;
      }
      const n = this.textOrAction();
      if (n.t === "end" || n.t === "else") this.fail(`unexpected {{${n.t}}}`);
      root.push(n);
    }
    return root;
  }

  private definition(): void {
    const tok = this.nextNonSpace();
    if (tok.type !== "string" && tok.type !== "raw") this.unexpected(tok, "define clause");
    const name = unquote(tok.val);
    this.expect("right", "define clause");
    const [list, end] = this.itemList();
    if (end.t !== "end") this.fail(`unexpected {{${end.t}}} in define clause`);
    this.sink({ name, file: this.file, text: this.text, root: list });
  }

  private itemList(): [Node[], Node] {
    const list: Node[] = [];
    while (this.peekNonSpace().type !== "eof") {
      const n = this.textOrAction();
      if (n.t === "end" || n.t === "else") return [list, n];
      list.push(n);
    }
    this.fail("unexpected EOF");
  }

  private textOrAction(): Node {
    const it = this.nextNonSpace();
    if (it.type === "text") return { t: "text", text: it.val, pos: it.pos };
    if (it.type === "left") return this.action();
    return this.unexpected(it, "input");
  }

  private action(): Node {
    const tok = this.nextNonSpace();
    switch (tok.type) {
      case "if":
      case "with":
      case "range":
        return this.control(tok.type, tok.pos);
      case "end":
        this.expect("right", "end");
        return { t: "end", pos: tok.pos };
      case "else": {
        const p = this.peekNonSpace();
        if (p.type !== "if" && p.type !== "with") this.expect("right", "else");
        return { t: "else", pos: tok.pos };
      }
      case "break":
      case "continue":
        this.expect("right", tok.type);
        if (this.rangeDepth === 0) this.fail(`{{${tok.type}}} outside {{range}}`);
        return { t: tok.type, pos: tok.pos };
      case "template": {
        const name = this.nextNonSpace();
        if (name.type !== "string" && name.type !== "raw") this.unexpected(name, "template clause");
        let pipe: Pipe | null = null;
        if (this.nextNonSpace().type !== "right") {
          this.backup();
          pipe = this.pipeline("template clause", "right");
        }
        return { t: "template", name: unquote(name.val), pipe, pos: tok.pos, namePos: name.pos };
      }
      case "block":
        this.fail("block is not supported here");
        break;
      case "define":
        this.unexpected(tok, "command");
        break;
      default:
        break;
    }
    this.backup();
    const at = this.peek().pos;
    return { t: "action", pipe: this.pipeline("command", "right"), pos: at };
  }

  private control(context: "if" | "with" | "range", pos: number): Block {
    const mark = this.vars.length;
    const pipe = this.pipeline(context, "right");
    if (context === "range") this.rangeDepth++;
    const [list, next] = this.itemList();
    if (context === "range") this.rangeDepth--;
    let elseList: Node[] | null = null;
    let end = next.pos;
    if (next.t === "else") {
      const p = this.peek();
      if ((context === "if" && p.type === "if") || (context === "with" && p.type === "with")) {
        this.next();
        const inner = this.control(context, p.pos);
        end = inner.end;
        elseList = [inner];
      } else {
        const [els, last] = this.itemList();
        if (last.t !== "end") this.fail(`expected end; found {{${last.t}}}`);
        end = last.pos;
        elseList = els;
      }
    }
    this.vars.length = mark;
    return { t: context, pipe, list, elseList, pos, middle: next.t === "else" ? next.pos : -1, end };
  }

  private pipeline(context: string, end: ItemType): Pipe {
    const pipe: Pipe = { decl: [], assign: false, cmds: [], pos: this.peekNonSpace().pos };
    for (;;) {
      const v = this.peekNonSpace();
      if (v.type !== "var") break;
      const mark = this.at;
      this.nextNonSpace();
      const after = this.peek();
      const next = this.peekNonSpace();
      if (next.type === "assign" || next.type === "declare") {
        pipe.assign = next.type === "assign";
        this.nextNonSpace();
        pipe.decl.push(v.val);
        this.vars.push(v.val);
        break;
      }
      if (next.type === "char" && next.val === ",") {
        this.nextNonSpace();
        pipe.decl.push(v.val);
        this.vars.push(v.val);
        if (context === "range" && pipe.decl.length < 2) {
          const t = this.peekNonSpace().type;
          if (t === "var" || t === "right" || t === "rparen") continue;
          this.fail("range can only initialize variables");
        }
        this.fail(`too many declarations in ${context}`);
      }
      void after;
      this.at = mark;
      break;
    }
    for (;;) {
      const tok = this.nextNonSpace();
      if (tok.type === end) {
        if (pipe.cmds.length === 0) this.fail(`missing value for ${context}`);
        pipe.cmds.slice(1).forEach((c, i) => {
          const first = c.args[0]?.t;
          if (first === "bool" || first === "dot" || first === "nil" || first === "number" || first === "string") {
            this.fail(`non executable command in pipeline stage ${i + 2}`);
          }
        });
        return pipe;
      }
      if (["bool", "char", "dot", "field", "ident", "number", "nil", "raw", "string", "var", "lparen"].includes(tok.type)) {
        this.backup();
        pipe.cmds.push(this.command());
      } else this.unexpected(tok, context);
    }
  }

  private command(): Cmd {
    const cmd: Cmd = { args: [], pos: this.peekNonSpace().pos };
    for (;;) {
      this.peekNonSpace();
      const op = this.operand();
      if (op) cmd.args.push(op);
      const tok = this.next();
      if (tok.type === "space") continue;
      if (tok.type === "right" || tok.type === "rparen") this.backup();
      else if (tok.type !== "pipe") this.unexpected(tok, "operand");
      break;
    }
    if (cmd.args.length === 0) this.fail("empty command");
    return cmd;
  }

  private operand(): Arg | null {
    const node = this.term();
    if (!node) return null;
    if (this.peek().type === "field") {
      const pos = this.peek().pos;
      const fields: string[] = [];
      while (this.peek().type === "field") fields.push(this.next().val.slice(1));
      if (node.t === "field") return { t: "field", idents: [...node.idents, ...fields], pos };
      if (node.t === "var") return { t: "var", idents: [...node.idents, ...fields], pos };
      if (node.t === "bool" || node.t === "string" || node.t === "number" || node.t === "nil" || node.t === "dot") {
        this.fail(`unexpected . after term ${goQuote(argString(node))}`);
      }
      return { t: "chain", node, fields, pos };
    }
    return node;
  }

  private term(): Arg | null {
    const tok = this.nextNonSpace();
    switch (tok.type) {
      case "ident":
        if (!this.hasFunc(tok.val)) this.fail(`function ${goQuote(tok.val)} not defined`);
        return { t: "ident", name: tok.val, pos: tok.pos };
      case "dot":
        return { t: "dot", pos: tok.pos };
      case "nil":
        return { t: "nil", pos: tok.pos };
      case "var":
        if (!this.vars.includes(tok.val)) this.fail(`undefined variable ${goQuote(tok.val)}`);
        return { t: "var", idents: [tok.val], pos: tok.pos };
      case "field":
        return { t: "field", idents: [tok.val.slice(1)], pos: tok.pos };
      case "bool":
        return { t: "bool", v: tok.val === "true", pos: tok.pos };
      case "number": {
        const clean = tok.val.replace(/_/g, "");
        const float = /[.eEpP]/.test(clean) && !/^[+-]?0[xX][0-9a-fA-F]+$/.test(clean);
        const v = float ? parseFloat(clean) : Number(clean.replace(/^([+-]?)0[oO]/, "$10o"));
        if (Number.isNaN(v)) this.fail(`illegal number syntax: ${goQuote(tok.val)}`);
        return { t: "number", text: tok.val, float, v, pos: tok.pos };
      }
      case "lparen":
        return { t: "pipe", pipe: this.pipeline("parenthesized pipeline", "rparen"), pos: tok.pos };
      case "string":
      case "raw":
        return { t: "string", quoted: tok.val, v: unquote(tok.val), pos: tok.pos };
      default:
        this.backup();
        return null;
    }
  }
}

export function goQuote(s: string): string {
  let out = '"';
  for (const c of s) {
    const code = c.codePointAt(0) ?? 0;
    if (c === '"') out += '\\"';
    else if (c === "\\") out += "\\\\";
    else if (c === "\n") out += "\\n";
    else if (c === "\t") out += "\\t";
    else if (c === "\r") out += "\\r";
    else if (c === "\x07") out += "\\a";
    else if (c === "\b") out += "\\b";
    else if (c === "\f") out += "\\f";
    else if (c === "\v") out += "\\v";
    else if (code < 0x20 || code === 0x7f) out += `\\x${code.toString(16).padStart(2, "0")}`;
    else out += c;
  }
  return `${out}"`;
}

type Kind = "none" | "any" | "string" | "int" | "float" | "bool" | "map" | "list";

interface Fn {
  params: Kind[];
  variadic?: Kind;
  call: (args: Val[], ctx: Exec) => Val;
}

const TYPE_NAME: Record<Kind, string> = {
  none: "",
  any: "interface {}",
  string: "string",
  int: "int",
  float: "float64",
  bool: "bool",
  map: "map[string]interface {}",
  list: "[]interface {}",
};

export function typeOf(v: Val): string {
  if (v === undefined) return "<nil>";
  if (v === null) return "interface {}";
  if (typeof v === "string") return "string";
  if (typeof v === "boolean") return "bool";
  if (typeof v === "number") return "float64";
  if (v instanceof Int) return v.kind;
  if (Array.isArray(v)) return "[]interface {}";
  return "map[string]interface {}";
}

function truth(v: Val): boolean {
  if (v === undefined || v === null) return false;
  if (typeof v === "boolean") return v;
  if (typeof v === "string") return v.length > 0;
  if (typeof v === "number") return v !== 0;
  if (v instanceof Int) return v.n !== 0;
  if (Array.isArray(v)) return v.length > 0;
  return v.size > 0;
}

function strval(v: Val): string {
  if (v === undefined || v === null) return "<nil>";
  return goPrint(v);
}

function toInt64(v: Val): number {
  if (v === undefined || v === null) return 0;
  if (v instanceof Int) return v.n;
  if (typeof v === "number") return Math.trunc(v);
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "string") {
    const s = v.trim();
    const n = /^[+-]?(0[xX][0-9a-fA-F]+|0[0-7]*|[1-9][0-9]*)$/.test(s) ? parseInt(s, /^[+-]?0[xX]/.test(s) ? 16 : /^[+-]?0[0-7]/.test(s) ? 8 : 10) : NaN;
    if (Number.isNaN(n)) {
      const f = Number(s);
      return Number.isNaN(f) ? 0 : Math.trunc(f);
    }
    return n;
  }
  return 0;
}

function toFloat(v: Val): number {
  if (v === undefined || v === null) return 0;
  if (v instanceof Int) return v.n;
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "string") {
    const f = Number(v.trim());
    return Number.isNaN(f) ? 0 : f;
  }
  return 0;
}

function empty(v: Val): boolean {
  return !truth(v);
}

function kindOf(v: Val): string {
  if (v === undefined || v === null) return "invalid";
  if (typeof v === "string") return "string";
  if (typeof v === "boolean") return "bool";
  if (typeof v === "number") return "float64";
  if (v instanceof Int) return v.kind;
  return Array.isArray(v) ? "slice" : "map";
}

function basic(v: Val): "bool" | "int" | "float" | "string" | "nil" | "other" {
  if (v === undefined || v === null) return "nil";
  if (typeof v === "boolean") return "bool";
  if (typeof v === "string") return "string";
  if (typeof v === "number") return "float";
  if (v instanceof Int) return "int";
  return "other";
}

function eqOne(a: Val, b: Val): boolean {
  const ka = basic(a);
  const kb = basic(b);
  if (ka !== kb) {
    if (ka !== "nil" && kb !== "nil") throw new Error(`incompatible types for comparison: ${typeOf(a)} and ${typeOf(b)}`);
    return false;
  }
  if (ka === "nil") return true;
  if (ka === "other") {
    if (Array.isArray(a) || isMap(a as V)) throw new Error(`non-comparable type ${goPrint(a as V)}: ${typeOf(a)}`);
    return false;
  }
  if (ka === "int") return (a as Int).n === (b as Int).n;
  return a === b;
}

function lessThan(a: Val, b: Val): boolean {
  const ka = basic(a);
  const kb = basic(b);
  if (ka === "nil" || kb === "nil" || ka === "other" || kb === "other" || ka === "bool" || kb === "bool") throw new Error("invalid type for comparison");
  if (ka !== kb) throw new Error(`incompatible types for comparison: ${typeOf(a)} and ${typeOf(b)}`);
  if (ka === "int") return (a as Int).n < (b as Int).n;
  return (a as number | string) < (b as number | string);
}

function sprintf(format: string, args: Val[]): string {
  let out = "";
  let n = 0;
  const show = (verb: string, v: Val): string => `%!${verb}(${typeOf(v) === "<nil>" ? "<nil>" : `${typeOf(v)}=${strval(v)}`})`;
  for (let i = 0; i < format.length; i++) {
    const c = format[i];
    if (c !== "%") {
      out += c;
      continue;
    }
    let j = i + 1;
    let flags = "";
    while ("+-# 0".includes(format[j] ?? "x")) flags += format[j++];
    let width = "";
    while (/[0-9]/.test(format[j] ?? "")) width += format[j++];
    let prec = "";
    if (format[j] === ".") {
      j++;
      while (/[0-9]/.test(format[j] ?? "")) prec += format[j++];
      prec = prec || "0";
    }
    const verb = format[j] ?? "";
    i = j;
    if (verb === "%") {
      out += "%";
      continue;
    }
    if (n >= args.length) {
      out += `%!${verb}(MISSING)`;
      continue;
    }
    const v = args[n++];
    let s: string;
    switch (verb) {
      case "s":
        s = typeof v === "string" ? v : v === undefined || v === null || isMap(v) || Array.isArray(v) || typeof v === "boolean" ? (v === undefined || v === null ? "%!s(<nil>)" : goPrint(v)) : show("s", v);
        if (typeof v === "boolean") s = show("s", v);
        break;
      case "v":
        s = strval(v);
        break;
      case "d":
        s = v instanceof Int ? String(v.n) : show("d", v);
        break;
      case "q":
        s = typeof v === "string" ? goQuote(v) : show("q", v);
        break;
      case "t":
        s = typeof v === "boolean" ? String(v) : show("t", v);
        break;
      case "f":
      case "F":
        s = typeof v === "number" ? v.toFixed(prec ? Number(prec) : 6) : show(verb, v);
        break;
      case "x":
        s = v instanceof Int ? v.n.toString(16) : typeof v === "string" ? [...new TextEncoder().encode(v)].map((b) => b.toString(16).padStart(2, "0")).join("") : show("x", v);
        break;
      default:
        s = show(verb, v);
    }
    if (prec && verb === "s" && typeof v === "string") s = s.slice(0, Number(prec));
    if (width && s.length < Number(width)) s = flags.includes("-") ? s.padEnd(Number(width)) : s.padStart(Number(width), flags.includes("0") && verb !== "s" ? "0" : " ");
    out += s;
  }
  if (n < args.length) out += `%!(EXTRA ${args.slice(n).map((v) => `${typeOf(v)}=${strval(v)}`).join(", ")})`;
  return out;
}

function sprint(args: Val[], ln: boolean): string {
  let out = "";
  args.forEach((v, i) => {
    if (i > 0 && (ln || (typeof v !== "string" && typeof args[i - 1] !== "string"))) out += " ";
    out += strval(v);
  });
  return ln ? `${out}\n` : out;
}

function title(s: string): string {
  return s.replace(/(^|[^\p{L}\p{N}_'])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());
}

function indentText(n: number, s: string): string {
  const pad = " ".repeat(Math.max(0, n));
  return pad + s.replace(/\n/g, `\n${pad}`);
}

const K = [0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2];

function sha256(text: string): string {
  const bytes = [...new TextEncoder().encode(text)];
  const bits = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (let i = 7; i >= 0; i--) bytes.push(Math.floor(bits / 2 ** (i * 8)) & 0xff);
  const h = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const r = (x: number, n: number): number => (x >>> n) | (x << (32 - n));
  for (let o = 0; o < bytes.length; o += 64) {
    const w = new Array<number>(64);
    for (let i = 0; i < 16; i++) w[i] = ((bytes[o + i * 4] ?? 0) << 24) | ((bytes[o + i * 4 + 1] ?? 0) << 16) | ((bytes[o + i * 4 + 2] ?? 0) << 8) | (bytes[o + i * 4 + 3] ?? 0);
    for (let i = 16; i < 64; i++) {
      const a = w[i - 15] as number;
      const b = w[i - 2] as number;
      w[i] = ((w[i - 16] as number) + (r(a, 7) ^ r(a, 18) ^ (a >>> 3)) + (w[i - 7] as number) + (r(b, 17) ^ r(b, 19) ^ (b >>> 10))) | 0;
    }
    let [a, b, c, d, e, f, g, hh] = h as [number, number, number, number, number, number, number, number];
    for (let i = 0; i < 64; i++) {
      const t1 = (hh + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & f) ^ (~e & g)) + (K[i] as number) + (w[i] as number)) | 0;
      const t2 = ((r(a, 2) ^ r(a, 13) ^ r(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) | 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) | 0;
    }
    [a, b, c, d, e, f, g, hh].forEach((x, i) => {
      h[i] = ((h[i] as number) + x) | 0;
    });
  }
  return h.map((x) => (x >>> 0).toString(16).padStart(8, "0")).join("");
}

const HELM_WARN = (msg: string): FuncError => new FuncError(goErr(`HELM[${msg}]HELM`));
const plain = (msg: string): FuncError => new FuncError(goErr(msg));

function fromYamlText(s: string): V {
  try {
    const v = toValue(parseFirst(s), new Map(), "", null);
    return isMap(v) ? v : new Map();
  } catch (e) {
    const m: VMap = new Map();
    m.set("Error", e instanceof YamlError ? `error converting YAML to JSON: ${e.text}` : e instanceof ConvertError ? e.message : String(e));
    return m;
  }
}

export const NAMED_VALUES = new WeakSet<object>();

const FUNCS: Record<string, Fn> = {
  and: { params: ["any"], variadic: "any", call: () => null },
  or: { params: ["any"], variadic: "any", call: () => null },
  not: { params: ["any"], call: ([a]) => !truth(a) },
  len: {
    params: ["any"],
    call: ([a]) => {
      if (a === undefined) throw plain("len of untyped nil");
      if (a === null) throw plain("len of nil pointer");
      if (typeof a === "string") return new Int(new TextEncoder().encode(a).length, "int");
      if (Array.isArray(a)) return new Int(a.length, "int");
      if (isMap(a)) return new Int(a.size, "int");
      throw plain(`len of type ${typeOf(a)}`);
    },
  },
  index: {
    params: ["any"],
    variadic: "any",
    call: ([item, ...idx]) => {
      let cur: Val = item;
      if (cur === undefined || cur === null) throw plain("index of untyped nil");
      for (const i of idx) {
        if (Array.isArray(cur)) {
          if (!(i instanceof Int)) throw plain(`cannot index slice/array with type ${typeOf(i)}`);
          if (i.n < 0 || i.n >= cur.length) throw plain(`index out of range: ${i.n}`);
          cur = cur[i.n];
        } else if (isMap(cur as V)) {
          if (typeof i !== "string") throw plain(`value has type ${typeOf(i)}; should be string`);
          const m = cur as VMap;
          cur = m.has(i) ? m.get(i) : null;
        } else if (cur === null || cur === undefined) throw plain("index of nil pointer");
        else throw plain(`can't index item of type ${typeOf(cur)}`);
      }
      return cur;
    },
  },
  print: { params: [], variadic: "any", call: (a) => sprint(a, false) },
  println: { params: [], variadic: "any", call: (a) => sprint(a, true) },
  printf: { params: ["string"], variadic: "any", call: ([f, ...a]) => sprintf(f as string, a) },
  eq: {
    params: ["any"],
    variadic: "any",
    call: ([a, ...rest]) => {
      if (rest.length === 0) throw plain("missing argument for comparison");
      try {
        return rest.some((b) => eqOne(a, b));
      } catch (e) {
        throw plain((e as Error).message);
      }
    },
  },
  ne: {
    params: ["any", "any"],
    call: ([a, b]) => {
      try {
        return !eqOne(a, b);
      } catch (e) {
        throw plain((e as Error).message);
      }
    },
  },
  lt: { params: ["any", "any"], call: ([a, b]) => cmp(() => lessThan(a, b)) },
  le: { params: ["any", "any"], call: ([a, b]) => cmp(() => lessThan(a, b) || eqOne(a, b)) },
  gt: { params: ["any", "any"], call: ([a, b]) => cmp(() => !lessThan(a, b) && !eqOne(a, b)) },
  ge: { params: ["any", "any"], call: ([a, b]) => cmp(() => !lessThan(a, b)) },
  default: {
    params: ["any"],
    variadic: "any",
    call: ([d, ...given]) => (given.length === 0 || empty(given[0]) ? d : given[0]),
  },
  empty: { params: ["any"], call: ([a]) => empty(a) },
  coalesce: { params: [], variadic: "any", call: (a) => a.find((x) => !empty(x)) ?? null },
  ternary: { params: ["any", "any", "bool"], call: ([a, b, c]) => (c ? a : b) },
  required: {
    params: ["string", "any"],
    call: ([warn, v]) => {
      if (v === undefined || v === null || v === "") throw HELM_WARN(warn as string);
      return v;
    },
  },
  fail: {
    params: ["string"],
    call: ([msg]) => {
      throw HELM_WARN(msg as string);
    },
  },
  quote: { params: [], variadic: "any", call: (a) => a.filter((x) => x !== undefined && x !== null).map((x) => goQuote(strval(x))).join(" ") },
  squote: { params: [], variadic: "any", call: (a) => a.filter((x) => x !== undefined && x !== null).map((x) => `'${strval(x)}'`).join(" ") },
  upper: { params: ["string"], call: ([s]) => (s as string).toUpperCase() },
  lower: { params: ["string"], call: ([s]) => (s as string).toLowerCase() },
  title: { params: ["string"], call: ([s]) => title(s as string) },
  trim: { params: ["string"], call: ([s]) => (s as string).trim() },
  trimSuffix: { params: ["string", "string"], call: ([a, b]) => ((b as string).endsWith(a as string) && a ? (b as string).slice(0, -(a as string).length) : (b as string)) },
  trimPrefix: { params: ["string", "string"], call: ([a, b]) => ((b as string).startsWith(a as string) ? (b as string).slice((a as string).length) : (b as string)) },
  trunc: {
    params: ["int", "string"],
    call: ([c, s]) => {
      const n = (c as Int).n;
      const str = s as string;
      if (n < 0 && str.length + n > 0) return str.slice(str.length + n);
      if (n >= 0 && str.length > n) return str.slice(0, n);
      return str;
    },
  },
  replace: { params: ["string", "string", "string"], call: ([o, n, s]) => (s as string).split(o as string).join(n as string) },
  contains: { params: ["string", "string"], call: ([sub, s]) => (s as string).includes(sub as string) },
  hasPrefix: { params: ["string", "string"], call: ([p, s]) => (s as string).startsWith(p as string) },
  hasSuffix: { params: ["string", "string"], call: ([p, s]) => (s as string).endsWith(p as string) },
  indent: { params: ["int", "string"], call: ([n, s]) => indentText((n as Int).n, s as string) },
  nindent: { params: ["int", "string"], call: ([n, s]) => `\n${indentText((n as Int).n, s as string)}` },
  repeat: { params: ["int", "string"], call: ([n, s]) => (s as string).repeat(Math.max(0, (n as Int).n)) },
  list: { params: [], variadic: "any", call: (a) => a.map((x) => (x === undefined ? null : x)) },
  dict: {
    params: [],
    variadic: "any",
    call: (a) => {
      const m: VMap = new Map();
      for (let i = 0; i < a.length; i += 2) m.set(strval(a[i]), i + 1 < a.length ? (a[i + 1] ?? null) : "");
      return m;
    },
  },
  hasKey: { params: ["map", "string"], call: ([m, k]) => (isMap(m as V) ? (m as VMap).has(k as string) : false) },
  get: { params: ["map", "string"], call: ([m, k]) => (isMap(m as V) && (m as VMap).has(k as string) ? (m as VMap).get(k as string) : "") },
  set: {
    params: ["map", "string", "any"],
    call: ([m, k, v]) => {
      if (isMap(m as V)) (m as VMap).set(k as string, v ?? null);
      return m;
    },
  },
  keys: { params: [], variadic: "map", call: (ms) => ms.flatMap((m) => (isMap(m as V) ? [...(m as VMap).keys()] : [])).sort(byteCompare) },
  int: { params: ["any"], call: ([a]) => new Int(toInt64(a), "int") },
  int64: { params: ["any"], call: ([a]) => new Int(toInt64(a)) },
  float64: { params: ["any"], call: ([a]) => toFloat(a) },
  toStrings: { params: ["any"], call: ([a]) => (Array.isArray(a) ? a.map((x) => strval(x)) : a === undefined || a === null ? [] : [strval(a)]) },
  add: { params: [], variadic: "any", call: (a) => new Int(a.reduce<number>((s, x) => s + toInt64(x), 0)) },
  sub: { params: ["any", "any"], call: ([a, b]) => new Int(toInt64(a) - toInt64(b)) },
  mul: { params: ["any"], variadic: "any", call: ([a, ...r]) => new Int(r.reduce<number>((s, x) => s * toInt64(x), toInt64(a))) },
  div: {
    params: ["any", "any"],
    call: ([a, b]) => {
      if (toInt64(b) === 0) throw plain("runtime error: integer divide by zero");
      return new Int(Math.trunc(toInt64(a) / toInt64(b)));
    },
  },
  mod: { params: ["any", "any"], call: ([a, b]) => new Int(toInt64(a) % toInt64(b)) },
  max: { params: ["any"], variadic: "any", call: (a) => new Int(Math.max(...a.map(toInt64))) },
  min: { params: ["any"], variadic: "any", call: (a) => new Int(Math.min(...a.map(toInt64))) },
  b64enc: { params: ["string"], call: ([s]) => btoa(String.fromCharCode(...new TextEncoder().encode(s as string))) },
  b64dec: {
    params: ["string"],
    call: ([s]) => {
      try {
        return new TextDecoder().decode(Uint8Array.from(atob(s as string), (c) => c.charCodeAt(0)));
      } catch {
        return "illegal base64 data";
      }
    },
  },
  sha256sum: { params: ["string"], call: ([s]) => sha256(s as string) },
  join: { params: ["string", "any"], call: ([sep, v]) => (Array.isArray(v) ? v.filter((x) => x !== null).map((x) => strval(x)).join(sep as string) : strval(v)) },
  splitList: { params: ["string", "string"], call: ([sep, s]) => (s as string).split(sep as string) },
  cat: { params: [], variadic: "any", call: (a) => a.filter((x) => x !== undefined && x !== null).map((x) => strval(x)).join(" ") },
  first: { params: ["any"], call: ([l]) => (Array.isArray(l) && l.length ? l[0] : null) },
  last: { params: ["any"], call: ([l]) => (Array.isArray(l) && l.length ? l[l.length - 1] : null) },
  has: { params: ["any", "any"], call: ([needle, l]) => (Array.isArray(l) ? l.some((x) => basic(x) === basic(needle) && goPrint(x) === goPrint(needle as V)) : false) },
  kindIs: { params: ["string", "any"], call: ([k, v]) => kindOf(v) === k },
  kindOf: { params: ["any"], call: ([v]) => kindOf(v) },
  typeOf: { params: ["any"], call: ([v]) => typeOf(v) },
  toYaml: {
    params: ["any"],
    call: ([v]) => {
      try {
        return toYaml(v ?? null);
      } catch {
        return "";
      }
    },
  },
  toJson: {
    params: ["any"],
    call: ([v]) => {
      try {
        return toJson(v ?? null);
      } catch {
        return "";
      }
    },
  },
  fromYaml: { params: ["string"], call: ([s]) => fromYamlText(s as string) },
  lookup: { params: ["string", "string", "string", "string"], call: () => new Map() },
  dig: {
    params: ["any"],
    variadic: "any",
    call: (args) => {
      if (args.length < 3) throw plain("dig needs at least three arguments");
      const dict = args[args.length - 1];
      if (dict && typeof dict === "object" && NAMED_VALUES.has(dict)) throw plain("interface conversion: interface {} is common.Values, not map[string]interface {}");
      const fallback = args[args.length - 2];
      let cur: Val = dict;
      for (const k of args.slice(0, -2)) {
        if (!isMap(cur as V) || typeof k !== "string" || !(cur as VMap).has(k)) return fallback;
        cur = (cur as VMap).get(k);
      }
      return cur;
    },
  },
  include: { params: ["string", "any"], call: ([name, data], ctx) => ctx.include(name as string, data) },
  tpl: { params: ["string", "any"], call: ([text, data], ctx) => ctx.tpl(text as string, data) },
};

FUNCS["toString"] = { params: ["any"], call: (args) => strval(args[0]) };

function cmp(f: () => boolean): boolean {
  try {
    return f();
  } catch (e) {
    throw plain((e as Error).message);
  }
}

export function hasFunction(name: string): boolean {
  return Object.hasOwn(FUNCS, name);
}

const MISSING = Symbol("missing");
type Final = Val | typeof MISSING;

interface Scope {
  name: string;
  value: Val;
  path: string | null;
}

const NOTHING = { reads: [], parts: [], pad: 0 } as const;

class Exec {
  private out = "";
  private vars: Scope[] = [];
  private node: { pos: number; str: string } = { pos: 0, str: "" };
  private here: string | null = null;
  private depth = 0;
  readonly frame: Frame = { spans: [], gates: [] };

  private readonly set: Map<string, Template>;
  private readonly tmpl: Template;
  private readonly included: Map<string, number>;
  private readonly rec: Recorder | null;

  constructor(set: Map<string, Template>, tmpl: Template, included: Map<string, number>, rec: Recorder | null) {
    this.set = set;
    this.tmpl = tmpl;
    this.included = included;
    this.rec = rec;
  }

  run(dot: Val): string {
    const path = this.rec?.pathOf(dot) ?? null;
    this.vars = [{ name: "$", value: dot, path }];
    this.walk(dot, this.tmpl.root, path);
    return this.out;
  }

  written(): string {
    return this.out;
  }

  private span(kind: Span["kind"], from: number, pos: number, c: Omit<Span, "kind" | "from" | "to" | "pos"> = NOTHING): void {
    if (this.rec) this.frame.spans.push({ kind, from, to: this.out.length, pos, reads: c.reads, parts: c.parts, pad: c.pad });
  }

  private location(pos: number): string {
    const text = this.tmpl.text;
    const before = text.slice(0, pos);
    const nl = before.lastIndexOf("\n");
    const line = 1 + (before.match(/\n/g)?.length ?? 0);
    const col = nl === -1 ? pos : pos - (nl + 1);
    return `${this.tmpl.file}:${line}:${col}`;
  }

  private at(pos: number, str: string): void {
    this.node = { pos, str };
  }

  private errorf(msg: string, wrapped: GoErr | null = null): never {
    const loc = this.location(this.node.pos);
    const full = `template: ${loc}: executing ${goQuote(this.tmpl.name)} at <${this.node.str}>: ${msg}`;
    const inner = goErr(full, wrapped, false);
    throw new ExecPanic(goErr(full, inner, true), this.tmpl.file, lineAt(this.tmpl.text, this.node.pos));
  }

  include(name: string, data: Val): Val {
    const t = this.set.get(name);
    if (!t) throw new FuncError(goErr(`template: no template ${goQuote(name)} associated with template "gotpl"`));
    const count = this.included.get(name) ?? 0;
    if (count > 1000) throw new FuncError(goErr(`rendering template has a nested reference name: ${name}: unable to execute template`));
    this.included.set(name, count + 1);
    this.rec?.include(name);
    try {
      return this.nested(t, data);
    } catch (e) {
      if (e instanceof ExecPanic) throw new FuncError(e.err);
      throw e;
    } finally {
      this.included.set(name, count);
    }
  }

  private nested(t: Template, data: Val): string {
    const inner = new Exec(this.set, t, this.included, this.rec);
    const text = inner.run(data);
    this.rec?.part({ kind: "include", name: t.name, file: t.file, source: t.text, text, spans: inner.frame.spans });
    return text;
  }

  tpl(text: string, data: Val): Val {
    let root: Node[];
    const local = new Map(this.set);
    try {
      root = new TreeParser("gotpl", text, hasFunction, (t) => local.set(t.name, t)).parse();
    } catch (e) {
      if (e instanceof ParseError) throw new FuncError(goErr(`cannot parse template ${goQuote(text)}: ${e.message}`));
      throw e;
    }
    try {
      return new Exec(local, { name: "gotpl", file: "gotpl", text, root }, this.included, this.rec).run(data);
    } catch (e) {
      if (e instanceof ExecPanic) throw new FuncError(goErr(`error during tpl function execution for ${goQuote(text)}: ${e.err.msg}`, e.err));
      throw e;
    }
  }

  private lookup(name: string): Scope {
    for (let i = this.vars.length - 1; i >= 0; i--) {
      const v = this.vars[i] as Scope;
      if (v.name === name) return v;
    }
    this.errorf(`undefined variable: ${name}`);
  }

  private setVar(name: string, value: Val, path: string | null): void {
    for (let i = this.vars.length - 1; i >= 0; i--) {
      const v = this.vars[i] as Scope;
      if (v.name === name) {
        v.value = value;
        v.path = path;
        return;
      }
    }
    this.errorf(`undefined variable: ${name}`);
  }

  private walk(dot: Val, list: Node[], here: string | null): void {
    this.here = here;
    for (const n of list) {
      const from = this.out.length;
      switch (n.t) {
        case "text":
          this.out += n.text;
          this.span("text", from, n.pos);
          break;
        case "action": {
          const seen = this.rec?.begin();
          const v = this.pipeline(dot, n.pipe);
          this.rec?.end();
          if (n.pipe.decl.length === 0) this.out += v === undefined || v === null ? "<no value>" : goPrint(v);
          this.span("action", from, n.pos, seen);
          break;
        }
        case "if":
        case "with": {
          const mark = this.vars.length;
          const seen = this.rec?.begin();
          const v = this.pipeline(dot, n.pipe);
          this.rec?.end();
          const on = truth(v);
          if (seen) this.frame.gates.push({ kind: n.t, pos: n.pos, middle: n.middle, end: n.end, runs: on ? 1 : 0, other: !on && n.elseList !== null, reads: seen.reads });
          if (on) this.walk(n.t === "with" ? v : dot, n.list, n.t === "with" ? this.pathFrom(n.pipe, v) : here);
          else if (n.elseList) this.walk(dot, n.elseList, here);
          this.here = here;
          this.vars.length = mark;
          break;
        }
        case "range":
          this.range(dot, n, here);
          this.here = here;
          break;
        case "template": {
          const t = this.set.get(n.name);
          if (!t) {
            this.at(n.namePos, `{{template ${goQuote(n.name)}${n.pipe ? ` ${pipeString(n.pipe)}` : ""}}}`);
            this.errorf(`template ${goQuote(n.name)} not defined`);
          }
          const seen = this.rec?.begin();
          const data = n.pipe ? this.pipeline(dot, n.pipe) : undefined;
          this.depth++;
          if (this.depth > 100000) this.errorf("exceeded maximum template depth (100000)");
          this.rec?.include(n.name);
          this.out += this.nested(t, data);
          this.depth--;
          this.rec?.end();
          this.span("action", from, n.pos, seen);
          break;
        }
        case "break":
          throw new Control("break");
        case "continue":
          throw new Control("continue");
        default:
          break;
      }
    }
  }

  private pathFrom(pipe: Pipe, v: Val): string | null {
    const only = pipe.cmds.length === 1 && pipe.cmds[0]?.args.length === 1 ? pipe.cmds[0].args[0] : null;
    const direct = only && (only.t === "field" || only.t === "var" || only.t === "dot" || only.t === "chain");
    return this.rec?.pathOf(v, direct ? this.rec.last : null) ?? null;
  }

  private range(dot: Val, n: Block, here: string | null): void {
    const mark = this.vars.length;
    const seen = this.rec?.begin();
    const v = this.pipeline(dot, n.pipe);
    this.rec?.end();
    const base = this.rec?.pathOf(v) ?? null;
    let runs = 0;
    const one = (index: Val, elem: Val): boolean => {
      const inner = this.vars.length;
      const path = base === null ? null : typeof index === "string" ? `${base}.${index}` : `${base}[${runs}]`;
      runs++;
      if (n.pipe.decl.length > 0) {
        if (n.pipe.decl.length > 1) {
          this.setTop(2, index, null);
          this.setTop(1, elem, path);
        } else this.setTop(1, elem, path);
      }
      try {
        this.walk(elem, n.list, this.rec?.pathOf(elem, path) ?? null);
      } catch (e) {
        if (e instanceof Control) {
          this.vars.length = inner;
          return e.kind === "continue";
        }
        throw e;
      }
      this.vars.length = inner;
      return true;
    };
    let ran = false;
    if (Array.isArray(v)) {
      for (let i = 0; i < v.length; i++) {
        ran = true;
        if (!one(new Int(i, "int"), v[i] ?? null)) break;
      }
    } else if (isMap(v as V)) {
      const m = v as VMap;
      for (const k of [...m.keys()].sort(byteCompare)) {
        ran = true;
        if (!one(k, m.get(k) ?? null)) break;
      }
    } else if (v instanceof Int) {
      for (let i = 0; i < v.n; i++) {
        ran = true;
        if (!one(new Int(i, "int"), new Int(i, "int"))) break;
      }
    } else if (v !== undefined && v !== null) {
      this.at(n.pipe.pos, pipeString(n.pipe));
      this.errorf(`range can't iterate over ${goPrint(v)}`);
    }
    if (seen) this.frame.gates.push({ kind: "range", pos: n.pos, middle: n.middle, end: n.end, runs, other: !ran && n.elseList !== null, reads: seen.reads });
    if (!ran && n.elseList) this.walk(dot, n.elseList, here);
    this.vars.length = mark;
  }

  private setTop(k: number, value: Val, path: string | null): void {
    const v = this.vars[this.vars.length - k];
    if (!v) return;
    v.value = value;
    v.path = path;
  }

  private pipeline(dot: Val, pipe: Pipe): Val {
    let value: Final = MISSING;
    for (const cmd of pipe.cmds) {
      value = this.command(dot, cmd, value);
      if (value === null) value = undefined;
    }
    const result = value === MISSING ? undefined : value;
    const path = pipe.decl.length ? this.pathFrom(pipe, result) : null;
    for (const name of pipe.decl) {
      if (pipe.assign) this.setVar(name, result, path);
      else this.vars.push({ name, value: result, path });
    }
    return result;
  }

  private notAFunction(args: Arg[], final: Final): void {
    if (args.length > 1 || final !== MISSING) this.errorf(`can't give argument to non-function ${argString(args[0] as Arg)}`);
  }

  private command(dot: Val, cmd: Cmd, final: Final): Val {
    const first = cmd.args[0] as Arg;
    switch (first.t) {
      case "field":
        return this.fieldNode(dot, first, cmd.args, final);
      case "chain":
        return this.chainNode(dot, first, cmd.args, final);
      case "ident":
        return this.callFunction(dot, first, cmd, cmd.args, final);
      case "pipe":
        this.at(first.pos, argString(first));
        this.notAFunction(cmd.args, final);
        return this.pipeline(dot, first.pipe);
      case "var":
        return this.variableNode(dot, first, cmd.args, final);
      default:
        break;
    }
    this.at(first.pos, argString(first));
    this.notAFunction(cmd.args, final);
    switch (first.t) {
      case "bool":
        return first.v;
      case "dot":
        this.rec?.read(this.rec.pathOf(dot, this.here), dot);
        return dot;
      case "nil":
        this.errorf("nil is not a command");
        break;
      case "number":
        return first.float ? first.v : new Int(first.v, "int");
      case "string":
        return first.v;
      default:
        break;
    }
    this.errorf(`can't evaluate command ${argString(first)}`);
  }

  private fieldNode(dot: Val, f: Extract<Arg, { t: "field" }>, args: Arg[] | null, final: Final): Val {
    this.at(f.pos, argString(f));
    return this.fieldChain(dot, f.idents, args, final, this.rec?.pathOf(dot, this.here) ?? null);
  }

  private chainNode(dot: Val, c: Extract<Arg, { t: "chain" }>, args: Arg[] | null, final: Final): Val {
    this.at(c.pos, argString(c));
    const base = this.evalArg(dot, "none", c.node);
    this.at(c.pos, argString(c));
    return this.fieldChain(base, c.fields, args, final, this.rec?.pathOf(base) ?? null);
  }

  private variableNode(dot: Val, v: Extract<Arg, { t: "var" }>, args: Arg[] | null, final: Final): Val {
    this.at(v.pos, argString(v));
    const { value, path } = this.lookup(v.idents[0] as string);
    if (v.idents.length === 1) {
      if (args) this.notAFunction(args, final);
      this.rec?.read(path, value);
      return value;
    }
    void dot;
    return this.fieldChain(value, v.idents.slice(1), args, final, path);
  }

  private fieldChain(receiver: Val, idents: string[], args: Arg[] | null, final: Final, base: string | null): Val {
    let r = receiver;
    let path = base;
    idents.forEach((name, i) => {
      const last = i === idents.length - 1;
      if (r === null) this.rec?.read(path, null);
      r = this.field(name, last ? args : null, last ? final : MISSING, r);
      if (path !== null) path = path ? `${path}.${name}` : name;
    });
    this.rec?.read(path, r);
    return r;
  }

  private field(name: string, args: Arg[] | null, final: Final, receiver: Val): Val {
    if (receiver === undefined) return undefined;
    if (receiver === null) this.errorf(`nil pointer evaluating interface {}.${name}`);
    if (isMap(receiver)) {
      if ((args && args.length > 1) || final !== MISSING) this.errorf(`${name} is not a method but has arguments`);
      return receiver.has(name) ? (receiver.get(name) as V) : null;
    }
    this.errorf(`can't evaluate field ${name} in type interface {}`);
  }

  private callFunction(dot: Val, ident: Extract<Arg, { t: "ident" }>, cmd: Cmd, args: Arg[], final: Final): Val {
    this.at(ident.pos, ident.name);
    const fn = FUNCS[ident.name] as Fn;
    const explicit = args.slice(1);
    const numIn = explicit.length + (final !== MISSING ? 1 : 0);
    const fixed = fn.params.length;
    if (fn.variadic !== undefined) {
      if (numIn < fixed) this.errorf(`wrong number of args for ${ident.name}: want at least ${fixed} got ${numIn}`);
    } else if (numIn !== fixed) this.errorf(`wrong number of args for ${ident.name}: want ${fixed} got ${numIn}`);
    const kindAt = (i: number): Kind => (i < fixed ? (fn.params[i] as Kind) : (fn.variadic ?? "any"));
    if (ident.name === "and" || ident.name === "or") {
      let v: Val = undefined;
      for (const a of explicit) {
        v = this.evalArg(dot, "any", a);
        if (truth(v) === (ident.name === "or")) return v;
      }
      if (final !== MISSING) v = final;
      return v;
    }
    const argv: Val[] = explicit.map((a, i) => this.evalArg(dot, kindAt(i), a));
    if (final !== MISSING) argv.push(this.validate(final, kindAt(explicit.length)));
    try {
      const value = fn.call(argv, this);
      if (this.rec) this.note(ident.name, argv, value);
      return value;
    } catch (e) {
      if (e instanceof FuncError) {
        this.at(cmd.pos, cmdString(cmd));
        this.errorf(`error calling ${ident.name}: ${e.err.msg}`, e.err);
      }
      throw e;
    }
  }

  private note(name: string, argv: Val[], value: Val): void {
    const rec = this.rec as Recorder;
    if (name === "indent" || name === "nindent") rec.pad((argv[0] as Int).n);
    else if (name === "toYaml") rec.part({ kind: "yaml", name: rec.pathOf(argv[0], rec.last) ?? "", file: "", source: "", text: value as string, spans: [] });
    else if (name === "index" || name === "get" || name === "hasKey" || name === "dig") {
      const from = name === "dig" ? argv[argv.length - 1] : argv[0];
      const keys = name === "dig" ? argv.slice(0, -2) : argv.slice(1);
      const base = rec.pathOf(from);
      if (base !== null) rec.read(keys.reduce<string>((p, k) => (k instanceof Int ? `${p}[${k.n}]` : `${p}.${String(k)}`), base), name === "hasKey" ? (value ? true : null) : value);
    }
  }

  private validate(value: Val, kind: Kind): Val {
    if (kind === "none") return value;
    if (value === undefined) {
      if (kind === "any" || kind === "map" || kind === "list") return kind === "any" ? null : undefined;
      this.errorf(`invalid value; expected ${TYPE_NAME[kind]}`);
    }
    if (kind === "any") return value;
    const ok =
      (kind === "string" && typeof value === "string") ||
      (kind === "int" && value instanceof Int) ||
      (kind === "float" && typeof value === "number") ||
      (kind === "bool" && typeof value === "boolean") ||
      (kind === "map" && isMap(value)) ||
      (kind === "list" && Array.isArray(value));
    if (!ok) this.errorf(`wrong type for value; expected ${TYPE_NAME[kind]}; got ${typeOf(value)}`);
    return value;
  }

  private evalArg(dot: Val, kind: Kind, n: Arg): Val {
    this.at(n.pos, argString(n));
    switch (n.t) {
      case "dot":
        this.rec?.read(this.rec.pathOf(dot, this.here), dot);
        return this.validate(dot, kind);
      case "nil":
        if (kind === "any" || kind === "map" || kind === "list") return null;
        this.errorf(`cannot assign nil to ${TYPE_NAME[kind]}`);
        break;
      case "field":
        return this.validate(this.fieldNode(dot, n, [n], MISSING), kind);
      case "var":
        return this.validate(this.variableNode(dot, n, null, MISSING), kind);
      case "pipe":
        return this.validate(this.pipeline(dot, n.pipe), kind);
      case "ident":
        return this.validate(this.callFunction(dot, n, { args: [n], pos: n.pos }, [n], MISSING), kind);
      case "chain":
        return this.validate(this.chainNode(dot, n, null, MISSING), kind);
      default:
        break;
    }
    switch (kind) {
      case "bool":
        if (n.t === "bool") return n.v;
        this.errorf(`expected bool; found ${argString(n)}`);
        break;
      case "string":
        if (n.t === "string") return n.v;
        this.errorf(`expected string; found ${argString(n)}`);
        break;
      case "int":
        if (n.t === "number" && !n.float) return new Int(n.v, "int");
        this.errorf(`expected integer; found ${argString(n)}`);
        break;
      case "float":
        if (n.t === "number") return n.v;
        this.errorf(`expected float; found ${argString(n)}`);
        break;
      case "none":
      case "any":
        if (n.t === "bool") return n.v;
        if (n.t === "number") return n.float ? n.v : new Int(n.v, "int");
        if (n.t === "string") return n.v;
        break;
      default:
        break;
    }
    this.errorf(`can't handle ${argString(n)} for arg of type ${TYPE_NAME[kind]}`);
  }
}

export interface TemplateFile {
  file: string;
  text: string;
}

export function parseTemplates(files: readonly TemplateFile[]): Map<string, Template> {
  const set = new Map<string, Template>();
  for (const f of files) {
    const root = new TreeParser(f.file, f.text, hasFunction, (t) => set.set(t.name, t)).parse();
    set.set(f.file, { name: f.file, file: f.file, text: f.text, root });
  }
  return set;
}

export function executeTraced(set: Map<string, Template>, name: string, data: V): { trace: Trace; panic: ExecPanic | null } {
  const t = set.get(name);
  if (!t) return { trace: { text: "", frame: { spans: [], gates: [] }, failed: null }, panic: null };
  const rec = new Recorder(data);
  const exec = new Exec(set, t, new Map(), rec);
  let panic: ExecPanic | null = null;
  try {
    exec.run(data);
  } catch (e) {
    if (!(e instanceof ExecPanic)) throw e;
    panic = e;
  }
  const open = panic ? rec.stack[0] : undefined;
  return { trace: { text: exec.written(), frame: exec.frame, failed: panic ? { reads: open?.reads ?? [], names: open?.names ?? [] } : null }, panic };
}

export function unwrapChain(err: GoErr): GoErr[] {
  const out: GoErr[] = [];
  let cur: GoErr | null = err;
  while (cur) {
    out.push(cur);
    cur = cur.wrapped;
  }
  return out;
}
