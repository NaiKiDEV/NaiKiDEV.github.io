import { SPACE } from "../hashing/hash.ts";
import { KEYS, type View } from "./cluster.ts";
import { SLOTS, jumps, ringShare, scores, type Placement, type Step } from "./placement.ts";

export interface Row {
  readonly label: string;
  readonly value: string;
  readonly meter?: number;
  readonly tone?: "now";
}

export const ROWS = 8;

export function count(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

export function position(hash: number): string {
  return (hash / SPACE).toFixed(4);
}

function stepText(step: Step, copy: number, copies: number): string {
  if (step.kind === "full") return `${step.node}, full`;
  if (step.kind === "again") return `${step.node} again`;
  return copies > 1 ? `${step.node}, copy ${copy}` : step.node;
}

function walkRows(p: Placement, key: number, fold = 3): Row[] {
  const rows: Row[] = [];
  let copy = 0;
  let seen: Row[] = [];
  const flush = (): void => {
    if (seen.length < fold) rows.push(...seen);
    else rows.push({ label: `${seen.length} points`, value: "seen before" });
    seen = [];
  };
  for (const s of p.steps[key]!) {
    if (s.kind === "copy") copy++;
    const row: Row = {
      label: `Point ${position(p.ring[s.point]!.at)}`,
      value: stepText(s, copy, p.holders[key]!.length),
      ...(s.kind === "copy" ? { tone: "now" as const } : {}),
    };
    if (s.kind === "again") seen.push(row);
    else {
      flush();
      rows.push(row);
    }
  }
  if (rows.length <= 6) return rows;
  if (fold > 2) return walkRows(p, key, 2);
  return [...rows.slice(0, 2), { label: `${rows.length - 5} more points`, value: "passed" }, ...rows.slice(-3)];
}

function ringRows(p: Placement, key: number): Row[] {
  const rows: Row[] = [{ label: "Position", value: position(KEYS[key]!.hash) }];
  const path = walkRows(p, key);
  if (path.length > 1) return [...rows, ...path];
  const step = p.steps[key]![0]!;
  const before = p.ring[(step.point + p.ring.length - 1) % p.ring.length]!;
  return [
    ...rows,
    { label: "Previous point", value: `${before.node} at ${position(before.at)}` },
    { label: "Next point", value: `${step.node} at ${position(p.ring[step.point]!.at)}`, tone: "now" },
    { label: `${step.node}'s share of ring`, value: `${(ringShare(p.ring, step.node) * 100).toFixed(1)}%` },
  ];
}

function nowRows(p: Placement, index: number): Row[] {
  const key = KEYS[index]!;
  const n = p.nodes.length;
  const node = p.holders[index]![0]!;
  switch (p.settings.method) {
    case "modulo":
      return [
        { label: "Hash", value: count(key.hash) },
        { label: "Divided by", value: `${n} nodes` },
        { label: "Remainder", value: String(key.hash % n) },
        { label: `Node number ${key.hash % n}`, value: node, tone: "now" },
      ];
    case "ring":
      return ringRows(p, index);
    case "rendezvous": {
      const copies = p.holders[index]!;
      return scores(key.name, p.nodes, p.settings.large)
        .slice()
        .sort((a, b) => (a.node < b.node ? -1 : 1))
        .map((s) => ({
          label: s.node,
          value: s.score.toFixed(3),
          meter: s.score,
          ...(copies.includes(s.node) ? { tone: "now" as const } : {}),
        }));
    }
    case "jump": {
      const visited = jumps(key.wide, n);
      const next = visited[visited.length - 1]!;
      const inside = visited.slice(0, -1);
      return [
        { label: "Nodes", value: `numbered 0 to ${n - 1}` },
        { label: "Visited", value: inside.join(", ") },
        { label: "Next jump", value: `${count(next)}, past the last` },
        { label: `Node number ${inside[inside.length - 1]}`, value: node, tone: "now" },
      ];
    }
    case "slots":
      return [
        { label: "Hash", value: count(key.hash) },
        { label: "Divided by", value: `${SLOTS} slots` },
        { label: "Remainder", value: `slot ${key.hash % SLOTS}` },
        { label: "Table", value: node, tone: "now" },
      ];
  }
}

export function explain(view: View, index: number): Row[] {
  const rows = nowRows(view.after, index);
  if (view.change) rows.push({ label: "Before the change", value: view.before.holders[index]!.join(", ") });
  while (rows.length < ROWS) rows.push({ label: "", value: "" });
  return rows;
}
