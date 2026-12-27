import type { Token } from "../kit/types.ts";

const BLOCK_WORDS = new Set(["resource", "data", "output", "moved", "import", "removed", "provider", "variable", "locals", "terraform", "lifecycle", "parameter", "statement", "principals", "backend", "required_providers"]);

export function paintHcl(text: string): Token[][] {
  return text.split("\n").map((line) => {
    const tokens: Token[] = [];
    const hash = line.search(/(^|\s)(#|\/\/)/);
    const code = hash >= 0 ? line.slice(0, hash) : line;
    const comment = hash >= 0 ? line.slice(hash) : "";
    const re = /("(?:[^"\\]|\\.)*"?)|\b((?:data|var|local)\.[A-Za-z0-9_.\-[\]]+|aws_[a-z0-9_]+\.[A-Za-z0-9_.\-[\]]+)|\b(true|false|null|\d+(?:\.\d+)?)\b|^(\s*)([a-z_]+)(?=\s*(?:"|\{))/g;
    let last = 0;
    for (const m of code.matchAll(re)) {
      const at = m.index ?? 0;
      if (at > last) tokens.push({ text: code.slice(last, at) });
      if (m[1]) tokens.push({ text: m[1], kind: "str" });
      else if (m[2]) tokens.push({ text: m[2], kind: "var" });
      else if (m[3]) tokens.push({ text: m[3], kind: "flag" });
      else if (m[5] !== undefined) {
        if (m[4]) tokens.push({ text: m[4] });
        tokens.push({ text: m[5], kind: BLOCK_WORDS.has(m[5]) ? "key" : undefined });
      }
      last = at + m[0].length;
    }
    if (last < code.length) tokens.push({ text: code.slice(last) });
    if (comment) tokens.push({ text: comment, kind: "comment" });
    return tokens;
  });
}
