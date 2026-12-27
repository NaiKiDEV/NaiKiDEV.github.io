import { box, disc, dots, drum, grid, line, oval, poly, rules, seeded, span, tiles, type Point } from "./pen.ts";

const card = (x: number, y: number, w: number, h: number): string => box(x, y, w, h, "p-card", 2);

const inked = (x: number, y: number, widths: readonly number[], gap: number): string => rules(x, y, widths, gap, "p-card-line");

const slab = (x: number, y: number): string => line(`M${x} ${y}l64 10l18-9l-62-9z`, "p-slab") + line(`M${x} ${y}v3l64 10v-3M${x + 64} ${y + 13}l18-9v-3`, "p-line");

const crate = (x: number, y: number, c = "p-line"): string => line(`M${x} ${y}l10 1.6l5-2.6l-10-1.500zM${x} ${y}v-5l5-2.500l10 1.500v5M${x} ${y - 5}l10 1.600v5M${x + 10} ${y - 3.4}l5-2.6`, `p-slab ${c}`);

const globe = (() => {
  const next = seeded(27);
  const places = Array.from({ length: 170 }, (): Point => {
    const a = next() * Math.PI * 2;
    const d = Math.sqrt(next()) * 32;
    return [60 + Math.cos(a) * d, 38 + Math.sin(a) * d];
  });
  const near = ([x, y]: Point): boolean => Math.hypot(x - 53, y - 36) < 19;
  return { near: places.filter(near), far: places.filter((p) => !near(p)) };
})();

const screen = (x0: number, x1: number, step: number, size: (t: number) => number): string => {
  const cells = grid(40, 40, (c, r): Point => {
    const u = (c - 20) * step;
    const v = (r - 20) * step;
    return [40 + u * 0.866 - v * 0.5, 38 + u * 0.5 + v * 0.866];
  }).filter(([x, y]) => x > x0 && x < x1 && y > 6 && y < 70);
  return cells.map(([x, y]) => disc(x, y, size((x - x0) / (x1 - x0)), "p-solid-ink")).join("");
};

const people = (x: number, y: number, rx: number, ry: number, cards: readonly Point[]): string =>
  oval(x, y, rx, ry, "p-ground") + cards.map(([dx, dy]) => line(`M${x + dx} ${y + dy}l5 -1.500l1.5 4.500l-5 1.500z`, "p-slab p-ink-line")).join("");

const server = (x: number, y: number, lit: number): string =>
  line(`M${x} ${y}l22 6l12-7l-21-6z`, "p-slab p-ink-line") + line(`M${x} ${y}v9l22 6v-9M${x + 22} ${y + 15}l12-7v-9`, "p-ink-line") + dots(span(4).map((i): Point => [x + 4.5 + i * 4.5, y + 6.5 + i * 1.2]), "p-dots-l p-line") + dots(span(lit).map((i): Point => [x + 4.5 + i * 4.5, y + 6.5 + i * 1.2]), "p-dots-l p-amber");

const store = (x: number, y: number, r: number): string => drum(x - r, y, r * 2, r * 0.7, "p-paper p-ink-line") + dots(span(9).map((i): Point => [x + Math.cos((i / 9) * 6.283) * r * 0.62, y + Math.sin((i / 9) * 6.283) * r * 0.2]), "p-dots p-line");

export const pages: Readonly<Record<string, string>> = {
  "post:thunk-middleware":
    [58, 80, 102].map((x) => line(`M${x} 6v64`)).join("") + line("M8 16h50", "p-amber") + line("M58 11v10", "p-amber p-thick") + dots([[8, 16]], "p-dots-l p-amber") +
    line("M14 16v14M14 30h88M26 30v14M26 44h76M26 44v14M26 58h32", "p-ink-line") + dots([[58, 30], [80, 30], [102, 30], [58, 44], [80, 44], [102, 44]], "p-dots-l p-ink-line") + dots([[58, 58]], "p-dots-l p-err") + line("M58 58h44", "p-err p-dash") + box(98, 26.5, 8, 7, "p-bar-amber") + box(98, 40.5, 8, 7, "p-seg p-seg-ok"),

  "post:cities-within-a-radius":
    disc(60, 38, 33, "p-ground") + oval(60, 38, 12, 33, "p-line p-faint") + oval(60, 38, 24, 33, "p-line p-faint") + line("M29 26Q60 34 91 26M27 38Q60 48 93 38M29 50Q60 60 91 50M36 15Q60 21 84 15", "p-line p-faint") +
    dots(globe.far, "p-dots-s p-line") + dots(globe.near, "p-dots-s p-ink-line") + disc(53, 36, 19, "p-ink-line") + line("M35 16Q53 21 72 15Q77 36 73 57Q53 63 33 57Q30 36 35 16z", "p-ink-line p-dash p-soft") + disc(53, 36, 2.6, "p-solid-amber") + line("M53 36h19", "p-amber"),

  "post:correlation-ids":
    ([[8, 9, 20], [40, 26, 18], [70, 43, 20]] as const).map(([x, y, w]) => box(x, y, w, 8, "p-paper p-ink-line") + line(`M${x + w} ${y + 4}h5v8`, "p-line") + disc(x + w + 5, y + 14, 2.2, "p-paper p-ink-line")).join("") + line("M35 23C38 23 36 30 40 30M65 40C68 40 66 47 70 47", "p-blue") + line("M97 57C102 57 98 63 103 63", "p-blue") + box(103, 59, 11, 8, "p-bar-amber") +
    line("M60 9h14v6M74 13h12", "p-line p-faint") + box(46, 5, 14, 7, "p-paper p-faint") + box(86, 9, 14, 7, "p-paper p-faint") + tiles(span(18).map((i): Point => [8 + i * 4.4, 66]), 3.4, 5, "p-grey") + tiles([[52, 66]], 3.4, 5, "p-solid-ink"),

  "post:halftone-dots":
    screen(6, 68, 5, (t) => 0.5 + t * 2.35) + box(50, 30, 9, 9, "p-amber", 0) + line("M59 30L78 12M59 39L78 64", "p-amber") + box(78, 12, 36, 52, "p-paper p-amber", 0) + disc(96, 38, 11.5, "p-solid-ink") + line("M96 38L104 46.2", "p-card-line") + line("M90.5 17.500L116 32.300M76 43.700L101.5 58.5", "p-none") + line("M100.5 21.200L112.8 42.500L91.5 54.800L79.2 33.500z", "p-amber p-dash"),

  "post:cancellation-trees":
    box(47, 4, 26, 9) + box(8, 21, 26, 9) + box(47, 21, 26, 9, "p-paper p-err") + box(86, 21, 26, 9) + box(33, 38, 23, 8, "p-bar-err") + box(64, 38, 23, 8, "p-bar-err") + line("M60 13v4M60 17H21v4M60 17h39v4M60 17v4") + line("M60 30v4M60 34H44.500v4M60 34h15.500v4", "p-err") + rules(51, 8.5, [14], 4, "p-ink-line") + rules(12, 25.5, [12], 4) + rules(51, 25.5, [16], 4, "p-err") + rules(90, 25.5, [14], 4) +
    line("M8 74h104", "p-line p-faint") + box(8, 52, 84, 4, "p-paper", 0) + box(26, 59, 48, 4, "p-bar-err", 0) + box(34, 66, 40, 4, "p-bar-err", 0) + line("M74 50v23", "p-err") + line("M90 50.500l4 7", "p-ink-line p-thick"),

  "post:cancelling-async-work":
    line(span(6).map((i) => `M${[12, 20, 30, 46, 56, 72][i]} 5v5`).join(""), "p-ink-line") + [16, 34, 52].map((y) => line(`M8 ${y + 14}h104`)).join("") +
    ([[12, 7], [20, 9], [30, 15], [46, 9], [56, 15]] as const).map(([x, w]) => box(x, 17, w, 6, "p-paper p-ink-line", 0) + line(`M${x + w - 1} 24l2.5-8`, "p-ink-line p-thick")).join("") + box(72, 17, 20, 6, "p-bar-amber", 0) + box(92, 24.5, 20, 5.5, "p-seg p-seg-ok", 0) +
    box(12, 35, 26, 6, "p-bar-amber", 0) + line("M18.5 36.500l3 3M21.5 36.500l-3 3M44 36.500l3 3M47 36.500l-3 3", "p-err") + box(56, 35, 26, 6, "p-bar-amber", 0) + box(38, 42.5, 44, 5.5, "p-grey", 0) + box(82, 42.5, 30, 5.5, "p-seg p-seg-ok", 0) +
    box(12, 53, 20, 6, "p-bar-amber", 0) + box(32, 53, 22, 6, "p-bar-amber", 0) + box(54, 53, 18, 6, "p-bar-amber", 0) + line("M20 62h12M30 62h24", "p-line p-dot-line") + box(72, 60.5, 40, 5.5, "p-seg p-seg-err", 0) + line("M112 5v66", "p-amber"),

  "post:react-store-with-usesyncexternalstore":
    box(6, 6, 34, 11, "p-paper p-ink-line") + rules(10, 11.5, [20], 4, "p-ink-line") + line("M11 17v42M11 27h6M11 43h6M11 59h6", "p-ink-line") + [21, 37, 53].map((y) => box(17, y, 26, 11) + rules(21, y + 5.5, [14], 4)).join("") +
    [26.5, 42.5, 58.5].map((y, r) => span(6).map((c) => ([[1, 0, 1, 0, 0, 1], [1, 1, 1, 0, 0, 1], [0, 0, 0, 0, 1, 0]][r]?.[c] ? box(52 + c * 10.5, y - 3.5, 8, 7, "p-solid-amber") : dots([[56 + c * 10.5, y]], "p-dots p-line"))).join("")).join("") + line(span(6).map((c) => `M${56 + c * 10.5} 9v5`).join(""), "p-ink-line"),

  "post:result-type-in-typescript":
    line("M22 4v68", "p-ink-line p-thick") + [9, 26, 43].map((y, i) => box(14, y, 50, 10, "p-paper p-ink-line") + disc(22, y + 5, 1.8, "p-paper p-ink-line") + rules(28, y + 5, [[20], [26], [16]][i] ?? [], 4)).join("") + line("M64 14h20q6 0 6 6v35q0 6-6 6h-4", "p-err") + line("M64 31h20q6 0 6 6", "p-err") + dots([[74, 14]], "p-dots-l p-err") + rules(96, 14, [14], 4, "p-err") + rules(96, 31, [17], 4, "p-err") + box(14, 60, 66, 10, "p-bar-amber") + rules(28, 65, [30], 4, "p-amber") + line("M80 67h14", "p-amber") + dots([[96, 67]], "p-dots-l p-amber"),

  "guide:design-systems":
    dots(grid(1, 5, (_, r) => [8, 7 + r * 5]), "p-dots-l p-line") + tiles([[6, 5], [6, 15]], 4, 4, "p-red") + line("M12 7h18C40 7 40 13 50 13h18M12 17h22C42 17 42 13 50 13M68 13C80 13 78 7 90 7h20M68 13C80 13 78 19 90 19h20", "p-f") + line("M12 12h24M12 22h30C52 22 52 26 62 26h48", "p-line") + line("M60 26v6M22 36v-4h76v4M60 32v4") +
    [6, 43, 80].map((x) => card(x, 36, 34, 35)).join("") + inked(10, 41, [14], 4) + inked(47, 41, [12], 4) + inked(84, 41, [15], 4) + [47, 54, 61].map((y) => inked(10, y, [10], 4) + box(26, y - 2.2, 10, 4.4, "p-card-box")).join("") + tiles(grid(6, 3, (c, r) => [47.5 + c * 4.5, 46 + r * 4.8]), 3, 3, "p-card-box") + tiles([[61, 50.8], [65.5, 50.8]], 3, 3, "p-red") + box(58, 63, 15, 5, "p-red") + inked(84, 48, [26, 26, 26], 4.5) + box(84, 63, 26, 5, "p-red"),

  "guide:foundations":
    card(6, 5, 44, 50) + inked(10, 10, [16], 4) + tiles(grid(7, 4, (c, r) => [10 + c * 5.2, 15 + r * 5.5]), 3.7, 3.7, "p-card-box") + tiles([[36, 20.5], [41.2, 20.5]], 3.7, 3.7, "p-red") + tiles([[15.2, 20.5], [20.4, 20.5]], 3.7, 3.7, "p-gold") + box(10, 39, 36, 5, "p-card-box") + box(29, 47.5, 17, 5, "p-red") +
    span(6).map((i) => box(58, 5.5 + i * 8.5, 7, 5, i === 2 ? "p-red" : "p-card") + rules(69, 8 + i * 8.5, [18], 4) + rules(92, 8 + i * 8.5, [9], 4, "p-ink-line")).join("") + line(span(6).map((i) => `M107 ${8 + i * 8.5}l2 2l4-4`).join(""), "p-ok") +
    span(18).map((i) => box(6 + i * 6, 64, 5.7, 7, "p-seg", 0).replace("/>", ` style="fill:${["#fff", "#e4dfd6", "#b9b2a6", "#8c867b", "#5e5950", "#35322d", "#f2b8b0", "#d9574d", "#b42a24", "#7a1b17", "#a9e0d6", "#38a596", "#17695e", "#b9b8f2", "#5a55cf", "#38348c", "#f0c978", "#a8741a"][i]}"/>`)).join(""),

  "guide:design-tokens":
    [6, 44, 82].map((x) => box(x, 5, 32, 34)).join("") + rules(10, 10, [6, 14, 20, 24, 24, 14, 6], 4.2) + rules(48, 10, [6, 14, 18, 24, 14, 10, 6], 4.2) + rules(86, 10, [6, 12, 16, 24, 16, 10, 6], 4.2) + line("M10 26.800h24q5 0 5-4.200h4M48 22.600h24q5 0 5 0h4M86 22.600h24", "p-f") + dots([[34, 26.8], [48, 22.6], [86, 22.6]], "p-dots-l p-f") + line("M22 39v5h76v-5M60 44v4") +
    box(6, 48, 58, 23) + rules(10, 53, [8, 34, 40, 36], 4.5) + line("M10 62h40", "p-f") + line("M50 62h20C76 62 74 64.5 80 64.5", "p-f") + card(76, 48, 38, 23) + inked(80, 53, [18, 30], 4) + box(80, 61, 30, 6.5, "p-red"),

  "guide:components":
    card(36, 9, 48, 58) + inked(41, 16, [20], 4) + line("M36 22h48", "p-card-line") + inked(41, 29, [15], 4) + box(41, 34, 9, 9, "p-card-box", 2) + box(52, 34, 14, 9, "p-card-box", 2) + box(68, 34, 9, 9, "p-card-box", 2) + line("M43.5 38.500h4M57 38.500h4M70.5 38.500h4M72.5 36.500v4", "p-card-ink") + inked(41, 49, [24], 4) + box(58, 55, 21, 7.5, "p-red", 1.5) +
    line("M8 29h33M8 38.500h33M112 38.500H77M112 29H70v5M112 49H65", "p-f") + dots([[41, 29], [41, 38.5], [77, 38.5], [70, 34], [65, 49]], "p-dots-l p-f") + rules(8, 25.5, [12], 4) + rules(8, 35, [17], 4) + rules(100, 25.5, [12], 4) + rules(95, 35, [17], 4) + rules(102, 45.5, [10], 4),

  "guide:patterns":
    [6, 43, 80].map((x) => card(x, 5, 34, 31) + inked(x + 4, 10, [12], 4)).join("") + card(6, 40, 52, 31) + card(62, 40, 52, 31) + tiles([[10, 15], [10, 21], [10, 27]], 11, 3, "p-card-fill") + tiles([[24, 15], [24, 21], [24, 27]], 12, 3, "p-card-fill") + inked(53, 20, [14], 4) + box(53, 25, 14, 5, "p-card-box") + inked(90, 20, [14], 4) + box(91, 25, 12, 5, "p-card-box") +
    box(10, 44, 44, 5, "p-seg p-seg-err") + line("M10 44v5", "p-err p-thick") + inked(10, 54, [15, 12, 16], 5.5) + inked(66, 46, [15, 12, 16, 13], 6.5) + [54, 59.5, 65].map((y) => box(43, y - 1.8, 11, 3.6, "p-card-box", 1.5)).join("") + [46, 52.5, 59, 65.5].map((y, i) => box(99, y - 2, 11, 4, i === 3 ? "p-gold" : "p-card-box", 1.5)).join(""),

  "guide:running-a-design-system":
    [30, 40, 50].map((x, i) => line(`M${x} 14v46`, i === 1 ? "p-amber" : "p-line")).join("") + [20, 28, 36, 44, 52].map((y, i) => rules(6, y, [[14, 17, 12, 16, 10][i] ?? 12], 4)).join("") + dots([[40, 20], [40, 28], [50, 44]], "p-dots-l p-amber") + line("M28.5 6h3v6h-3M29 9h2.5M41.5 6v6M39 6v3.500h3.500M50 6v6", "p-ink-line") + line("M28.5 64h3v6h-3M29 67h2.5M48.5 64h3v6h-3z", "p-ink-line") + line("M42 64h-3.500v3h3.500v3h-3.5", "p-amber") +
    card(60, 5, 54, 66) + inked(65, 11, [14], 4) + box(99, 8.5, 11, 5, "p-card-box", 2) + line("M60 17h54", "p-card-line") + inked(65, 23, [42, 30], 4) + [33, 38.5, 44].map((y) => inked(65, y, [10], 4) + inked(81, y, [26], 4)).join("") + box(65, 50, 15, 6, "p-red") + box(82, 50, 12, 6, "p-card-box") + inked(65, 62, [38, 28], 4),

  "lesson:layered-frontend":
    slab(24, 66 - 6) + crate(44, 59, "p-line") + crate(66, 62, "p-line") + slab(20, 40) + crate(38, 39, "p-line") + crate(58, 42, "p-amber") + crate(74, 44.5, "p-line") + slab(16, 20) + crate(36, 19, "p-teal") + crate(62, 23, "p-line") + line("M66 28v9M64 46v11", "p-amber p-dash"),

  "lesson:forms-and-problems":
    box(6, 5, 62, 66) + [16, 32, 48].map((y, i) => rules(11, y, [[12, 9, 15][i] ?? 12], 4, "p-ink-line") + line(`M30 ${y}h33`, i === 2 ? "p-err" : "p-line p-dot-line")).join("") + rules(30, 12.5, [18], 4) + rules(30, 28.5, [24], 4) + rules(30, 44.5, [12], 4, "p-err") + rules(30, 52.5, [22], 4, "p-err") + box(44, 59, 19, 8, "p-bar-amber") +
    line("M84 8q-4 0-4 5v16q0 5-4 5q4 0 4 5v16q0 5 4 5M108 8q4 0 4 5v16q0 5 4 5q-4 0-4 5v16q0 5-4 5", "p-ink-line") + rules(86, 16, [16, 20, 12], 6) + rules(86, 34, [18], 6, "p-err") + rules(90, 42, [13, 16], 6, "p-err") + line("M84 42C72 42 76 48 65 48", "p-err p-dash"),

  "lesson:commands-and-events":
    [14, 37, 60].map((y, r) => line(`M6 ${y + 10.5}h108`, "p-line p-faint") + rules(6, y, [[10, 13, 11][r] ?? 10], 4, "p-ink-line") + span(5).map((i) => box(23 + i * 7, y - 5, 5.5, 10, i >= 5 - ([3, 1, 2][r] ?? 0) ? "p-bar-amber" : "p-paper p-faint", 0)).join("") + box(62, y - 6, 18, 12, r === 0 ? "p-bar-teal" : "p-paper p-teal") + rules(66, y, [10], 4, "p-teal") + dots(grid(6, 2, (c, k) => [90 + c * 4, y - 2 + k * 4]).slice(0, [9, 5, 7][r]), "p-dots p-ink-line")).join("") +
    line("M71 20C71 27 53 24 53 31M71 43C71 50 46 47 46 54", "p-violet p-dash") + dots([[71, 20], [71, 43]], "p-dots-l p-violet"),

  "lesson:without-a-backend":
    ([[8, 26], [42, 26]] as const).map(([y, h], r) => box(30, y, 30 + r * 22, h, "p-seg p-seg-ok", 0) + box(60 + r * 22, y, 26 - r * 10, h, "p-seg p-seg-amber", 0) + box(86 + r * 12, y, 28 - r * 12, h, "p-seg p-seg-err", 0) + line(`M30 ${y - 2}v${h + 4}`, "p-ok p-thick") + line(`M${60 + r * 22} ${y - 2}v${h + 4}`, "p-amber p-dash") + line(`M${86 + r * 12} ${y - 2}v${h + 4}`, "p-err") + rules(6, y + 6, [16, 11], 5, "p-ink-line") + line(`M30 ${y + 9}h${38 + r * 14}M30 ${y + 18}h${16 + r * 30}`, "p-ink-line") + dots([[68 + r * 14, y + 9], [46 + r * 30, y + 18]], "p-dots-l p-ink-line")).join(""),

  "tool:docker":
    span(6).map((i) => rules(28, 11 + i * 10.5, [[20, 26, 16, 23, 14, 25][i] ?? 20], 4, i < 3 ? "p-ink-line" : "p-line") + line(`M56 ${11 + i * 10.5}h14`, i < 3 ? "p-amber" : "p-line") + dots([[24, 11 + i * 10.5]], i < 3 ? "p-dots-l p-amber" : "p-dots-l p-line") + box(5, 7 + i * 10.5, 14, 8, i < 3 ? "p-paper p-dash" : "p-grey", 0)).join("") + line("M24 11v52.5") +
    ([[5, 9, 2], [14, 20, 5], [34, 6, 1], [40, 8, 1], [48, 23, 6]] as const).map(([y, h, rows], i) => box(70, y, 44, h, i < 2 ? "p-bar-amber" : "p-paper", 0) + dots(grid(14, Math.max(1, Math.floor(h / 3.6)), (c, r) => [73 + c * 2.9, y + 3 + r * 3.2]).slice(0, rows * 13), i < 2 ? "p-dots-s p-amber" : "p-dots-s p-ink-line")).join(""),

  "tool:helm":
    rules(6, 10, [18, 14, 20, 16, 12, 19, 15, 17], 8, "p-ink-line") + box(38, 5, 34, 66) + box(86, 5, 28, 66) + line("M26 26C32 26 32 20 38 20v6C32 26 32 32 26 32zM26 48C32 48 32 40 38 40v9C32 49 32 56 26 56z", "p-seg p-seg-violet") + line("M26 9C32 9 32 9 38 9v4C32 13 32 13 26 13z", "p-seg p-seg-ok") + line("M72 20C79 20 79 16 86 16v14C79 30 79 26 72 26z", "p-seg p-seg-violet") + line("M72 40C79 40 79 42 86 42v18C79 60 79 49 72 49z", "p-seg p-seg-amber") + line("M72 9C79 9 79 9 86 9v4C79 13 79 13 72 13z", "p-seg p-seg-ok") +
    rules(42, 11, [20, 14, 24, 17, 12, 25, 20, 14, 18, 11], 6) + line("M46 23h20M46 41h24", "p-violet") + rules(90, 11, [15, 18, 14, 20, 16, 12, 19, 15, 18, 10], 6) + line("M90 23h16", "p-violet") + line("M90 47h16M90 53h19", "p-amber"),

  "tool:terraform":
    line("M9 13v52M9 13h9M9 39h9M9 65h9M13.5 26v26M13.5 26h4.500M13.5 52h4.5") + dots([[9, 13], [13.5, 26], [9, 39], [13.5, 52], [9, 65]], "p-dots-l p-ink-line") + box(18, 20, 98, 12, "p-seg p-seg-amber", 0) +
    span(5).map((r) => [20, 53, 86].map((x, c) => box(x, 7.5 + r * 13, 27, 11, r === 1 ? "p-paper p-amber" : c === 2 && r === 4 ? "p-paper p-dash" : "p-paper", 0) + rules(x + 3, 11 + r * 13, [[14, 11, 17, 13, 15][r] ?? 12], 4) + (c === 2 && r === 4 ? "" : tiles(span([6, 4, 7, 8, 5][r] ?? 5).map((k): Point => [x + 3 + k * 2.7, 14 + r * 13]), 1.6, 2.6, r === 1 && c < 2 ? "p-solid-amber" : "p-grey-solid"))).join("") + line(`M47 ${13 + r * 13}h6M80 ${13 + r * 13}h6`, r === 1 ? "p-amber" : "p-line")).join(""),

  "system:photo-uploads":
    people(24, 18, 17, 10, [[-9, -3], [2, 0], [-2, -8]]) + people(30, 56, 23, 14, [[-15, -2], [-4, 4], [6, -6], [9, 4], [-6, -9]]) + line("M41 19C52 22 52 28 57 31M52 50C60 49 62 47 66 45", "p-blue") + line("M89 35L99 27", "p-blue") + server(56, 32, 3) + store(107, 24, 9) + dots([[47.3, 21.5], [59.5, 48.5]], "p-dots-l p-amber"),

  "system:chat":
    people(22, 20, 17, 11, [[-9, -2], [3, 1], [1, -8]]) + people(28, 58, 18, 11, [[-10, 0], [0, 2], [4, -7]]) + line("M39 18L52 16", "p-blue") + server(52, 14, 0) + line("M86 21L96 32", "p-blue") + store(102, 34, 12) + line("M74 29L76 53", "p-blue") + store(76, 55, 9) + line("M67 57H46", "p-teal p-dash") + dots([[56, 57]], "p-dots-l p-teal") + dots([[45, 17]], "p-dots-l p-amber"),

  "tradeoff:live-updates":
    (["blue", "teal", "violet", "rose"] as const).map((hue, i) => { const y = 7 + i * 17; return (i ? box(6, y, 108, 11, `p-lane-${hue}`, 0) : "") + line(`M6 ${y}h108M6 ${y + 11}h108`, i ? `p-${hue}` : "p-line") + line((i ? [12, 15, 24, 41, 46, 50, 63, 79, 82, 97] : [10, 22, 34, 46, 58, 70, 82, 94, 106]).map((x) => `M${x} ${y}v11`).join(""), i ? "p-ink-line" : "p-blue") + (i ? "" : line("M12 5h10M15 3h7M41 5h5M50 5h8M63 5h7M79 5h3", "p-ink-line")); }).join(""),

  "reading:tanstack-query-staleness":
    line("M6 26h108", "p-ink-line p-dash p-soft") + line("M6 60h108") + line(span(9).map((i) => `M${6 + i * 13.5} 6v54`).join(""), "p-line p-faint") + line("M12 60L42 26M58 60L92 26", "p-ok p-thick") + line("M42 26L58 8M92 26L108 8", "p-amber p-thick") + line("M58 8v52", "p-blue") + disc(42, 26, 2.2, "p-paper p-ink-line") + disc(92, 26, 2.2, "p-paper p-ink-line") + box(6, 65, 6, 5, "p-seg p-seg-blue", 0) + box(12, 65, 30, 5, "p-seg p-seg-ok", 0) + box(42, 65, 12, 5, "p-seg p-seg-amber", 0) + box(54, 65, 4, 5, "p-seg p-seg-blue", 0) + box(58, 65, 34, 5, "p-seg p-seg-ok", 0) + box(92, 65, 22, 5, "p-seg p-seg-amber", 0),

  "grow:rooms":
    span(4).map((r) => rules(6, 9.5 + r * 8, [[12, 8, 14, 11][r] ?? 10], 4) + span(8).map((c) => box(24 + c * 11.3, 6 + r * 8, 10, 6.5, r === 1 && c === 2 ? "p-bar-teal" : (c * 5 + r * 3) % 7 < 2 ? "p-grey" : "p-paper", 0)).join("")).join("") +
    [[1], [2, 3], [2, 4, 3], [3, 5, 4, 2], [3, 6, 4, 5, 2]].map((heights, s) => { const x = 6 + s * 22; const w = 18 / heights.length; return box(x, 43, 18, 4, "p-bar", 0) + heights.map((h, i) => box(x + i * w, 48.5, w - 0.9, h * 3.6, i === heights.length - 1 ? "p-bar" : "p-paper p-rose", 0)).join(""); }).join(""),
};
