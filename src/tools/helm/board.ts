import type { Result, Source } from "./model.ts";
import { toneOf, type Tone } from "./tones.ts";
import type { ANode } from "./values.ts";
import { keyYaml, scalarYaml } from "./yaml.ts";

export type Fate = "wins" | "beaten" | "removes" | "removed" | "joins";

export interface Cell {
  readonly text: string;
  readonly fate: Fate;
  readonly file: string | null;
  readonly line: number;
  readonly detail: string;
}

export interface BoardRow {
  readonly path: string;
  readonly label: string;
  readonly depth: number;
  readonly kind: "map" | "list" | "leaf";
  readonly group: string;
  readonly cells: readonly (Cell | null)[];
  readonly merged: string | null;
  readonly winner: number;
  readonly removed: boolean;
}

export interface Column {
  readonly id: string;
  readonly label: string;
  readonly tone: Tone;
}

export interface Group {
  readonly path: string;
  readonly from: number;
  readonly to: number;
  readonly spans: readonly ({ readonly from: number; readonly to: number; readonly fate: Fate } | null)[];
  readonly merged: { readonly from: number; readonly to: number } | null;
  readonly winner: number;
}

export interface Board {
  readonly columns: readonly Column[];
  readonly rows: readonly BoardRow[];
  readonly groups: readonly Group[];
}

function isNull(n: ANode | undefined): boolean {
  return n !== undefined && n.kind === "scalar" && n.value === null;
}

function branch(n: ANode | undefined): boolean {
  return n !== undefined && n.kind === "map" && n.entries.size > 0;
}

function entry(n: ANode | undefined, key: string): ANode | undefined {
  return n?.kind === "map" ? n.entries.get(key) : undefined;
}

function under(nodes: readonly (ANode | undefined)[], key: string): (ANode | undefined)[] {
  return nodes.map((n) => entry(n, key));
}

function keysOf(nodes: readonly (ANode | undefined)[]): string[] {
  const keys = new Set<string>();
  for (const n of nodes) if (n?.kind === "map") for (const k of n.entries.keys()) keys.add(k);
  return [...keys];
}

function textOf(n: ANode): string {
  if (n.kind === "scalar") return scalarYaml(n.value);
  if (n.kind === "map") return n.entries.size ? `${n.entries.size} ${n.entries.size === 1 ? "key" : "keys"}` : "{}";
  return n.items.length ? `${n.items.length} ${n.items.length === 1 ? "item" : "items"}` : "[]";
}

function fromFlags(n: ANode): boolean {
  return n.src.label.startsWith("--");
}

function touched(n: ANode): boolean {
  return fromFlags(n) || n.items.some(touched) || [...n.entries.values()].some(touched);
}

function rootOf(s: Source): ANode {
  if (s.kind !== "set") return s.root;
  const keep = (n: ANode): ANode => {
    if (n.kind === "map") return { ...n, entries: new Map([...n.entries].filter(([, c]) => touched(c)).map(([k, c]) => [k, keep(c)])) };
    return n;
  };
  return keep(s.root);
}

export function boardOf(result: Result): Board {
  const { sources } = result;
  const columns: Column[] = sources.map((s, i) => ({
    id: `${s.label}${sources.slice(0, i).filter((o) => o.label === s.label).length || ""}`,
    label: s.label,
    tone: s.kind === "set" ? "set" : toneOf(s.label, sources),
  }));
  const columnOf = (n: ANode): number => {
    if (fromFlags(n)) return sources.findIndex((s) => s.kind === "set");
    for (let i = sources.length - 1; i >= 0; i--) if (sources[i]?.label === n.src.label && sources[i]?.kind !== "set") return i;
    return -1;
  };
  const rows: BoardRow[] = [];
  const groups: Group[] = [];

  const visit = (path: string, label: string, depth: number, nodes: readonly (ANode | undefined)[], final: ANode | undefined, group: string, cut: number, lead: { nodes: readonly (ANode | undefined)[]; final: ANode | undefined } | null): void => {
    const winner = final && !branch(final) ? columnOf(final) : -1;
    const own = (i: number): ANode | undefined => nodes[i] ?? lead?.nodes[i];
    const nullAt = nodes.reduce((last, n, i) => (isNull(n) ? i : last), cut);
    const cells = nodes.map((_, i): Cell | null => {
      const n = own(i);
      if (!n || branch(n)) return null;
      const partial = sources[i]?.kind === "set" && !fromFlags(n);
      if (partial && n.kind !== "list") return null;
      const from = nodes[i] ? final : lead?.final;
      let fate: Fate;
      if (from && !branch(from) && columnOf(from) === i && from.kind === n.kind) fate = "wins";
      else if (partial) return null;
      else if (isNull(n) && !from) fate = "removes";
      else if (final && branch(final)) fate = n.kind === "map" ? "joins" : "beaten";
      else if (!final && nullAt > i) fate = "removed";
      else fate = "beaten";
      return { text: textOf(n), fate, file: n.src.file, line: n.line, detail: n.src.detail };
    });
    const isMap = nodes.some(branch);
    const lists = nodes.some((n) => n?.kind === "list" && n.items.length > 0);
    const shown = final ?? lead?.final;
    const row = rows.length;
    rows.push({
      path,
      label,
      depth,
      kind: isMap ? "map" : lists ? "list" : "leaf",
      group,
      cells,
      merged: shown && !branch(shown) ? textOf(shown) : null,
      winner: final ? winner : lead?.final ? columnOf(lead.final) : -1,
      removed: !shown && cells.some((c) => c?.fate === "removed" || c?.fate === "removes"),
    });
    if (isMap) children(path, depth + 1, nodes, final, group, final ? -1 : nullAt);
    if (!lists) return;
    const inside = group || path;
    const counts = [...nodes, final].map((n) => (n?.kind === "list" ? n.items.length : 0));
    const ends: number[] = [];
    for (let i = 0; i < Math.max(...counts); i++) {
      item(`${path}[${i}]`, depth + 1, nodes.map((n) => (n?.kind === "list" ? n.items[i] : undefined)), final?.kind === "list" ? final.items[i] : undefined, inside, final ? -1 : nullAt);
      ends.push(rows.length - 1);
    }
    if (group) return;
    const range = (n: ANode | undefined): { from: number; to: number } | null => (n?.kind === "list" && n.items.length ? { from: row + 1, to: ends[n.items.length - 1] as number } : null);
    groups.push({
      path,
      from: row + 1,
      to: rows.length - 1,
      spans: nodes.map((n, i) => {
        const at = range(n);
        const fate = cells[i]?.fate;
        return at && fate ? { ...at, fate } : null;
      }),
      merged: range(final),
      winner,
    });
  };

  const children = (path: string, depth: number, nodes: readonly (ANode | undefined)[], final: ANode | undefined, group: string, cut: number): void => {
    for (const k of keysOf([...nodes, final])) {
      const p = path ? `${path}.${k}` : k;
      visit(p, keyYaml(k), depth, under(nodes, k), entry(final, k), group, cut, null);
    }
  };

  const item = (path: string, depth: number, nodes: readonly (ANode | undefined)[], final: ANode | undefined, group: string, cut: number): void => {
    if (![...nodes, final].some(branch)) {
      visit(path, "-", depth, nodes, final, group, cut, null);
      return;
    }
    keysOf([...nodes, final]).forEach((k, i) => {
      const lead = i === 0 ? { nodes: nodes.map((n) => (n && !branch(n) ? n : undefined)), final: final && !branch(final) ? final : undefined } : null;
      visit(`${path}.${k}`, `${i === 0 ? "- " : "  "}${keyYaml(k)}`, depth, under(nodes, k), entry(final, k), group, cut, lead);
    });
  };

  if (columns.length) children("", 0, sources.map(rootOf), { kind: "map", value: null, items: [], entries: result.values, src: { label: "", file: null, detail: "" }, line: 0, over: null }, "", -1);
  return { columns, rows, groups };
}
