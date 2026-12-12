export type Run =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  | { kind: "term"; text: string; ids: string }
  | { kind: "link"; text: string; href: string };

const PATTERN = /\[\[([^\]|]+)\|([^\]]+)\]\]|\[([^[\]]+)\]\(([^)\s]+)\)|`([^`]+)`/g;

export function runs(paragraph: string): Run[] {
  const out: Run[] = [];
  let last = 0;
  for (const m of paragraph.matchAll(PATTERN)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ kind: "text", text: paragraph.slice(last, at) });
    if (m[1] && m[2]) out.push({ kind: "term", ids: m[1].trim(), text: m[2] });
    else if (m[3] && m[4]) out.push({ kind: "link", text: m[3], href: m[4] });
    else if (m[5]) out.push({ kind: "code", text: m[5] });
    last = at + m[0].length;
  }
  if (last < paragraph.length) out.push({ kind: "text", text: paragraph.slice(last) });
  return out;
}
