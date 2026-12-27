export interface Pt {
  readonly x: number;
  readonly y: number;
}

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

const MAP_PAD = 16;
const RANK_H = 10;
const QUERY_H = 12;

export function project(p: Pt, width: number, height: number): Pt {
  return { x: MAP_PAD + p.x * (width - MAP_PAD * 2), y: MAP_PAD + (1 - p.y) * (height - MAP_PAD * 2) };
}

export function overlaps(a: Box, b: Box, pad = 0): boolean {
  return a.x - pad < b.x + b.w && b.x - pad < a.x + a.w && a.y - pad < b.y + b.h && b.y - pad < a.y + a.h;
}

function inside(b: Box, width: number, height: number): boolean {
  return b.x >= 1 && b.y >= 1 && b.x + b.w <= width - 1 && b.y + b.h <= height - 1;
}

export function dot(p: Pt, r: number): Box {
  return { x: p.x - r, y: p.y - r, w: r * 2, h: r * 2 };
}

export function cross(q: Pt): Box {
  return { x: q.x - 8, y: q.y - 8, w: 16, h: 16 };
}

function best(candidates: readonly Box[], score: (b: Box) => number): Box {
  let pick = candidates[0];
  let low = Infinity;
  for (const c of candidates) {
    const s = score(c);
    if (s < low) {
      low = s;
      pick = c;
    }
  }
  return pick;
}

export interface MapLabels {
  readonly ranks: readonly Box[];
  readonly query: Box;
}

export interface LabelSizes {
  readonly query?: number;
  readonly rank?: number;
  readonly gap?: number;
}

function crosses(b: Box, q: Pt, p: Pt): boolean {
  for (let t = 0.1; t < 1; t += 0.1) {
    const x = q.x + (p.x - q.x) * t;
    const y = q.y + (p.y - q.y) * t;
    if (x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h) return true;
  }
  return false;
}

export function placeLabels(q: Pt, top: readonly Pt[], rankWidths: readonly number[], queryWidth: number, others: readonly Pt[], width: number, height: number, sizes: LabelSizes = {}): MapLabels {
  const ranks: Box[] = [];
  const rankH = sizes.rank ?? RANK_H;
  const gap = sizes.gap ?? 5;
  top.forEach((p, i) => {
    const w = rankWidths[i];
    const options: Box[] = [];
    for (const d of [0, 9]) {
      options.push(
        { x: p.x + gap + d, y: p.y - 3 - rankH - d, w, h: rankH },
        { x: p.x - gap - w - d, y: p.y - 3 - rankH - d, w, h: rankH },
        { x: p.x + gap + d, y: p.y + 3 + d, w, h: rankH },
        { x: p.x - gap - w - d, y: p.y + 3 + d, w, h: rankH },
      );
    }
    ranks.push(
      best(options, (b) => {
        let s = inside(b, width, height) ? 0 : 1000;
        if (overlaps(b, cross(q), 1)) s += 100;
        for (const r of ranks) if (overlaps(b, r, 1)) s += 50;
        top.forEach((o, j) => {
          if (j !== i && overlaps(b, dot(o, 3), 1)) s += 20;
          if (crosses(b, q, o)) s += 3;
        });
        return s;
      }),
    );
  });

  const w = queryWidth;
  const h = sizes.query ?? QUERY_H;
  const options: Box[] = [];
  for (const d of [0, 10, 22, 36]) {
    options.push(
      { x: q.x + 11 + d, y: q.y + 3 + d / 2, w, h },
      { x: q.x + 11 + d, y: q.y - 3 - h - d / 2, w, h },
      { x: q.x - 11 - w - d, y: q.y + 3 + d / 2, w, h },
      { x: q.x - 11 - w - d, y: q.y - 3 - h - d / 2, w, h },
      { x: q.x - w / 2, y: q.y + 10 + d, w, h },
      { x: q.x - w / 2, y: q.y - 10 - h - d, w, h },
      { x: q.x + 11 + d, y: q.y - h / 2, w, h },
      { x: q.x - 11 - w - d, y: q.y - h / 2, w, h },
    );
  }
  const query = best(options, (b) => {
    let s = inside(b, width, height) ? 0 : 1000;
    for (const r of ranks) if (overlaps(b, r, 2)) s += 100;
    for (const p of top) if (overlaps(b, dot(p, 4), 1)) s += 60;
    for (const p of others) if (overlaps(b, dot(p, 2), 1)) s += 4;
    for (const p of top) if (crosses(b, q, p)) s += 3;
    return s;
  });
  return { ranks, query };
}
