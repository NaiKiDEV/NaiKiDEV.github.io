export interface Token {
  readonly text: string;
  readonly kind?: "kw" | "ty" | "at" | "num" | "fn" | "cm";
}

const KEYWORDS = new Set([
  "alias", "break", "case", "const", "const_assert", "continue", "continuing", "default", "diagnostic", "discard", "else", "enable",
  "false", "fn", "for", "if", "let", "loop", "override", "requires", "return", "struct", "switch", "true", "var", "while",
]);

const TYPES = /^(?:bool|f16|f32|i32|u32|vec[234][fhiu]?|mat[234]x[234][fh]?|array|atomic|ptr|sampler|sampler_comparison|texture_[a-z0-9_]+|uniform|storage|workgroup|private|function|read|write|read_write|rgba8unorm|rgba16float|rgba32float|r32float|r32uint)$/;

const PATTERN = /(\/\/[^\n]*)|(@[A-Za-z_][A-Za-z0-9_]*)|(\b(?:0[xX][0-9a-fA-F]+|\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?[fhiu]?\b)|([A-Za-z_][A-Za-z0-9_]*)(\s*\()?|(\n)|([^\n@A-Za-z_0-9/]+|[0-9/@])/g;

export function tokenize(code: string): Token[][] {
  const lines: Token[][] = [[]];
  for (const m of code.matchAll(PATTERN)) {
    const line = lines[lines.length - 1]!;
    if (m[1]) line.push({ text: m[1], kind: "cm" });
    else if (m[2]) line.push({ text: m[2], kind: "at" });
    else if (m[3]) line.push({ text: m[3], kind: "num" });
    else if (m[4]) {
      const word = m[4];
      if (KEYWORDS.has(word)) line.push({ text: word, kind: "kw" });
      else if (TYPES.test(word)) line.push({ text: word, kind: "ty" });
      else if (m[5]) line.push({ text: word, kind: "fn" });
      else line.push({ text: word });
      if (m[5]) line.push({ text: m[5] });
    } else if (m[6]) lines.push([]);
    else if (m[7]) line.push({ text: m[7] });
  }
  return lines;
}
