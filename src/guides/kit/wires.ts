export interface Point {
  readonly x: number;
  readonly y: number;
}

const round = (n: number) => Math.round(n * 10) / 10;

function clean(points: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - p.x) < 0.05 && Math.abs(last.y - p.y) < 0.05) continue;
    const before = out[out.length - 2];
    if (before && last && ((before.x === last.x && last.x === p.x) || (before.y === last.y && last.y === p.y))) out.pop();
    out.push(p);
  }
  return out;
}

export function trail(points: readonly Point[], radius = 5): string {
  const at = clean(points);
  if (at.length < 2) return "";
  const parts = [`M${round(at[0].x)} ${round(at[0].y)}`];
  for (let i = 1; i < at.length - 1; i += 1) {
    const [a, b, c] = [at[i - 1], at[i], at[i + 1]];
    const before = Math.hypot(b.x - a.x, b.y - a.y);
    const after = Math.hypot(c.x - b.x, c.y - b.y);
    const r = Math.min(radius, before / 2, after / 2);
    parts.push(`L${round(b.x + ((a.x - b.x) / before) * r)} ${round(b.y + ((a.y - b.y) / before) * r)}`);
    parts.push(`Q${round(b.x)} ${round(b.y)} ${round(b.x + ((c.x - b.x) / after) * r)} ${round(b.y + ((c.y - b.y) / after) * r)}`);
  }
  const end = at[at.length - 1];
  parts.push(`L${round(end.x)} ${round(end.y)}`);
  return parts.join("");
}

export function elbow(from: Point, to: Point, lane: number, radius = 5): string {
  return trail([from, { x: lane, y: from.y }, { x: lane, y: to.y }, to], radius);
}

export function fan(ends: readonly { readonly from: number; readonly to: number }[]): number[] {
  const out = ends.map(() => 0.5);
  const spread = (picked: number[]) => picked.forEach((at, rank) => (out[at] = (rank + 1) / (picked.length + 1)));
  const order = ends.map((_, i) => i).sort((a, b) => ends[a].from - ends[b].from);
  spread(order.filter((i) => ends[i].to < ends[i].from));
  spread(order.filter((i) => ends[i].to >= ends[i].from).reverse());
  return out;
}
