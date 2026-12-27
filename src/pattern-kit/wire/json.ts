export type TokenKind = "key" | "string" | "number" | "literal";

export interface Token {
  readonly text: string;
  readonly kind?: TokenKind;
}

export interface Line {
  readonly tokens: readonly Token[];
  readonly indent: number;
  readonly pointer: string | null;
}

interface Draft {
  tokens: Token[];
  indent: number;
  pointer: string | null;
}

const PIECE = /[^ ,/_]*[ ,/_]|[^ ,/_]+$/g;

export function step(base: string, key: string | number): string {
  return `${base}/${String(key).replaceAll("~", "~0").replaceAll("/", "~1")}`;
}

function scalar(value: unknown): Token {
  const text = JSON.stringify(value) ?? "null";
  if (typeof value === "string") return { text, kind: "string" };
  if (typeof value === "number") return { text, kind: "number" };
  return { text, kind: "literal" };
}

function isScalar(value: unknown): boolean {
  return value === null || typeof value !== "object";
}

function push(lines: Draft[], token: Token): void {
  lines.at(-1)?.tokens.push(token);
}

function write(lines: Draft[], value: unknown, indent: number, base: string): void {
  if (isScalar(value)) {
    push(lines, scalar(value));
    return;
  }
  if (Array.isArray(value)) {
    push(lines, { text: "[" });
    value.forEach((item: unknown, i) => {
      if (i > 0) push(lines, { text: ", " });
      const at = step(base, i);
      if (!isScalar(item) && lines.at(-1)?.pointer === null) lines.at(-1)!.pointer = at;
      write(lines, item, indent, at);
    });
    push(lines, { text: "]" });
    return;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  push(lines, { text: "{" });
  if (entries.length > 0) {
    entries.forEach(([key, v], i) => {
      const at = step(base, key);
      lines.push({ tokens: [{ text: JSON.stringify(key), kind: "key" }, { text: ": " }], indent: indent + 1, pointer: at });
      write(lines, v, indent + 1, at);
      if (i < entries.length - 1) push(lines, { text: "," });
    });
    lines.push({ tokens: [], indent, pointer: null });
  }
  push(lines, { text: "}" });
}

export function jsonLines(value: unknown): Line[] {
  const lines: Draft[] = [{ tokens: [], indent: 0, pointer: null }];
  write(lines, value, 0, "");
  return lines;
}

function width(tokens: readonly Token[]): number {
  return tokens.reduce((sum, t) => sum + t.text.length, 0);
}

export function wrap(lines: readonly Line[], chars: number): Line[] {
  return lines.flatMap((line) => {
    const room = Math.max(chars - line.indent * 2, 12);
    if (width(line.tokens) <= room) return [line];
    const rows: Token[][] = [[]];
    let used = 0;
    for (const token of line.tokens) {
      const pieces = token.text.length > 1 && token.kind !== "key" ? (token.text.match(PIECE) ?? [token.text]) : [token.text];
      for (const piece of pieces) {
        const limit = rows.length === 1 ? room : room - 2;
        if (used + piece.trimEnd().length > limit && used > 0) {
          rows.push([]);
          used = 0;
        }
        const row = rows.at(-1)!;
        const last = row.at(-1);
        if (last && last.kind === token.kind) row[row.length - 1] = { ...last, text: last.text + piece };
        else row.push({ text: piece, kind: token.kind });
        used += piece.length;
      }
    }
    return rows.map((tokens, i) => ({ tokens, indent: line.indent + (i === 0 ? 0 : 1), pointer: i === 0 ? line.pointer : null }));
  });
}

export function parse(body: string | undefined): unknown {
  if (!body) return undefined;
  try {
    return JSON.parse(body);
  } catch {
    return undefined;
  }
}

export function textLines(body: string): Line[] {
  return body.split("\n").map((text) => ({ tokens: [{ text }], indent: 0, pointer: null }));
}
