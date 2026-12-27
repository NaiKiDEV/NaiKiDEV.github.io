import { css } from "../../shaders/palette.ts";
import { visibleSide } from "../../shaders/pipeline/pixel.ts";
import type { Box, Sheet } from "../../shaders/sheet.ts";
import { around, coverage, fragmentsAt, helperCounts, quadOf } from "../patch.ts";
import { cornersOf, inset, type Draw } from "./kit.ts";
import { SAMPLE_AT } from "./samples.ts";

export type Mode = "colour" | "coverage" | "fragments" | "samples";

export const LOUPE = 8;

export function paintLoupe(sheet: Sheet, box: Box, d: Draw, mode: Mode): void {
  if (!box.w || !d.pick) return;
  const region = d.read?.loupe?.region ?? around(d.pick, LOUPE, d.plan.target);
  const size = Math.floor(Math.min(box.w / region.w, (box.h - 20) / region.h) * sheet.dpr) / sheet.dpr;
  const all: Box = { x: box.x, y: box.y, w: size * region.w, h: size * region.h };
  const at = (x: number, y: number): [number, number] => [all.x + (x - region.x) * size, all.y + (y - region.y) * size];
  const cell = (x: number, y: number): Box => {
    const [px, py] = at(x, y);
    return { x: px, y: py, w: size, h: size };
  };
  const read = d.read;
  const note = all.y + all.h + 15;
  if (read?.loupe) {
    const r = read.loupe;
    const { cull } = d.scene;
    const { color, width } = read.pipeline.capture;
    const samples = read.loupeSamples;
    const picked = mode === "coverage" && read.shown ? coverage(r, read.shown.triangle, cull, read.offset) : null;
    const helpers = mode === "fragments" ? helperCounts(r, cull, read.offset) : null;
    r.cells.forEach((c, i) => {
      const x = region.x + (i % region.w);
      const y = region.y + Math.floor(i / region.w);
      const b = inset(cell(x, y), 0.5);
      if (mode === "colour") {
        const k = (y * width + x) * 4;
        sheet.paint(`rgb(${color[k]} ${color[k + 1]} ${color[k + 2]})`, b);
      } else if (mode === "samples") {
        if (!samples) return;
        sheet.paint(`rgb(${samples.resolved[i * 4]} ${samples.resolved[i * 4 + 1]} ${samples.resolved[i * 4 + 2]})`, b);
        SAMPLE_AT.forEach(([sx, sy], k) => {
          const px = b.x + sx * b.w;
          const py = b.y + sy * b.h;
          sheet.dot(px, py, size * 0.13 + 0.8, "bg");
          const v = samples.samples.subarray((i * samples.count + k) * 4, (i * samples.count + k) * 4 + 4);
          sheet.ctx.fillStyle = css(v);
          sheet.ctx.beginPath();
          sheet.ctx.arc(px, py, size * 0.13, 0, Math.PI * 2);
          sheet.ctx.fill();
        });
      } else if (mode === "coverage") {
        if (picked?.covered.has(i)) sheet.block(b, "cyan", 0.5);
        else if (c.slots.some((s) => visibleSide(cull, s.front))) sheet.block(b, "text", 0.14);
        if (picked?.helpers.has(i)) sheet.hatch(b, "cyan", d.focus.has("px:helpers") ? 1 : 0.7, 4);
      } else {
        const f = fragmentsAt(c, cull);
        const h = helpers![i]!;
        if (f + h === 0) return;
        sheet.block(b, "text", Math.min(0.5, 0.07 + 0.055 * (f + h)));
        const room = size >= 22;
        if (h && !room) sheet.hatch(b, "text", 0.35, 4);
        sheet.text(h && room ? `${f}+${h}` : String(f), b.x + b.w / 2, b.y + b.h / 2 + 4, { mono: true, align: "center" });
      }
    });
    if (read.shown && mode !== "fragments" && d.live) {
      sheet.clip(all, () => {
        const t = cornersOf(d, read.shown!.triangle).map((c) => at(c[0], c[1]));
        sheet.line(t, { tone: "cyan", width: 1.4 }, true);
      });
    }
  }
  const [ox, oy] = read?.offset ?? [0, 0];
  for (let x = region.x; x <= region.x + region.w; x += 1) {
    const px = sheet.crisp(at(x, 0)[0]);
    if ((x - ox) % 2 === 0) sheet.line([[px, all.y], [px, all.y + all.h]], { tone: "line-strong" });
  }
  for (let y = region.y; y <= region.y + region.h; y += 1) {
    const py = sheet.crisp(at(0, y)[1]);
    if ((y - oy) % 2 === 0) sheet.line([[all.x, py], [all.x + all.w, py]], { tone: "line-strong" });
  }
  if (d.focus.has("px:quad")) {
    const [qx, qy] = quadOf(d.pick[0], d.pick[1], [ox, oy]);
    const b = cell(qx, qy);
    sheet.frame({ x: b.x, y: b.y, w: size * 2, h: size * 2 }, { tone: "text", width: 2 });
  }
  sheet.frame(inset(cell(d.pick[0], d.pick[1]), 1), { tone: "cyan", width: 2 });
  sheet.text(caption(d, mode), all.x, note, { tone: "muted" });
}

function caption(d: Draw, mode: Mode): string {
  if (mode === "coverage") return d.read?.shown ? `Triangle ${d.read.shown.triangle}, helpers hatched` : "No triangle at this pixel";
  if (mode === "fragments") return d.phone ? "Fragments, hatched with helpers" : "Fragments, plus helpers";
  if (mode === "samples") return d.read?.loupeSamples ? "Four samples per pixel" : "";
  const r = d.read?.loupe?.region;
  return r ? `Pixels ${r.x}, ${r.y} to ${r.x + r.w - 1}, ${r.y + r.h - 1}` : "";
}
