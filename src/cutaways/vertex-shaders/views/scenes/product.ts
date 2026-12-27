import { invert, transform, type Mat4 } from "../../../shaders/matrix.ts";
import type { Sheet } from "../../../shaders/sheet.ts";
import type { SpaceId } from "../../spaces.ts";
import type { Draw } from "../kit.ts";
import { coords } from "../marks.ts";

const ROW = 19;
const CELL = 38;
export const PRODUCT = 268;

function number(v: number): string {
  return (Math.abs(v) < 0.005 ? 0 : v).toFixed(2);
}

function column(sheet: Sheet, x: number, y: number, name: string, values: readonly number[], on: boolean, alpha: number): void {
  const w = CELL + 4;
  sheet.text(name, x + w, y - 16, { mono: true, tone: on ? "cyan" : "muted", align: "right", alpha });
  values.forEach((v, i) => sheet.text(number(v), x + w - 4, y + i * ROW + 13, { mono: true, tone: on ? "cyan" : "text", align: "right", alpha }));
  bracket(sheet, x, y, w, values.length, alpha);
}

function bracket(sheet: Sheet, x: number, y: number, w: number, rows: number, alpha: number): void {
  const h = rows * ROW;
  for (const [edge, dir] of [[x - 2, 1], [x + w + 2, -1]] as const) sheet.line([[edge + 4 * dir, y - 2], [edge, y - 2], [edge, y + h], [edge + 4 * dir, y + h]], { tone: "line-strong", alpha });
}

function matrix(sheet: Sheet, x: number, y: number, name: string, m: Mat4, alpha: number): void {
  const w = CELL * 4 + 4;
  sheet.text(name, x, y - 16, { mono: true, tone: "muted", alpha });
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) sheet.text(number(m[c * 4 + r]!), x + (c + 1) * CELL, y + r * ROW + 13, { mono: true, tone: "text", align: "right", alpha });
  bracket(sheet, x, y, w, 4, alpha);
}

export function paintProduct(sheet: Sheet, d: Draw, id: SpaceId, alpha: number): void {
  if (!d.live || d.vertex < 0 || alpha <= 0) return;
  const x = d.canvas.w - PRODUCT + 6;
  const y = d.canvas.h / 2 - ROW * 2 + 8;
  const read = d.read!;
  const at = (space: SpaceId): readonly number[] => coords(space, read, d.vertex);
  const after = x + CELL * 4 + 14;
  const last = d.canvas.w - CELL - 8;
  if (id === "object") {
    column(sheet, last, y, "position", at("object"), true, alpha);
    return;
  }
  if (id === "world" || id === "clip") {
    const m = id === "world" ? d.values.model : d.values.viewProj;
    const input = [...at(id === "world" ? "object" : "world"), 1];
    const out = id === "clip" ? at("clip") : transform(invert(d.values.viewProj), at("clip"));
    matrix(sheet, x, y, id === "world" ? "model" : "view_proj", m, alpha);
    column(sheet, after, y, id === "world" ? "position" : "world", input, false, alpha);
    column(sheet, last, y, id, out, true, alpha);
    return;
  }
  if (id === "ndc") {
    const clip = at("clip");
    column(sheet, x + CELL * 2, y, "clip", clip, false, alpha);
    sheet.text(`/ ${number(clip[3]!)}`, after - 2, y + ROW * 1.5 + 13, { mono: true, tone: "text", alpha });
    column(sheet, last, y, "ndc", at("ndc"), true, alpha);
    return;
  }
  const ndc = at("ndc");
  const px = at("screen");
  const lines = [
    ["x", `(${number(ndc[0]!)} + 1) / 2 * ${d.values.width}`, px[0]!.toFixed(1)],
    ["y", `(1 - ${number(ndc[1]!)}) / 2 * ${d.values.height}`, px[1]!.toFixed(1)],
    ["depth", "z", px[2]!.toFixed(3)],
  ] as const;
  lines.forEach(([name, how, value], i) => {
    const top = y + i * ROW * 1.5 + 6;
    sheet.text(name, x, top, { mono: true, tone: "muted", alpha });
    sheet.text(how, x + 44, top, { mono: true, tone: "text", alpha });
    sheet.text(value, d.canvas.w, top, { mono: true, tone: "cyan", align: "right", alpha });
  });
}
