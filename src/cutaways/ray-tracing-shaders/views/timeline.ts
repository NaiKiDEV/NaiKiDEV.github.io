import { hex, type Tone } from "../../shaders/palette.ts";
import type { Box, Sheet } from "../../shaders/sheet.ts";
import { LANES, barsOf, laneOf } from "../layout.ts";
import { ROLE_TONE, shown, type Draw } from "./kit.ts";

const LABEL = 88;

function spanX(d: Draw, b: Box, t: number): number {
  return b.x + LABEL + (t / Math.max(1, d.log?.total ?? 1)) * (b.w - LABEL);
}

export function timeline(sheet: Sheet, d: Draw, b: Box): void {
  const log = d.log;
  const top = b.y + 18;
  const row = Math.min(28, (b.h - 18) / LANES.length);
  const y = (lane: number): number => top + row * lane;
  LANES.forEach((name, i) => {
    sheet.text(name, b.x, y(i) + row / 2 + 4, { tone: i === 1 ? "text" : "muted" });
    const line = sheet.crisp(y(i) + row);
    sheet.line([[b.x, line], [b.x + b.w, line]], { tone: "line" });
  });
  if (!log) return;
  const x = (t: number): number => spanX(d, b, t);
  for (const r of log.rays) {
    if (!shown(d, log.steps[r.first]!)) continue;
    const [from, to] = [x(log.starts[r.first]!), x(log.starts[r.last] ?? log.total)];
    const tone: Tone = ROLE_TONE[r.role];
    const on = r === d.ray;
    sheet.line([[from + 1, top - 3], [to - 2, top - 3]], { tone, width: on ? 2.5 : 1.25, alpha: on ? 1 : 0.7 });
    const text = to - from > sheet.measure(`${r.index + 1} ${r.role}`) + 4 ? `${r.index + 1} ${r.role}` : String(r.index + 1);
    sheet.text(text, from + 1, top - 8, { tone: on ? "text" : "muted" });
  }
  const mid = (lane: number): number => y(lane) + row / 2;
  let before: { lane: number; x: number } | null = null;
  for (const bar of barsOf(log)) {
    const s = log.steps[bar.step]!;
    if (!shown(d, s)) {
      before = null;
      continue;
    }
    const at = x(bar.from);
    if (before && before.lane !== bar.lane) sheet.line([[at, mid(before.lane)], [at, mid(bar.lane)]], { tone: "muted", alpha: 0.55 });
    before = { lane: bar.lane, x: at };
    if (bar.lane === 1) continue;
    const ignored = s.kind === "call" && !s.accepted;
    const box = { x: at, y: y(bar.lane) + row * 0.2, w: Math.max(3, x(bar.to) - at), h: row * 0.6 };
    if (ignored) {
      sheet.block(box, "bg");
      sheet.hatch(box, "coral", 0.9, 4);
      sheet.frame(box, { tone: "coral", width: 1.2 });
    } else sheet.block(box, bar.lane === 0 ? "text" : "sand", bar.lane === 0 ? 0.55 : 0.95);
  }
  const c = sheet.ctx;
  for (const s of log.steps) {
    if (s.kind === "start" || s.kind === "end" || laneOf(s) !== 1 || !shown(d, s)) continue;
    const at = x(log.starts[s.index]!);
    const w = Math.max(1, x(log.starts[s.index + 1] ?? log.total) - at - 0.6);
    const tall = row * (s.kind === "box" ? 0.6 : 0.76);
    c.globalAlpha = s.hit ? 0.95 : 0.4;
    c.fillStyle = hex(s.kind !== "box" ? "sand" : s.instance < 0 ? "blue" : "teal");
    if (s.hit) c.fillRect(at, mid(1) - tall / 2, w, tall);
    else c.fillRect(at, mid(1) - 1, w, 2);
  }
  c.globalAlpha = 1;
  if (d.held || d.step < d.to) {
    const at = sheet.crisp(x(d.clock));
    sheet.line([[at, top - 2], [at, top + row * LANES.length]], { tone: "cyan", width: 1.25 });
  }
}

export function timelineStep(d: Draw, b: Box, x: number, y: number): number | null {
  if (!d.log || x < b.x + LABEL || x > b.x + b.w || y < b.y || y > b.y + b.h) return null;
  const t = ((x - b.x - LABEL) / (b.w - LABEL)) * d.log.total;
  let at = 0;
  while (at + 1 < d.log.starts.length && d.log.starts[at + 1]! <= t) at++;
  return at;
}
