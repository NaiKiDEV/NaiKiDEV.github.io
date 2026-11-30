
import { BoxGeometry, Group } from "three";
import { paneTiles, TILE_DEPTH, TILE_GAP, type Pane } from "../../scene/kit";
import type { CustomBuild, Kit, PieceShape } from "../../scene/types";
import { circleXY, dashedRectXY, hatchXY, hline, liveLines, polyXY, rectXY, seeded, wordsXY } from "./draw";
import { BROWSER_TILE, LAYOUT } from "./layout";

const W = 5.6;
const H = 3.0;
const D = 0.3;
const FOOT = 0.1;
const BAR = 0.26;
const FRAME_TONE = 0.07;
const PANE_TONE = 0.17;
const STRIP_TONE = 0.3;
const STRIP = 0.18;
const PAD = 0.1;
const ROW = 0.125;
const TAB_W = 0.82;
const CAPACITY = 1600;
const FACE = TILE_DEPTH / 2;

type PaneKind = "terminal" | "http" | "boards" | "database";
const PANES: readonly PaneKind[] = ["terminal", "http", "boards", "database"];
const TABS: readonly (readonly [string, string])[] = [
  ["terminal", "notes"],
  ["http", "browser"],
  ["boards", "whiteboard"],
  ["db", "mock server"],
];

export const panelsView = { browser: false };

interface Box {
  x0: number;
  x1: number;
  top: number;
  bottom: number;
}

function contentBox(w: number, h: number): Box {
  return { x0: -w / 2 + PAD, x1: w / 2 - PAD, top: h / 2 - STRIP - PAD * 0.8, bottom: -h / 2 + PAD };
}


const TERMINAL_ROWS = ["prompt", "out", "out", "out", "prompt", "out", "out", "out", "out"] as const;

function terminalGlyph(b: Box, z: number): number[] {
  const out: number[] = [];
  const c = ROW * 0.26;
  const rows = Math.max(1, Math.floor((b.top - b.bottom) / ROW) + 1);
  const room = b.x1 - b.x0;
  for (let i = 0; i < rows; i++) {
    const y = b.top - ROW * i;
    const rand = seeded(7 + i * 131);
    const kind = i === rows - 1 ? "cursor" : TERMINAL_ROWS[i % TERMINAL_ROWS.length];
    if (kind === "out") {
      out.push(...wordsXY(b.x0, Math.min(room, 0.5 + rand() * 1.9), y, z, rand));
      continue;
    }
    out.push(...polyXY([b.x0, y + c, b.x0 + 0.035, y, b.x0, y - c], z));
    if (kind === "prompt") out.push(...wordsXY(b.x0 + 0.08, Math.min(room - 0.08, 0.35 + rand() * 0.55), y, z, rand));
    else out.push(...hatchXY(b.x0 + 0.08, y - c, b.x0 + 0.125, y + c, z, 5));
  }
  return out;
}

function brace(x: number, yTop: number, yBottom: number, w: number, z: number, open: boolean): number[] {
  const ym = (yTop + yBottom) / 2;
  const s = Math.min(0.045, (yTop - yBottom) * 0.12);
  const [tip, mid, waist] = open ? [x + w, x + w / 2, x] : [x, x + w / 2, x + w];
  return polyXY([tip, yTop, mid, yTop - s, mid, ym + s, waist, ym, mid, ym - s, mid, yBottom + s, tip, yBottom], z);
}

const JSON_INDENT = [0.1, 0.1, 0.22, 0.22, 0.1, 0.22, 0.22, 0.1];

function httpGlyph(b: Box, z: number): number[] {
  const bar = 0.15;
  const [method, send] = [0.3, 0.32];
  const urlX0 = b.x0 + method + 0.05;
  const urlX1 = b.x1 - send - 0.05;
  const out: number[] = [
    ...rectXY(b.x0, b.top - bar, b.x0 + method, b.top, z),
    ...hline(b.x0 + 0.06, b.x0 + method - 0.06, b.top - bar / 2, z),
    ...rectXY(urlX0, b.top - bar, urlX1, b.top, z),
    ...wordsXY(urlX0 + 0.05, Math.max(Math.min(urlX1 - urlX0 - 0.1, 1.3), 0.02), b.top - bar / 2, z, seeded(23), 0.014),
    ...rectXY(b.x1 - send, b.top - bar, b.x1, b.top, z),
    ...polyXY([b.x1 - send / 2 - 0.03, b.top - bar / 2 + 0.035, b.x1 - send / 2 + 0.04, b.top - bar / 2, b.x1 - send / 2 - 0.03, b.top - bar / 2 - 0.035], z, true),
  ];
  const top = b.top - bar - 0.08;
  out.push(...brace(b.x0, top, b.bottom, 0.05, z, true), ...brace(b.x1 - 0.05, top, b.bottom, 0.05, z, false));
  for (let i = 0; ; i++) {
    const y = top - 0.07 - ROW * i;
    if (y < b.bottom + 0.05) break;
    const rand = seeded(29 + i * 53);
    const x = b.x0 + JSON_INDENT[i % JSON_INDENT.length];
    const key = 0.12 + rand() * 0.12;
    const room = b.x1 - 0.12 - (x + key + 0.06);
    out.push(...hline(x, x + key, y, z));
    if (room > 0.05) out.push(...wordsXY(x + key + 0.06, Math.min(room, 0.25 + rand() * 0.8), y, z, rand));
  }
  return out;
}

const CARDS = [3, 2, 4, 1, 3, 2];

function boardsGlyph(b: Box, z: number): number[] {
  const gap = 0.08;
  const room = b.x1 - b.x0;
  const cols = Math.min(Math.max(Math.floor((room + gap) / (0.52 + gap)), 1), CARDS.length);
  const colW = (room - gap * (cols - 1)) / cols;
  const card = { h: 0.2, gap: 0.05 };
  const fit = Math.max(Math.floor((b.top - 0.08 - b.bottom + card.gap) / (card.h + card.gap)), 0);
  const out: number[] = [];
  for (let c = 0; c < cols; c++) {
    const rand = seeded(41 + c * 17);
    const cx = b.x0 + c * (colW + gap);
    out.push(...hline(cx, cx + Math.min(colW * 0.7, 0.16 + rand() * 0.25), b.top, z));
    for (let k = 0; k < Math.min(CARDS[c], fit); k++) {
      const yt = b.top - 0.08 - k * (card.h + card.gap);
      out.push(...rectXY(cx, yt - card.h, cx + colW, yt, z));
      out.push(...hline(cx + 0.045, cx + 0.045 + Math.min(colW - 0.09, 0.18 + rand() * 0.32), yt - 0.065, z));
      out.push(...hline(cx + 0.045, cx + 0.045 + Math.min(colW - 0.09, 0.1 + rand() * 0.2), yt - 0.135, z));
    }
  }
  return out;
}

const DB_COLUMNS = [0.34, 0.78, 0.56, 0.86, 0.62, 0.72, 0.5];

function databaseGlyph(b: Box, z: number): number[] {
  const header = ROW * 1.2;
  const rowH = ROW * 1.1;
  const rows = Math.max(Math.floor((b.top - b.bottom - header) / rowH), 0);
  const bottom = b.top - header - rows * rowH;
  const edges = [b.x0];
  for (const w of DB_COLUMNS) {
    const x = edges[edges.length - 1] + w;
    if (x > b.x1 - 0.3) break;
    edges.push(x);
  }
  edges.push(b.x1);
  const out: number[] = [...rectXY(b.x0, bottom, b.x1, b.top, z)];
  out.push(...hline(b.x0, b.x1, b.top - header, z), ...hline(b.x0, b.x1, b.top - header - 0.018, z));
  for (let r = 1; r < rows; r++) out.push(...hline(b.x0, b.x1, b.top - header - rowH * r, z));
  for (let c = 1; c < edges.length - 1; c++) out.push(edges[c], bottom, z, edges[c], b.top, z);
  for (let r = 0; r <= rows; r++) {
    const y = r === 0 ? b.top - header / 2 : b.top - header - rowH * (r - 0.5);
    for (let c = 0; c < edges.length - 1; c++) {
      const rand = seeded(59 + r * 31 + c * 7);
      const room = edges[c + 1] - edges[c] - 0.08;
      out.push(...hline(edges[c] + 0.04, edges[c] + 0.04 + Math.min(room, r === 0 ? 0.3 : 0.1 + rand() * 0.42), y, z));
    }
  }
  return out;
}

const GLYPHS: Record<PaneKind, (b: Box, z: number) => number[]> = {
  terminal: terminalGlyph,
  http: httpGlyph,
  boards: boardsGlyph,
  database: databaseGlyph,
};

function browserGlyph(b: Box, z: number): number[] {
  const bar = 0.15;
  const top = b.top - bar - 0.07;
  const t = 0.09;
  const out = [
    ...polyXY([b.x0 + 0.05, b.top - 0.035, b.x0 + 0.015, b.top - bar / 2, b.x0 + 0.05, b.top - bar + 0.035], z),
    ...polyXY([b.x0 + 0.12, b.top - 0.035, b.x0 + 0.155, b.top - bar / 2, b.x0 + 0.12, b.top - bar + 0.035], z),
    ...rectXY(b.x0 + 0.22, b.top - bar, b.x1, b.top, z),
    ...hline(b.x0 + 0.27, b.x0 + 0.27 + Math.max(Math.min(b.x1 - b.x0 - 0.45, 1.1), 0.02), b.top - bar / 2, z),
  ];
  for (const [x, y, sx, sy] of [[b.x0, top, 1, -1], [b.x1, top, -1, -1], [b.x0, b.bottom, 1, 1], [b.x1, b.bottom, -1, 1]] as const) {
    out.push(x, y, z, x + sx * t, y, z, x, y, z, x, y + sy * t, z);
  }
  out.push(...dashedRectXY(b.x0 + 0.04, b.bottom + 0.04, b.x1 - 0.04, top - 0.04, z));
  return out;
}

function tabSpans(w: number): { a: readonly [number, number]; b: readonly [number, number] } {
  const tab = Math.min(TAB_W, (w - 0.12) / 2);
  const x = -w / 2 + 0.05;
  return { a: [x, x + tab], b: [x + tab + 0.02, x + tab * 2 + 0.02] };
}

function tabStrip(w: number, h: number, open: 0 | 1, z: number, rand: () => number): number[] {
  const y0 = h / 2 - STRIP + 0.03;
  const y1 = h / 2 - 0.025;
  const ym = (y0 + y1) / 2;
  const spans = tabSpans(w);
  const out: number[] = [];
  [spans.a, spans.b].forEach(([xa, xb], i) => {
    const words = hline(xa + 0.07, xa + 0.07 + Math.min(xb - xa - 0.14, 0.2 + rand() * 0.25), ym, z);
    if (i === open) out.push(...polyXY([xa, y0, xa, y1, xb, y1, xb, y0], z), ...words);
    else out.push(...words, xb, y0 + 0.025, z, xb, y1 - 0.025, z);
  });
  return out;
}

function pane(kit: Kit, kind: PaneKind, index: number): Pane {
  const holder = new Group();
  const overlay = new Group();
  kit.group.add(holder, overlay);
  holder.add(kit.solid(new BoxGeometry(1, 1, TILE_DEPTH), { tone: PANE_TONE, castShadow: false }));
  const strip = kit.solid(new BoxGeometry(1, STRIP, 0.03).translate(0, -STRIP / 2, FACE + 0.015), { tone: STRIP_TONE, castShadow: false });
  const tabs = liveLines(kit, 24, { opacity: 0.75 });
  const glyph = liveLines(kit, CAPACITY, { opacity: 1 });
  overlay.add(strip, tabs.object, glyph.object);
  const isBrowser = index === BROWSER_TILE;
  let size = { w: 1, h: 1 };
  let browser = false;

  function draw(): void {
    const { w, h } = size;
    const box = contentBox(w, h);
    tabs.set(tabStrip(w, h, browser ? 1 : 0, FACE + 0.032, seeded(index + 3)));
    glyph.set(browser ? browserGlyph(box, FACE + 0.004) : GLYPHS[kind](box, FACE + 0.004));
  }
  if (isBrowser) {
    kit.animate(() => {
      if (panelsView.browser === browser) return;
      browser = panelsView.browser;
      draw();
    });
  }
  return {
    holder,
    overlay,
    layout(w, h) {
      size = { w, h };
      strip.scale.x = w;
      strip.position.y = h / 2;
      draw();
    },
  };
}

function build(kit: Kit): CustomBuild {
  kit.box([W - 0.6, FOOT, 0.9], { tone: 0.28 });
  kit.box([W, H, D], { at: [0, FOOT, 0], tone: FRAME_TONE });
  const barY = FOOT + H - 0.07 - BAR;
  const barZ = D / 2 + 0.05;
  kit.box([W - 0.14, BAR, 0.05], { at: [0, barY, D / 2 + 0.025], tone: 0.24, castShadow: false });
  const cy = barY + BAR / 2;
  const chrome: number[] = [];
  for (let i = 0; i < 3; i++) chrome.push(...circleXY(-W / 2 + 0.24 + i * 0.17, cy, 0.05, barZ + 0.002, 14));
  chrome.push(...hline(-0.45, 0.45, cy, barZ + 0.002));
  kit.lines(chrome, { opacity: 0.8, dash: 0 });

  const y0 = FOOT + 0.1;
  const area = { w: W - 0.24, h: barY - 0.05 - y0, y: y0, z: D / 2 + TILE_DEPTH / 2 };
  const tiles = paneTiles(kit, area, LAYOUT, (i) => pane(kit, PANES[i] ?? "terminal", i));

  LAYOUT.forEach((rect, i) => {
    const w = rect.w * area.w - TILE_GAP;
    const left = (rect.x + rect.w / 2 - 0.5) * area.w - w / 2;
    const top = area.y + (rect.y + rect.h) * area.h - TILE_GAP / 2;
    const spans = tabSpans(w);
    const z = area.z + FACE + 0.04;
    TABS[i]?.forEach((name, k) => {
      const [xa, xb] = k === 0 ? spans.a : spans.b;
      kit.inside(name, [left + w / 2 + (xa + xb) / 2, top - STRIP / 2, z]);
    });
  });
  return { top: FOOT + H, tiles };
}

export const panelsShape: PieceShape = { kind: "custom", build };
