import type { ResolvedScene } from "../preset.ts";
import { css } from "../palette.ts";
import type { Box, Sheet } from "../sheet.ts";
import { viewDepth, type Step } from "./pixel.ts";

export interface CoreLook {
  readonly shown?: number;
  readonly colors: boolean;
}

export function drawCore(sheet: Sheet, box: Box, steps: readonly Step[], scene: ResolvedScene, look: CoreLook): void {
  const { near, far } = scene.camera;
  const z = steps.map((s) => viewDepth(s.depth, near, far));
  const low = Math.min(...z);
  const high = Math.max(...z);
  const pad = Math.max(0.08, (high - low) * 0.25);
  const right = look.colors ? 46 : 12;
  const left = box.x + 10;
  const width = box.w - right - 20;
  const rows = Math.max(steps.length, 3);
  const top = box.y + 24;
  const gap = Math.min(30, (box.h - 44) / rows);
  const x = (v: number): number => left + ((v - (low - pad)) / Math.max(0.001, high - low + pad * 2)) * width;
  if (width > 56) {
    sheet.text("near", left, box.y + 10, { tone: "muted" });
    sheet.text("far", left + width, box.y + 10, { tone: "muted", align: "right" });
  }
  if (look.colors) sheet.text("stored", box.x + box.w, box.y + 10, { tone: "muted", align: "right" });
  if (!steps.length) {
    sheet.text("No fragment at this pixel", left, top + gap, { tone: "muted" });
    return;
  }
  sheet.line([[left, sheet.crisp(box.y + 16)], [left + width, sheet.crisp(box.y + 16)]], { tone: "line-strong" });
  const shown = look.shown ?? steps.length;
  let wall: number | null = null;
  steps.forEach((s, i) => {
    const y = top + gap * (i + 0.5);
    const k = Math.max(0, Math.min(1, shown - i));
    if (k <= 0) return;
    const at = x(z[i]!);
    const start = left - 6;
    const px = start + (at - start) * k;
    sheet.line([[start, y], [px - 7, y]], { tone: "line-strong", dash: [2, 3] });
    const size = 14;
    const b = { x: px - size / 2, y: y - size / 2, w: size, h: size };
    if (s.output) sheet.paint(css(s.output), b);
    else if (!s.discarded) sheet.block(b, "text", 0.5);
    if (s.discarded) sheet.frame(b, { tone: "coral", width: 1.5, dash: [3, 2] });
    else if (!s.passed && k >= 1) {
      sheet.frame(b, { tone: "coral", width: 1.5 });
      sheet.cross(px, y, size / 2 + 3, { tone: "coral", width: 1.5 });
    } else sheet.frame(b, { tone: "text", alpha: 0.75 });
    if (wall !== null) sheet.line([[wall, y - gap / 2], [wall, y + gap / 2]], { tone: "text", width: 1.5 });
    if (s.passed && scene.depthWrite && k >= 1) {
      if (wall !== null) sheet.line([[wall, y + gap / 2], [at, y + gap / 2]], { tone: "text", width: 1.5 });
      wall = at;
    }
    if (look.colors && k >= 1) {
      const c = { x: box.x + box.w - 24, y: y - 8, w: 24, h: 16 };
      sheet.paint(css(s.after), c);
      sheet.frame(c, { tone: "line-strong" });
      if (s.passed) sheet.line([[px + size / 2 + 4, y], [c.x - 4, y]], { tone: "line-strong" });
    }
  });
  if (wall !== null && !look.colors) {
    const room = sheet.measure("stored depth") + 8;
    const y = top + gap * rows;
    if (wall + room < box.x + box.w) sheet.text("stored depth", wall + 6, y + 3, { tone: "muted" });
    else if (wall - room > box.x) sheet.text("stored depth", wall - 6, y + 3, { tone: "muted", align: "right" });
    else sheet.text("stored depth", box.x, y + 18, { tone: "muted" });
  }
  if (wall !== null) sheet.line([[wall, top + gap * steps.length], [wall, top + gap * rows + 4]], { tone: "text", width: 1.5, dash: [3, 3] });
}
