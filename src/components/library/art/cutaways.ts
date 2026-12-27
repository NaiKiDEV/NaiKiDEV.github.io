import { box, disc, dots, grid, line, oval, poly, rules, seeded, span, tiles, torus, type Point } from "./pen.ts";

const TAU = Math.PI * 2;

const blob = (seed: number, count: number, cx: number, cy: number, sx: number, sy = sx): Point[] => {
  const next = seeded(seed);
  return Array.from({ length: count }, (): Point => {
    const a = next() * TAU;
    const d = Math.sqrt(-1.4 * Math.log(1 - next() * 0.95));
    return [cx + Math.cos(a) * d * sx, cy + Math.sin(a) * d * sy];
  });
};

const inside = (points: readonly Point[], x0: number, y0: number, x1: number, y1: number): Point[] => points.filter(([x, y]) => x > x0 && x < x1 && y > y0 && y < y1);

const target = (x: number, y: number, r = 5): string => disc(x, y, r, "p-f") + line(`M${x - r - 3} ${y}h4M${x + r - 1} ${y}h4M${x} ${y - r - 3}v4M${x} ${y + r - 1}v4`, "p-f");

const page = (x: number, y: number, w: number, h: number, lit = false): string => box(x, y, w, h, lit ? "p-bar" : "p-paper", 0) + rules(x + 1.5, y + 3, span(Math.floor((h - 3) / 2.6)).map((i) => (w - 3) * (i % 3 === 2 ? 0.6 : 1)), 2.6, lit ? "p-f" : "p-line");

const checker = (cols: number, rows: number, x: number, y: number, size: number, odd: number): Point[] => grid(cols, rows, (c, r): Point => [x + c * size, y + r * size]).filter((_, i) => ((i % cols) + Math.floor(i / cols)) % 2 === odd);

const ring = (inner: number, outer: number, cx: number, cy: number, step: number, odd: number): Point[] =>
  grid(Math.ceil((outer * 2) / step), Math.ceil((outer * 2) / step), (c, r): Point => [cx - outer + c * step, cy - outer + r * step]).filter(([x, y]) => {
    const dx = x + step / 2 - cx;
    const dy = y + step / 2 - cy;
    const d = Math.hypot(dx, dy);
    const cell = Math.floor((Math.atan2(dy, dx) / TAU + 1) * 18) + Math.floor((d - inner) / ((outer - inner) / 3));
    return d > inner && d < outer && cell % 2 === odd;
  });

const HUES = ["p-blue", "p-ok", "p-violet", "p-amber", "p-teal", "p-rose"] as const;

const cloud = [blob(3, 60, 24, 20, 8, 5), blob(8, 70, 58, 17, 10, 5), blob(21, 74, 52, 44, 9, 6), blob(5, 52, 22, 52, 7, 6), blob(13, 72, 92, 34, 8, 9), blob(34, 44, 74, 62, 9, 4)].flat();

export const cutaways: Readonly<Record<string, string>> = {
  "cutaway:entities-components-systems":
    dots(inside([...blob(4, 46, 92, 17, 7, 5), ...blob(9, 40, 30, 24, 8, 5), ...blob(17, 46, 66, 46, 8, 5)], 6, 5, 114, 58), "p-dots-s p-rust") +
    ([[14, 44], [22, 12], [44, 36], [52, 12], [78, 30], [106, 40], [98, 52], [30, 52]] as const).map(([x, y]) => disc(x, y, 2.4, "p-paper p-ink-line")).join("") + disc(64, 26, 2.6, "p-solid-f") + target(64, 26, 6) +
    line("M6 61h108", "p-line p-faint") + span(7).map((i) => box(8 + i * 15.2, 64.5, 13, 6.5, i < 4 ? "p-bar" : "p-paper p-dash", 0)).join(""),

  "cutaway:ecs-storage":
    ([[6, 46], [36, 34], [66, 62], [94, 62]] as const).map(([x, h], t) => span(t < 2 ? 4 : 3).map((c) => box(x + c * 6, 8, 5, h, c === 0 ? "p-seg p-seg-amber" : c === 1 ? "p-seg p-seg-blue" : "p-grey", 0) + (c < 2 ? line(`M${x + c * 6 + 2.5} 9${span(Math.floor(h / 4)).map((i) => `l${i % 2 ? -1.6 : 1.6} 2l${i % 2 ? 1 : -1} 1.8`).join("")}`, c ? "p-blue" : "p-amber") : rules(x + c * 6 + 0.6, 10, span(Math.floor((h - 2) / 3)).map((i) => 1 + ((i * 5 + t) % 4)), 3))).join("")).join("") +
    box(4.5, 40, 27, 4.5, "p-f", 0) + box(36, 50, 23, 14, "p-paper p-dash", 0) + line("M31.5 42.300C42 42.3 40 57 48 57", "p-f p-dash"),

  "cutaway:ecs-queries-and-command-buffers":
    [9, 23, 37, 51, 65].map((y, r) => span(6).map((c) => ((c * 3 + r * 2) % 5 < 3 ? box(6 + c * 7, y - 2.5, 5, 5, r === 0 || r === 2 ? "p-bar" : "p-paper", 0) : dots([[8.5 + c * 7, y]], "p-dots p-line"))).join("")).join("") +
    [9, 37].map((y, r) => dots(grid(14, r ? 3 : 1, (c, k) => [58 + c * 4, y - (r ? 4 : 0) + k * 4]), r ? "p-dots-l p-rust" : "p-dots-l p-f")).join("") + [23, 51].map((y, r) => dots(grid(r ? 14 : 8, r ? 2 : 1, (c, k) => [58 + c * 4, y - (r ? 2 : 0) + k * 4]), "p-dots p-line")).join("") + dots([[58, 65], [62, 65], [66, 65]], "p-dots p-line") +
    line("M50.5 5v66", "p-line p-faint") + disc(74, 9, 3.4, "p-f"),

  "cutaway:scheduling-ecs-systems":
    [9, 28, 47].map((y) => line(`M6 ${y + 14}h108`, "p-line p-faint")).join("") +
    ([[6, 9, 11], [18, 9, 13], [34, 9, 26], [62, 9, 17], [89, 9, 9], [100, 9, 12], [6, 28, 14], [6, 47, 26]] as const).map(([x, y, w], i) => box(x, y, w, 14, i === 2 ? "p-bar" : "p-paper", 0) + dots(grid(Math.floor((w - 3) / 2.7), 3, (c, r) => [x + 2.5 + c * 2.7, y + 5.5 + r * 2.7]), i === 2 ? "p-dots-s p-f" : "p-dots-s p-ink-line")).join("") +
    line("M20 38L34 17M60.5 9v52M79.5 9v52", "p-violet") + line("M83 5v62M85.5 5v62", "p-ink-line") + line("M6 68h108") + line(span(10).map((i) => `M${6 + i * 12} 66v4`).join("")),

  "cutaway:retrieval-augmented-generation":
    span(10).map((i) => page(6 + i * 11, 5, 8.5, 14, i === 6)).join("") +
    [[10, 32], [32, 36], [54, 30], [98, 37]].map(([x, y], i) => line(`M${10 + i * 22 + (i === 3 ? 22 : 0)} 19C${10 + i * 22} 27 ${x} 25 ${x} ${y}`, "p-line p-faint")).join("") + dots(inside([...blob(6, 40, 30, 38, 17, 5), ...blob(12, 34, 90, 38, 16, 5)], 6, 27, 114, 50), "p-dots-s p-ink-line") +
    line("M76 19C76 28 68 28 70 36", "p-f") + line("M70 36C66 48 21 44 21 56M74 41C70 50 47 46 47 56M79 34C80 48 73 48 73 56M84 40C88 48 99 48 99 56", "p-f") + dots([[70, 36], [74, 41], [79, 34], [84, 40]], "p-dots-l p-f") + line("M75 37.500h5M77.5 35v5", "p-ink-line") +
    [10, 36, 62, 88].map((x, i) => box(x, 56, 22, 15, i < 3 ? "p-bar" : "p-paper p-dash", 0) + rules(x + 3, 60.5, [14, 16, 10], 3.5, i < 3 ? "p-f" : "p-line")).join(""),

  "cutaway:chunking-for-retrieval":
    span(12).map((i) => box(6 + i * 9.1, 5, 7.5, 6, i === 3 ? "p-bar" : "p-grey", 0)).join("") + line("M33 11L6 17M41 11L74 17", "p-f p-dot-line") +
    box(6, 17, 68, 26, "p-bar", 0) + rules(10, 21.5, [30], 4, "p-ink-line") + rules(10, 26, [58, 55, 60, 38], 4.2, "p-f") + box(6, 45, 68, 26, "p-paper", 0) + line("M10 38.600h38M10 49.500h52", "p-ok p-thick") + rules(10, 54, [58, 50, 57, 30], 4.2) +
    line("M74 30h12", "p-f") + span(8).map((i) => box(86, 17 + i * 7, 28 - i * 2.6, 4.5, i === 0 ? "p-bar" : "p-grey", 0)).join(""),

  "cutaway:hybrid-search-and-reranking":
    span(9).map((i) => box(6, 5 + i * 7.5, 26, 5, "p-paper", 0) + box(8, 6.5 + i * 7.5, 18 - i * 1.5, 2, "p-seg p-seg-amber", 0)).join("") + span(9).map((i) => box(47, 5 + i * 7.5, 26, 5, "p-paper", 0) + box(49, 6.5 + i * 7.5, 21 - i, 2, "p-seg p-seg-blue", 0)).join("") + span(9).map((i) => box(88, 5 + i * 7.5, 26, 5, i < 4 ? "p-bar" : "p-paper p-faint", 0)).join("") +
    [[0, 5], [3, 0], [7, 2], [2, 7]].map(([a = 0, b = 0]) => line(`M32 ${7.5 + a * 7.5}C40 ${7.5 + a * 7.5} 39 ${7.5 + b * 7.5} 47 ${7.5 + b * 7.5}`, "p-amber")).join("") + [[0, 1], [2, 0], [5, 2], [1, 3], [3, 6], [7, 4]].map(([a = 0, b = 0]) => line(`M73 ${7.5 + a * 7.5}C81 ${7.5 + a * 7.5} 80 ${7.5 + b * 7.5} 88 ${7.5 + b * 7.5}`, b < 4 ? "p-f" : "p-line")).join("") + line("M84 33.700h32", "p-ink-line p-dash"),

  "cutaway:building-a-rag-prompt":
    line("M9 5v66M9 5h3M9 21.500h3M9 38h3M9 54.500h3M9 71h3") + box(16, 5, 54, 9, "p-grey", 0) + rules(20, 9.5, [36], 4) + ([[14, 20], [34, 15], [49, 11]] as const).map(([y, h]) => box(16, y, 54, h, "p-bar", 0) + rules(20, y + 4, span(Math.floor((h - 3) / 4)).map((i) => 46 - ((i * 13) % 20)), 4, "p-f")).join("") + box(16, 60, 54, 4.5, "p-grey", 0) + box(16, 64.5, 54, 6.5, "p-paper p-dash", 0) + line("M20 26h34M20 42h28", "p-ok p-thick") +
    ([[5, 14, 22], [21, 34, 41], [37, 49, 54]] as const).map(([y, a, b]) => box(88, y, 26, 13, "p-bar", 0) + rules(91, y + 4.5, [14, 19], 4, "p-f") + line(`M88 ${y + 6}C78 ${y + 6} 80 ${(a + b) / 2} 70 ${(a + b) / 2}`, "p-f")).join("") + box(88, 53, 26, 8, "p-paper p-dash", 0) + box(88, 63, 26, 8, "p-paper p-dash", 0),

  "cutaway:fixed-timestep-game-loops":
    dots(span(24).map((i): Point => { const x = 8 + i * 3.3; const t = (i % 12) / 12; return [x, 46 - Math.sin(t * Math.PI) * (i < 12 ? 34 : 22)]; }), "p-dots p-line") + disc(47.6, 43, 3.6, "p-solid-amber") + disc(67, 24.5, 5, "p-paper p-ink-line") + line("M6 50h82", "p-line") + line("M88 5v45", "p-ink-line p-thick") +
    line(`M102 5v3${span(8).map((i) => `l${i % 2 ? -8 : i ? 8 : 4} 3`).join("")}l-4 2v3`, "p-amber") + box(97, 37, 10, 9, "p-bar-amber") +
    line(span(28).map((i) => `M${8 + i * 3.9} 56v5`).join("")) + line(span(14).map((i) => `M${8 + i * 7.8} 65v6`).join(""), "p-f") + line("M113.3 53v20", "p-f p-thick"),

  "cutaway:shaders-and-the-gpu-pipeline":
    tiles(ring(14, 33, 44, 38, 3.3, 0), 2.7, 2.7, "p-sand") + tiles(ring(14, 33, 44, 38, 3.3, 1), 2.7, 2.7, "p-slate") + dots(span(26).map((i): Point => [44 + Math.cos((i / 26) * TAU) * 34, 38 + Math.sin((i / 26) * TAU) * 34]), "p-dots p-ink-line") +
    [6, 23, 40, 57].map((y, i) => box(92, y, 21, 13, i === 2 ? "p-bar" : "p-paper") + (i === 0 ? line(`M102.5 ${y + 3}l5 7h-10z`, "p-ink-line") : i === 1 ? dots(torus(102.5, y + 6.5, 5, 2, 0.9, 12, 3), "p-dots-s p-ink-line") : disc(102.5, y + 6.5, 3.6, i === 2 ? "p-f" : "p-line"))).join("") + line("M102.5 19v4M102.5 36v4M102.5 53v4"),

  "cutaway:vertex-shaders":
    dots(torus(33, 38, 18, 8, 1.05, 34, 9), "p-dots-s p-ink-line") + dots(torus(88, 38, 18, 8, 0.25, 34, 9), "p-dots-s p-ink-line") + line("M31 27L86 14", "p-f") + dots([[31, 27], [86, 14]], "p-dots-l p-f") + disc(31, 27, 3.4, "p-f") + disc(86, 14, 3.4, "p-f"),

  "cutaway:fragment-shaders":
    tiles(grid(19, 16, (c, r): Point => [6 + c * 4, 6 + r * 4]).filter(([x, y]) => (y - 6) * 0.6 + Math.sin(x / 9) * 9 < 22 - x * 0.15 + (x > 60 ? 14 : 0)), 3.4, 3.4, "p-sand") + tiles(grid(19, 16, (c, r): Point => [6 + c * 4, 6 + r * 4]).filter(([x, y]) => (y - 6) * 0.6 + Math.sin(x / 9) * 9 >= 22 - x * 0.15 + (x > 60 ? 14 : 0)), 3.4, 3.4, "p-slate") +
    line("M6 58L52 6L82 52zM52 6L36 70M52 6L82 20", "p-ink-line p-soft") + line("M20 70L52 6L66 70z", "p-f") + line("M100 8l12 25l-19-4z", "p-bar") + box(92, 44, 22, 22) + line("M99.3 44v22M106.6 44v22M92 51.300h22M92 58.600h22") + box(99.3, 51.3, 7.3, 7.3, "p-bar", 0),

  "cutaway:compute-shaders":
    tiles(checker(8, 8, 6, 6, 8, 0), 7.6, 7.6, "p-sand") + tiles(checker(8, 8, 6, 6, 8, 1), 7.6, 7.6, "p-slate") + box(38, 22, 8, 8, "p-f p-thick", 0) + line("M46 22L78 14M46 30L78 50", "p-f") +
    box(78, 14, 36, 36, "p-sand", 0) + line(span(5).map((i) => `M${84 + i * 6} 14v36M78 ${20 + i * 6}h36`).join(""), "p-card-line") + box(90, 32, 6, 6, "p-f p-thick", 0) + dots(span(22).map((i): Point => [78 + ((i * 7) % 36), 56 + ((i * 11) % 15)]), "p-dots-s p-ink-line"),

  "cutaway:ray-tracing-shaders":
    span(5).map((r) => { const y = (k: number): number => 40 + 34 * (k / 5) ** 1.5; const half = (k: number): number => 24 + 46 * (k / 5) ** 1.5; return span(8).filter((c) => (c + r) % 2 === 0).map((c) => line(`M${(60 - half(r) + (c * half(r)) / 4).toFixed(1)} ${y(r).toFixed(1)}h${(half(r) / 4).toFixed(1)}L${(60 - half(r + 1) + ((c + 1) * half(r + 1)) / 4).toFixed(1)} ${y(r + 1).toFixed(1)}h${(-half(r + 1) / 4).toFixed(1)}z`, "p-sand p-soft")).join(""); }).join("") +
    oval(36, 32, 11, 13, "p-ring p-rust") + disc(66, 27, 11, "p-grey-solid") + oval(83, 53, 14, 7, "p-ring p-blue") + line("M8 66L62 30", "p-f") + line("M62 30L108 8", "p-amber p-dash") + line("M62 30L83 48", "p-violet p-dash") + dots([[8, 66], [62, 30]], "p-dots-l p-f") + dots([[108, 8]], "p-dots-l p-amber"),

  "cutaway:database-sharding":
    box(6, 5, 108, 7) + span(5).map((i) => line(`M${17 + i * 21.5} 12v5`)).join("") + [9, 17, 11, 11, 9].map((rows, i) => box(7 + i * 21.5, 17, 19, 54, "p-paper p-faint", 0) + dots(grid(6, i === 1 ? 16 : rows, (c, r) => [9.5 + i * 21.5 + c * 2.8, 68 - r * 3.1]), i === 1 ? "p-dots p-amber" : "p-dots p-line")).join("") + line("M38.5 5h21.5", "p-f p-thick") + line("M6 35h108", "p-ink-line p-dash p-soft"),

  "cutaway:consistent-hashing": (() => {
    const cuts = [0, 0.13, 0.31, 0.42, 0.63, 0.78, 1];
    const at = (t: number, r: number): Point => [60 + Math.cos(t * TAU - 1.3) * r, 38 + Math.sin(t * TAU - 1.3) * r];
    const next = seeded(11);
    return (
      span(6).map((i) => { const a = cuts[i] ?? 0; const b = cuts[i + 1] ?? 1; const c = HUES[i % 6]; return poly(span(12).map((k) => at(a + ((b - a) * k) / 11.6, 27)), `${c} p-thick`) + dots(Array.from({ length: Math.round((b - a) * 130) }, () => at(a + (b - a) * next(), 30.5 + next() * 4.5)), `p-dots-s ${c}`); }).join("") +
      span(6).map((i) => { const [x, y] = at(cuts[i + 1] ?? 1, 27); return box(x - 2.8, y - 2.8, 5.6, 5.6, `p-paper ${HUES[i % 6]}`); }).join("") + line("M60 38L78 24", "p-f p-dot-line") + dots([[60, 38]], "p-dots p-line")
    );
  })(),

  "cutaway:vector-search":
    dots(inside(cloud, 5, 5, 115, 72), "p-dots p-amber p-soft") + disc(83, 43, 10, "p-f p-dash") + dots([[79, 38], [88, 40], [86, 48], [78, 47], [83, 36.5]], "p-dots-l p-f") + line("M80 43h6M83 40v6", "p-ink-line"),
};
