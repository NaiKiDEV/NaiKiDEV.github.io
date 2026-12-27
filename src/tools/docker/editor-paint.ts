import type { Token } from "../kit/types.ts";

export function paintDockerfile(text: string): Token[][] {
  const out: Token[][] = [];
  let continued = false;
  for (const line of text.split("\n")) {
    const tokens: Token[] = [];
    if (/^\s*#/.test(line)) {
      tokens.push({ text: line, kind: "comment" });
      out.push(tokens);
      continue;
    }
    let rest = line;
    if (!continued) {
      const m = /^(\s*)([A-Za-z]+)/.exec(rest);
      if (m) {
        if (m[1]) tokens.push({ text: m[1] });
        tokens.push({ text: m[2] ?? "", kind: "key" });
        rest = rest.slice(m[0].length);
      }
    }
    const re = /(--[a-zA-Z-]+(?:=\S*)?)|(\$\{[^}]*\}|\$[A-Za-z_][A-Za-z0-9_]*)|("(?:[^"\\]|\\.)*"?)|(\s[Aa][Ss]\s)/g;
    let last = 0;
    for (const m of rest.matchAll(re)) {
      const at = m.index ?? 0;
      if (at > last) tokens.push({ text: rest.slice(last, at) });
      if (m[1]) tokens.push({ text: m[1], kind: "flag" });
      else if (m[2]) tokens.push({ text: m[2], kind: "var" });
      else if (m[3]) tokens.push({ text: m[3], kind: "str" });
      else if (m[4]) {
        tokens.push({ text: m[4].slice(0, 1) });
        tokens.push({ text: m[4].slice(1, -1), kind: "key" });
        tokens.push({ text: m[4].slice(-1) });
      }
      last = at + m[0].length;
    }
    if (last < rest.length) tokens.push({ text: rest.slice(last) });
    continued = /\\\s*$/.test(line);
    out.push(tokens);
  }
  return out;
}

export function paintIgnore(text: string): Token[][] {
  return text.split("\n").map((line) => {
    if (line.startsWith("#")) return [{ text: line, kind: "comment" as const }];
    if (line.trimStart().startsWith("!")) {
      const at = line.indexOf("!");
      return [{ text: line.slice(0, at) }, { text: "!", kind: "flag" as const }, { text: line.slice(at + 1) }];
    }
    return [{ text: line }];
  });
}
