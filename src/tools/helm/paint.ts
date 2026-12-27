import type { Token } from "../kit/types.ts";

function paintYamlLine(line: string): Token[] {
  const tokens: Token[] = [];
  let rest = line;
  const key = /^(\s*(?:- )*)([^\s#'"][^:#]*?|"[^"]*"|'[^']*')(:)(?=\s|$)/.exec(rest);
  if (key) {
    if (key[1]) tokens.push({ text: key[1] });
    tokens.push({ text: key[2] ?? "", kind: "key" });
    tokens.push({ text: ":" });
    rest = rest.slice(key[0].length);
  }
  const re = /("(?:[^"\\]|\\.)*"?|'(?:[^']|'')*'?)|((?:^|\s)#.*$)/g;
  let last = 0;
  for (const m of rest.matchAll(re)) {
    const at = m.index ?? 0;
    if (at > last) tokens.push({ text: rest.slice(last, at) });
    tokens.push({ text: m[0], kind: m[1] ? "str" : "comment" });
    last = at + m[0].length;
  }
  if (last < rest.length) tokens.push({ text: rest.slice(last) });
  return tokens;
}

const KEYWORD = /^(if|else|end|range|with|define|template|include|block|break|continue)$/;

function paintTemplateLine(line: string): Token[] {
  const tokens: Token[] = [];
  let last = 0;
  for (const m of line.matchAll(/\{\{.*?(\}\}|$)/g)) {
    const at = m.index ?? 0;
    if (at > last) tokens.push(...paintYamlLine(line.slice(last, at)));
    const action = m[0];
    if (/^\{\{-?\s*\/\*/.test(action)) tokens.push({ text: action, kind: "comment" });
    else {
      for (const part of action.match(/"(?:[^"\\]|\\.)*"?|`[^`]*`?|[A-Za-z_][\w]*|[^"`A-Za-z_]+/g) ?? []) {
        if (part.startsWith('"') || part.startsWith("`")) tokens.push({ text: part, kind: "str" });
        else if (KEYWORD.test(part)) tokens.push({ text: part, kind: "key" });
        else tokens.push({ text: part, kind: "var" });
      }
    }
    last = at + action.length;
  }
  if (last < line.length) tokens.push(...paintYamlLine(line.slice(last)));
  return tokens;
}

const painted = new Map<string, { text: string; lines: Token[][] }>();

export function paint(file: string, text: string): Token[][] {
  const known = painted.get(file);
  if (known?.text === text) return known.lines;
  const lines = text.split("\n").map(file.endsWith(".tpl") || file === "deployment.yaml" ? paintTemplateLine : paintYamlLine);
  painted.set(file, { text, lines });
  return lines;
}
