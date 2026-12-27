import type { Result, Source } from "./model.ts";
import type { ANode } from "./values.ts";

export type Tone = "chart" | "file" | "file2" | "set" | "object" | "helper" | "text";

export function toneOf(label: string, sources: readonly Source[]): Tone {
  if (label.startsWith("--")) return "set";
  if (label === "values.yaml" && sources[0]?.label === label) return "chart";
  const others = sources.filter((s, i) => (s.kind === "file" || s.kind === "previous") && sources.findIndex((o) => o.label === s.label) === i);
  return others.findIndex((s) => s.label === label) % 2 === 1 ? "file2" : "file";
}

export function index(values: Map<string, ANode>): Map<string, ANode> {
  const out = new Map<string, ANode>();
  const walk = (n: ANode, path: string): void => {
    out.set(path, n);
    if (n.kind === "map") for (const [k, child] of n.entries) walk(child, `${path}.${k}`);
    else if (n.kind === "list") n.items.forEach((child, i) => walk(child, `${path}[${i}]`));
  };
  for (const [k, n] of values) walk(n, k);
  return out;
}

export function toner(result: Result): (path: string) => Tone {
  const nodes = index(result.values);
  const tones = (n: ANode, out: Set<Tone>): Set<Tone> => {
    if (n.kind === "map" && n.entries.size) for (const c of n.entries.values()) tones(c, out);
    else out.add(toneOf(n.src.label, result.sources));
    return out;
  };
  const cache = new Map<string, Tone>();
  return (path) => {
    const known = cache.get(path);
    if (known) return known;
    let tone: Tone = "object";
    if (path === "Values" || path.startsWith("Values.")) {
      const node = nodes.get(path.slice(7));
      const all = node ? [...tones(node, new Set())] : [];
      tone = all.length === 1 ? (all[0] as Tone) : "chart";
    }
    cache.set(path, tone);
    return tone;
  };
}
