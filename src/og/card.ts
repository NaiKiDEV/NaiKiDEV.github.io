import fs from "node:fs";
import path from "node:path";
import satori from "satori";
import { Resvg } from "@resvg/resvg-js";
import { experimental_AstroContainer as AstroContainer } from "astro/container";
import type { AstroComponentFactory } from "astro/runtime/server/index.js";
import Preview from "../components/library/Preview.astro";
import FormatMark from "../components/library/FormatMark.astro";
import { FORMATS, type Entry, type FormatId } from "../lib/library";
import { SITE } from "../data/site";

const W = 1200;
const H = 630;

const C = {
  scrim: "#121416",
  line: "#2a2e33",
  strong: "#464c53",
  text: "#ece8df",
  muted: "#9da1a6",
  accent: "#ffb23e",
  ok: "#8fd19e",
  error: "#f28b82",
  blue: "#9ecbff",
  teal: "#7fd1c7",
  violet: "#c3b2f2",
  rose: "#eaa6d4",
  lime: "#d3df8d",
  coral: "#f5a088",
  sand: "#d8c3a0",
  cyan: "#4fd0ea",
  orchid: "#d59cf0",
};

const FORMAT_COLOR: Record<FormatId, string> = {
  post: C.accent,
  lesson: C.teal,
  blueprint: C.lime,
  guide: C.coral,
  reading: C.text,
  sheet: C.ok,
  grow: C.rose,
  system: C.blue,
  tradeoff: C.violet,
  tool: C.sand,
  cutaway: C.cyan,
  glossary: C.orchid,
};

const BIO = "Senior software engineer in Kaunas, Lithuania. Most of my time goes into deciding where the boundaries in a system should go.";

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function over(hex: string, pct: number, base = C.scrim): string {
  const a = rgb(hex);
  const b = rgb(base);
  const m = a.map((v, i) => Math.round((v * pct + (b[i] ?? 0) * (100 - pct)) / 100));
  return `rgb(${m.join(",")})`;
}

function alpha(hex: string, a: number): string {
  return `rgba(${rgb(hex).join(",")},${a})`;
}

type Props = Record<string, string>;

function previewRules(f: string, sw: number): [string, Props][] {
  return [
    ["p-paper", { fill: C.scrim, stroke: C.strong }],
    ["p-line", { stroke: C.strong }],
    ["p-ink-line", { stroke: C.text }],
    ["p-f", { stroke: f }],
    ["p-ok", { stroke: C.ok }],
    ["p-err", { stroke: C.error }],
    ["p-amber", { stroke: C.accent }],
    ["p-blue", { stroke: C.blue }],
    ["p-teal", { stroke: C.teal }],
    ["p-violet", { stroke: C.violet }],
    ["p-rose", { stroke: C.rose }],
    ["p-wash", { fill: over(f, 22) }],
    ["p-wash-amber", { fill: over(C.accent, 22) }],
    ["p-faint", { opacity: "0.45" }],
    ["p-dash", { "stroke-dasharray": "2.4 1.6" }],
    ["p-dot-line", { "stroke-dasharray": "1.2 2" }],
    ["p-thick", { "stroke-width": String(sw * 2) }],
    ["p-bar", { fill: alpha(f, 0.24), stroke: f }],
    ["p-bar-blue", { fill: alpha(C.blue, 0.24), stroke: C.blue }],
    ["p-bar-violet", { fill: alpha(C.violet, 0.24), stroke: C.violet }],
    ["p-bar-amber", { fill: alpha(C.accent, 0.24), stroke: C.accent }],
    ["p-seg", { stroke: "none" }],
    ["p-seg-ok", { fill: alpha(C.ok, 0.34) }],
    ["p-seg-amber", { fill: alpha(C.accent, 0.34) }],
    ["p-seg-blue", { fill: alpha(C.blue, 0.34) }],
    ["p-seg-violet", { fill: alpha(C.violet, 0.34) }],
    ["p-seg-err", { fill: alpha(C.error, 0.34) }],
    ["p-stipple", { fill: "rgba(236,232,223,0.04)", stroke: "none" }],
    ["p-dot-f", { fill: f, stroke: "none" }],
    ["p-dot-muted", { fill: C.strong, stroke: "none" }],
    ["p-dot-amber", { fill: C.accent, stroke: "none" }],
    ["p-dot-teal", { fill: C.teal, stroke: "none" }],
    ["p-dot-violet", { fill: C.violet, stroke: "none" }],
    ["p-dot-rose", { fill: C.rose, stroke: "none" }],
    ["p-ink", { fill: C.text, stroke: "none", opacity: "0.85" }],
    ["p-dots", { "stroke-width": "1.4" }],
    ["p-dots-s", { "stroke-width": "1" }],
    ["p-dots-l", { "stroke-width": "2.5" }],
    ["p-soft", { opacity: "0.7" }],
    ["p-rust", { stroke: "#d98f74" }],
    ["p-ring", { "stroke-width": "5.4" }],
    ["p-band", { fill: over(C.accent, 7), stroke: alpha(C.accent, 0.4) }],
    ["p-bar-teal", { fill: alpha(C.teal, 0.24), stroke: C.teal }],
    ["p-bar-err", { fill: alpha(C.error, 0.2), stroke: C.error }],
    ["p-lane-teal", { fill: alpha(C.teal, 0.22) }],
    ["p-lane-violet", { fill: alpha(C.violet, 0.22) }],
    ["p-lane-rose", { fill: alpha(C.rose, 0.22) }],
    ["p-solid-amber", { fill: C.accent }],
    ["p-solid-f", { fill: f }],
    ["p-solid-ink", { fill: C.text }],
    ["p-grey", { fill: alpha(C.text, 0.13) }],
    ["p-grey-solid", { fill: "#7d8288" }],
    ["p-ground", { fill: alpha(C.text, 0.07), stroke: C.strong }],
    ["p-slab", { fill: "#24272b" }],
    ["p-sand", { fill: "#c9b48c" }],
    ["p-slate", { fill: "#46505f" }],
    ["p-card", { fill: "#f1ece3" }],
    ["p-card-line", { stroke: "rgba(40,34,28,0.38)" }],
    ["p-card-ink", { stroke: "#28221c" }],
    ["p-card-box", { fill: "#ffffff", stroke: "rgba(40,34,28,0.34)" }],
    ["p-card-fill", { fill: "rgba(40,34,28,0.13)" }],
    ["p-red", { fill: "#b42a24" }],
    ["p-gold", { fill: "#d9a03c" }],
    ["mark-paper", { fill: alpha(C.scrim, 0.85) }],
    ["mark-rail", { stroke: alpha(f, 0.4) }],
    ["mark-fill", { fill: alpha(f, 0.3) }],
  ];
}

function inline(svg: string, f: string, width: number, height: number, sw: number, stroke = f): string {
  const rules = previewRules(f, sw);
  const names = new Set(rules.map(([name]) => name));
  const body = svg.replace(/<(path|rect|circle|ellipse|g|line|polyline|polygon)\b([^>]*?)(\/?)>/g, (_m, tag: string, attrs: string, close: string) => {
    const cls = /class="([^"]*)"/.exec(attrs)?.[1]?.split(/\s+/) ?? [];
    const unknown = cls.find((name) => name.startsWith("p-") && !names.has(name));
    if (unknown) throw new Error(`Preview class ${unknown} has no rule in src/og/card.ts`);
    const props: Props = {};
    for (const [name, p] of rules) if (cls.includes(name)) Object.assign(props, p);
    const rest = attrs.replace(/\s*class="[^"]*"/, "").replace(/\s*data-astro-[\w-]+(="[^"]*")?/g, "");
    const extra = Object.entries(props)
      .map(([k, v]) => ` ${k}="${v}"`)
      .join("");
    return `<${tag}${rest}${extra}${close}>`;
  });
  return body.replace(/<svg\b([^>]*)>/, (_m, attrs: string) => {
    const box = /viewBox="([^"]*)"/.exec(attrs)?.[1] ?? `0 0 ${width} ${height}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" width="${width}" height="${height}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">`;
  });
}

function dataUri(svg: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
}

function crosses(skip: { x0: number; x1: number; y0: number; y1: number }): string {
  const parts: string[] = [];
  for (let x = 60; x < W; x += 120) {
    for (let y = 60; y < H; y += 120) {
      if (x > skip.x0 && x < skip.x1 && y > skip.y0 && y < skip.y1) continue;
      parts.push(`M${x - 4.5} ${y}h9M${x} ${y - 4.5}v9`);
    }
  }
  return dataUri(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><path d="${parts.join("")}" stroke="${C.text}" stroke-opacity="0.13" stroke-width="1"/></svg>`);
}

let fonts: { name: string; data: Buffer; weight: 400 | 600; style: "normal" }[] | null = null;

function loadFonts() {
  if (fonts) return fonts;
  const dir = path.join(process.cwd(), "node_modules/@fontsource/ibm-plex-sans/files");
  const file = (subset: string, weight: 400 | 600) => ({
    name: subset === "latin" ? "Plex" : "PlexExt",
    data: fs.readFileSync(path.join(dir, `ibm-plex-sans-${subset}-${weight}-normal.woff`)),
    weight,
    style: "normal" as const,
  });
  fonts = [file("latin", 400), file("latin", 600), file("latin-ext", 400), file("latin-ext", 600)];
  return fonts;
}

let container: AstroContainer | null = null;

async function render(component: AstroComponentFactory, props: Record<string, unknown>): Promise<string> {
  container ??= await AstroContainer.create();
  const html = await container.renderToString(component, { props });
  return /<svg[\s\S]*<\/svg>/.exec(html)?.[0] ?? "";
}

type Node = { type: string; props: Record<string, unknown> };

function el(type: string, style: Record<string, unknown>, children?: unknown, extra: Record<string, unknown> = {}): Node {
  return { type, props: { style, children, ...extra } };
}

function img(src: string, width: number, height: number, style: Record<string, unknown> = {}): Node {
  return { type: "img", props: { src, width, height, style } };
}

function titleSize(title: string): number {
  if (title.length <= 24) return 64;
  if (title.length <= 44) return 54;
  return 46;
}

async function entryCard(entry: Entry): Promise<Node> {
  const f = FORMAT_COLOR[entry.format];
  const label = FORMATS.find((x) => x.id === entry.format)?.label ?? "";
  const art = await render(Preview, { entry: entry.key, format: entry.format });
  const known = art.includes("preview-art");
  const artSvg = known ? inline(art, f, 372, 236, 0.6, "none") : inline(art, f, 168, 120, 0.5);
  const mark = inline(await render(FormatMark, { format: entry.format, size: "medium" }), f, 56, 40, 1.4);
  return el(
    "div",
    { width: W, height: H, display: "flex", position: "relative", backgroundColor: C.scrim, fontFamily: "Plex, PlexExt", color: C.text },
    [
      el("div", { position: "absolute", left: 0, top: 0, width: W, height: H, backgroundImage: "radial-gradient(ellipse 60% 70% at 30% 35%, rgba(255,214,160,0.07), rgba(255,214,160,0) 70%)" }),
      img(crosses({ x0: 0, x1: 720, y0: 120, y1: 600 }), W, H, { position: "absolute", left: 0, top: 0 }),
      el("div", { position: "absolute", left: 72, top: 58, fontSize: 26, fontWeight: 600, letterSpacing: -0.5 }, SITE.name),
      el(
        "div",
        { position: "absolute", left: 72, top: 150, width: 610, display: "flex", flexDirection: "column" },
        [
          el("div", { display: "flex", alignItems: "center", gap: 14, color: f, fontSize: 22 }, [img(dataUri(mark), 56, 40), el("div", {}, label)]),
          el("div", { marginTop: 26, fontSize: titleSize(entry.title), fontWeight: 600, lineHeight: 1.06, letterSpacing: -1.6 }, entry.title),
          el("div", { marginTop: 24, fontSize: 24, lineHeight: 1.42, color: C.muted, lineClamp: 4 }, entry.summary),
        ],
      ),
      el(
        "div",
        { position: "absolute", right: 64, top: 150, width: 400, height: 330, display: "flex", alignItems: "center", justifyContent: "center", border: `1px solid ${C.line}`, borderRadius: 6, backgroundColor: "rgba(18,20,22,0.75)" },
        [img(dataUri(artSvg), known ? 372 : 168, known ? 236 : 120)],
      ),
      el("div", { position: "absolute", left: 0, bottom: 0, width: W, height: 6, backgroundColor: f }),
    ],
  );
}

function siteCard(): Node {
  const hub = fs.readFileSync(path.join(process.cwd(), "src/og/hub.jpg")).toString("base64");
  return el(
    "div",
    { width: W, height: H, display: "flex", position: "relative", backgroundColor: C.scrim, fontFamily: "Plex, PlexExt", color: C.text },
    [
      img(`data:image/jpeg;base64,${hub}`, 1344, 706, { position: "absolute", left: 12, top: -76 }),
      el("div", { position: "absolute", left: 0, top: 0, width: 620, height: H, backgroundImage: `linear-gradient(to right, ${C.scrim} 45%, rgba(18,20,22,0))` }),
      el("div", { position: "absolute", left: 72, top: 168, width: 460, display: "flex", flexDirection: "column" }, [
        el("div", { fontSize: 64, fontWeight: 600, lineHeight: 1.05, letterSpacing: -2 }, SITE.name),
        el("div", { marginTop: 26, width: 390, fontSize: 25, lineHeight: 1.42, color: C.muted }, BIO),
      ]),
      el("div", { position: "absolute", left: 0, bottom: 0, width: W, height: 6, backgroundColor: C.accent }),
    ],
  );
}

export async function renderCard(entry: Entry | null): Promise<Buffer> {
  const node = entry ? await entryCard(entry) : siteCard();
  const svg = await satori(node as unknown as Parameters<typeof satori>[0], { width: W, height: H, fonts: loadFonts() });
  return new Resvg(svg, { fitTo: { mode: "width", value: W } }).render().asPng();
}
