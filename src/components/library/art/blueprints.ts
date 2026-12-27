import { box, disc, dots, drum, grid, line, poly, rules, span, tiles, type Point } from "./pen.ts";

const seats = (x: number, y: number, cols: number, rows: number, step = 3.4): Point[] => grid(cols, rows, (c, r) => [x + c * step, y + r * step]);

const hall = (cx: number, top: number, rows: number, wide: number): Point[] =>
  span(rows).flatMap((r) =>
    span(wide)
      .map((i): Point => {
        const a = ((i - (wide - 1) / 2) / wide) * 1.25;
        const radius = 58 + r * 4.6;
        return [cx + Math.sin(a) * radius, top - 58 + Math.cos(a) * radius + r * 0.2];
      })
      .filter((_, i) => i !== Math.floor(wide / 3) && i !== Math.floor((wide * 2) / 3)),
  );

const strip = (lanes: number, y: number, gap: number): string => line(span(lanes).map((i) => `M8 ${y + i * gap}h104`).join(""), "p-line p-faint");

export const blueprints: Readonly<Record<string, string>> = {
  "blueprint:layered-architecture":
    [5, 26, 47].map((y) => box(6, y, 108, 17, "p-band", 1.5)).join("") +
    box(12, 9, 46, 9) + box(12, 30, 46, 9) + box(76, 30, 30, 9) + box(12, 51, 46, 9) + box(76, 51, 30, 9) +
    rules(16, 13.5, [18], 4) + rules(16, 34.5, [22], 4) + rules(16, 55.5, [14], 4) +
    line("M44 18v12M44 39v12M58 34.5h18M58 55.5h18", "p-amber") + line("M50 30v-12M50 51v-12", "p-ok p-dot-line") +
    drum(26, 67.5, 22, 4) + line("M37 60v5", "p-amber") + dots([[44, 30], [44, 51], [76, 34.5], [76, 55.5]], "p-dots-l p-amber"),

  "blueprint:cqrs":
    box(45, 5, 30, 10, "p-paper", 5) + line("M52 15C52 24 27 20 27 29", "p-amber") + line("M93 32C93 21 68 25 68 15", "p-blue") +
    drum(11, 33, 32, 32) + dots(seats(17, 42, 7, 7), "p-dots p-line") + dots([[27.2, 52.2]], "p-dots-l p-amber") +
    drum(69, 33, 44, 32, "p-paper p-blue") +
    rules(75, 42, [8, 8, 8, 8, 8, 8], 4.2, "p-line") + rules(87, 42, [12, 12, 12, 12, 12, 12], 4.2, "p-line") + rules(103, 42, [5, 5, 5, 5, 5, 5], 4.2, "p-blue") +
    line("M43 54h26", "p-violet p-dash") + dots([[56, 54]], "p-dots-l p-violet"),

  "blueprint:bounded-contexts":
    box(34, 5, 52, 66, "p-paper p-amber") + rules(39, 11, [16], 4, "p-ink-line") + line("M34 16h52", "p-line") +
    rules(39, 21, [13, 9, 11, 14, 8, 12, 10, 13, 9], 5.6) +
    tiles([[59, 19.5], [59, 25.1], [59, 30.7], [59, 36.3], [66, 53.1], [66, 58.7], [66, 64.3]], 3, 3, "p-solid-amber") +
    tiles([[66, 19.5], [66, 36.3], [59, 58.7], [73, 25.1], [80, 30.7]], 3, 3, "p-seg p-seg-blue") + tiles([[73, 41.9], [73, 47.5]], 3, 3, "p-grey") +
    box(5, 14, 20, 11) + box(5, 44, 20, 11) + box(95, 14, 20, 11) + box(95, 44, 20, 11, "p-paper p-dash") +
    line("M25 19.5h9M25 49.5h9M95 19.5h-9M95 49.5h-9", "p-f") + rules(8, 19.5, [10], 4) + rules(8, 49.5, [12], 4) + rules(98, 19.5, [9], 4) + rules(98, 49.5, [12], 4),

  "blueprint:aggregates":
    dots(hall(60, 17, 12, 22), "p-dots p-line") + box(35, 29, 14, 7, "p-amber p-dash", 3) + box(70, 40, 18, 7, "p-blue p-dash", 3) +
    dots([[38.6, 32.4], [42, 32.6], [45.4, 32.8]], "p-dots-l p-amber") + dots([[74, 43.6], [77.6, 43.4], [81.2, 43], [84.6, 42.6]], "p-dots-l p-blue") +
    box(14, 4, 22, 9, "p-paper", 4.5) + box(84, 4, 22, 9, "p-paper", 4.5) + line("M25 13C25 23 41 19 41 29", "p-amber") + line("M95 13C95 28 79 26 79 40", "p-blue"),

  "blueprint:event-sourcing":
    span(4).map((r) => line(span(34).map((i) => `M${8 + i * 3.1} ${15 + r * 9}v-${[2, 5, 3, 6, 2, 4][(i * 7 + r * 5) % 6]}`).join(""), r === 3 ? "p-ink-line" : "p-line")).join("") +
    line("M110.3 42v-7", "p-amber p-thick") + line("M110.3 46v5H60v5", "p-f") + line("M57.5 53.5L60 56l2.5-2.5", "p-f") +
    span(12).map((i) => box(12 + i * 8.1, 59, 6.4, 9, i === 6 ? "p-bar-amber" : i % 3 === 1 ? "p-paper" : "p-grey")).join(""),

  "blueprint:persisting-aggregates":
    box(5, 6, 42, 64, "p-amber p-dash", 3) + box(10, 11, 32, 14, "p-paper p-amber") + rules(14, 16, [14, 20], 4.5) +
    [30, 43, 56].map((y) => box(10, y, 14, 9) + box(28, y, 14, 9, "p-paper", 4)).join("") + rules(13, 34.5, [7], 4) + rules(13, 47.5, [8], 4) + rules(13, 60.5, [6], 4) +
    [[18, 15], [34.5, 38], [47.5, 44], [60.5, 60]].map(([a, b]) => line(`M42 ${a}C56 ${a} 58 ${b} 72 ${b}`, "p-f")).join("") +
    [[8, 5, 1], [31, 5, 2], [54, 4, 3]].map(([y = 0, rows = 0, lit = 0]) => box(72, y, 43, rows * 3.6 + 1) + line(`M72 ${y + 4}h43M86 ${y}v${rows * 3.6 + 1}M101 ${y}v${rows * 3.6 + 1}`) + rules(75, y + 7, Array.from({ length: rows - 2 }, () => 8), 3.6) + line(`M89 ${y + 7 + ((lit - 1) % (rows - 2)) * 3.6}h9`, "p-amber")).join(""),

  "blueprint:outbox":
    drum(7, 9, 34, 36) + rules(12, 17, [22, 22, 22], 4) + rules(12, 29, [22], 4, "p-amber") + box(11, 34, 26, 8, "p-bar-violet") + dots([[16, 38], [21, 38], [26, 38]], "p-dots-l p-violet") +
    line("M37 38h14", "p-violet p-dash") + box(51, 31, 24, 14) + span(4).map((i) => box(54 + i * 4.9, 34.5, 3.2, 7, i < 3 ? "p-bar-violet" : "p-grey", 0)).join("") +
    line("M75 38h8", "p-violet p-dash") + drum(83, 9, 30, 36) + rules(88, 17, [20, 20, 20], 4) + rules(88, 34, [20], 4, "p-ok") +
    strip(4, 54, 5.5) + poly([[10, 54], [28, 59.5], [40, 54]], "p-amber") + poly([[40, 59.5], [66, 65], [88, 70.5], [106, 65]], "p-violet p-dash") + dots([[10, 54], [28, 59.5]], "p-dots-l p-amber") + dots([[66, 65], [88, 70.5]], "p-dots-l p-violet"),

  "blueprint:sagas":
    line("M20 11h80", "p-amber") + [20, 47, 73, 100].map((x, i) => disc(x, 11, 3.4, i < 2 ? "p-solid-amber" : i === 2 ? "p-paper p-err" : "p-paper p-dash")).join("") + line("M71.4 9.4l3.2 3.2M74.6 9.4l-3.2 3.2", "p-err") +
    [8, 35, 61, 88].map((x, i) => box(x, 21, 24, 17, i === 3 ? "p-paper p-faint p-dash" : "p-paper") + rules(x + 4, 27, i === 3 ? [] : [12, 16], 5)).join("") + line("M20 14.5v6.5M47 14.5v6.5M73 14.5v6.5") +
    strip(4, 48, 7.5) + poly([[10, 48], [22, 55.5], [32, 48], [44, 63], [54, 48], [64, 70.5]], "p-amber") + poly([[64, 70.5], [76, 48], [87, 63], [96, 48], [107, 55.5]], "p-err") + line("M62 68.5l4 4M66 68.5l-4 4", "p-err"),

  "blueprint:context-map":
    box(36, 27, 48, 23, "p-bar-amber") + rules(41, 33, [14, 10, 16], 5.5, "p-amber") + rules(62, 33, [17, 17, 17], 5.5) +
    box(5, 5, 28, 15) + box(46, 5, 28, 15, "p-paper p-dash") + box(87, 5, 28, 15, "p-paper p-dash") + box(5, 57, 34, 14) + box(80, 57, 35, 14) + box(97, 31, 18, 15) +
    dots(grid(6, 3, (c, r) => [10 + c * 3.4, 9 + r * 3.4]), "p-dots p-line") + rules(50, 10, [18, 12], 5) + rules(91, 10, [12, 16], 5) + rules(9, 62, [22, 15], 4.5) + rules(84, 62, [16, 24], 4.5) +
    line("M42 27v-3h-23v-4M60 27v-7M78 27v-3h23v-4M48 50v4H22v3M72 50v4h25v3M84 38h13", "p-f") +
    line("M17 22.5l2-2.5l2 2.5zM58 22.5l2-2.5l2 2.5zM99 22.5l2-2.5l2 2.5zM94.5 36l2.5 2l-2.5 2z", "p-solid-f"),

  "blueprint:domain-services":
    box(6, 6, 70, 64) + rules(11, 12, [24], 4, "p-ink-line") + span(8).map((i) => box(11 + i * 7, 17, 5.4, 6.5, i < 6 ? "p-grey" : i === 6 ? "p-bar-amber" : "p-paper p-dash", 0)).join("") + line("M66.6 15v11", "p-ink-line") +
    rules(11, 33, [18, 12, 15], 4.5) + rules(58, 33, [12, 12, 12], 4.5, "p-ink-line") + box(11, 50, 59, 13, "p-bar-amber", 0) + box(52, 50, 18, 13, "p-seg p-seg-blue", 0) + line(span(6).map((i) => `M${52 + i * 3} 63l3-13`).join(""), "p-blue") +
    [6, 23, 40, 57].map((y, i) => box(88, y, 27, 13, i < 2 ? "p-paper p-amber" : "p-paper") + rules(92, y + 4.5, [12, 17], 4)).join("") + line("M76 12.500h12M76 29.500h12M76 46.500h12M76 63.500h12", "p-line"),

  "blueprint:composition":
    [5, 22, 39].map((y, i) => box(6 + i * 4, y, 50, 12) + span(3).map((c) => box(9 + i * 4 + c * 15.4, y + 3, 13.2, 6, (i + c) % 3 === 0 ? "p-bar-amber" : c === 2 && i === 0 ? "p-bar-blue" : "p-paper p-faint", 0)).join("")).join("") + line("M31 17v5M35 34v5", "p-f") + line("M29 19.500l2-2.500l2 2.500zM33 36.500l2-2.500l2 2.500z", "p-solid-f") +
    span(6).map((i) => box(14 + i * 7.4, 58, 6, 11, i < 4 ? "p-bar-amber" : "p-paper p-dash", 0)).join("") +
    box(76, 6, 36, 13, "p-paper p-amber") + rules(80, 12.5, [16], 4) + [28, 42, 56].map((y, i) => line(`M84 ${y + 5}h6`, "p-line") + box(90, y, 22, 10, ["p-bar-amber", "p-bar-blue", "p-bar-violet"][i], 1.5)).join("") + line("M84 19v42"),

  "blueprint:microfrontends":
    box(8, 5, 56, 30) + line("M8 11h56") + rules(12, 8, [14], 4) + line("M27 8h12", "p-blue p-thick") + dots(seats(14, 16, 9, 5, 3.6), "p-dots p-line") + dots([[28.4, 23.2], [32, 23.2]], "p-dots-l p-amber") + rules(50, 17, [9, 6], 4) +
    drum(80, 9, 32, 22) + span(4).map((i) => box(84 + i * 6.4, 17, 4.6, 9, i === 1 ? "p-bar-blue" : "p-grey", 0)).join("") +
    line("M36 35v6h7", "p-blue") + box(8, 41, 104, 6) + line("M43 44h1", "p-blue") + [8, 35, 62, 89].map((x, i) => box(x, 53, 23, 13, i === 1 ? "p-bar-blue" : "p-paper") + rules(x + 4, 57.5, [9, 14], 4)).join("") + line("M19.5 47v6M73.5 47v6M100.5 47v6") + line("M36 41v3h10.500v9", "p-blue"),

  "blueprint:microfrontend-composition":
    box(6, 5, 66, 50) + line("M6 11h66") + rules(10, 8, [20], 4) + box(10, 15, 58, 6, "p-bar-blue") + box(10, 24, 36, 27, "p-bar-amber") + box(49, 24, 19, 27, "p-bar-violet") +
    dots(seats(15, 29, 8, 6, 3.6), "p-dots p-line") + dots([[25.8, 36.2], [29.4, 36.2]], "p-dots-l p-amber") + rules(52, 30, [12, 9, 12, 7], 4.5) +
    [[10, 18, "blue"], [31, 37, "amber"], [52, 45, "violet"]].map(([y, to, c]) => box(92, Number(y), 22, 13, `p-bar-${c}`) + line(`M92 ${Number(y) + 6.5}C82 ${Number(y) + 6.5} 80 ${to} 68 ${to}`, `p-${c}`)).join("") + drum(24, 63, 30, 7) + line("M39 55v5", "p-line"),

  "blueprint:microfrontend-dependencies":
    [6, 44, 82].map((x, i) => box(x, 6, 32, 24, i === 1 ? "p-paper p-amber" : "p-paper") + rules(x + 4, 12, [16, 22, 13], 5) + line(`M${x + 16} 30v9`) + line(`M${x + 14} 36.500l2 2.500l2-2.5`) + box(x, 41, 32, 13) + tiles(span(9).map((k): Point => [x + 3 + k * 2.95, 45]), 2, 5, i === 1 ? "p-seg p-seg-amber" : "p-seg p-seg-blue")).join("") +
    line("M22 54v5h76v-5M60 54v8", "p-ok p-dash") + box(44, 62, 32, 9, "p-paper p-ok"),

  "blueprint:microfrontend-routing":
    box(6, 5, 108, 11, "p-paper", 5) + rules(13, 10.5, [26], 4) + line("M42 10.500h22", "p-blue p-thick") + rules(67, 10.5, [12], 4, "p-ink-line") + line("M53 16v7", "p-blue") +
    box(18, 23, 72, 24) + box(18, 29, 72, 6, "p-seg p-seg-blue", 0) + rules(23, 26.5, [16, 20, 14, 18], 5.7) + line(span(4).map((i) => `M50 ${26.5 + i * 5.7}h${10 + i * 7}`).join("")) + dots(span(4).map((i): Point => [62 + i * 7, 26.5 + i * 5.7]), "p-dots p-line") +
    line("M69 32v21", "p-blue") + dots([[69, 32.2]], "p-dots-l p-blue") + [[10, 28], [44, 34], [84, 28]].map(([x = 0, w = 0], i) => box(x, 54, w, 16, i === 1 ? "p-bar-blue" : "p-paper") + rules(x + 4, 59.5, [w * 0.4, w * 0.6], 5)).join(""),
};
