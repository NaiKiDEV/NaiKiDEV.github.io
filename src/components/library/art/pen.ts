export type Point = readonly [number, number];

const n = (v: number): string => String(Math.round(v * 10) / 10);

export const box = (x: number, y: number, w: number, h: number, c = "p-paper", r = 1): string =>
  `<rect class="${c}" x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"${r ? ` rx="${r}"` : ""}/>`;

export const line = (d: string, c = "p-line"): string => `<path class="${c}" d="${d}"/>`;

export const disc = (x: number, y: number, r: number, c = "p-paper"): string => `<circle class="${c}" cx="${n(x)}" cy="${n(y)}" r="${n(r)}"/>`;

export const oval = (x: number, y: number, rx: number, ry: number, c = "p-paper"): string =>
  `<ellipse class="${c}" cx="${n(x)}" cy="${n(y)}" rx="${n(rx)}" ry="${n(ry)}"/>`;

export const dots = (points: readonly Point[], c = "p-dots p-ink-line"): string => line(points.map(([x, y]) => `M${n(x)} ${n(y)}h.01`).join(""), c);

export const poly = (points: readonly Point[], c = "p-line"): string => line(`M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join("L")}`, c);

export const tiles = (points: readonly Point[], w: number, h: number, c: string): string =>
  line(points.map(([x, y]) => `M${n(x)} ${n(y)}h${n(w)}v${n(h)}h${n(-w)}z`).join(""), c);

export const rules = (x: number, y: number, widths: readonly number[], gap: number, c = "p-line"): string =>
  line(widths.map((w, i) => `M${n(x)} ${n(y + i * gap)}h${n(w)}`).join(""), c);

export const drum = (x: number, y: number, w: number, h: number, c = "p-paper"): string => {
  const rx = w / 2;
  const ry = Math.min(3, w / 9);
  return (
    line(`M${n(x)} ${n(y)}v${n(h)}a${n(rx)} ${n(ry)} 0 0 0 ${n(w)} 0v${n(-h)}`, c) + oval(x + rx, y, rx, ry, c)
  );
};

export const grid = (cols: number, rows: number, at: (col: number, row: number) => Point): Point[] =>
  Array.from({ length: cols * rows }, (_, i) => at(i % cols, Math.floor(i / cols)));

export const span = (count: number): number[] => Array.from({ length: count }, (_, i) => i);

export const seeded = (seed: number): (() => number) => {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
};

export const torus = (cx: number, cy: number, big: number, small: number, tilt: number, around: number, across: number): Point[] => {
  const points: Point[] = [];
  for (let i = 0; i < around; i++) {
    for (let j = 0; j < across; j++) {
      const u = (i / around) * 2 * Math.PI;
      const v = ((j + (i % 2) / 2) / across) * 2 * Math.PI;
      const ring = big + small * Math.cos(v);
      const y = ring * Math.sin(u);
      const z = small * Math.sin(v);
      const facing = Math.cos(v) * Math.sin(u) * Math.sin(tilt) + Math.sin(v) * Math.cos(tilt);
      if (facing > -0.1) points.push([cx + ring * Math.cos(u), cy + y * Math.cos(tilt) - z * Math.sin(tilt)]);
    }
  }
  return points;
};
