import { invert, transform, type V4 } from "../../shaders/matrix.ts";
import type { Space } from "../../shaders/pictures.ts";
import type { FrameValues } from "../../shaders/scene.ts";
import type { Box, Sheet } from "../../shaders/sheet.ts";
import { VOLUME_EDGES, eyeClip, placeIn, volume, type Canvas, type SpaceId } from "../spaces.ts";
import { clipOf, screenOf, stored, type VertexRead } from "./read.ts";

export function fixed(values: readonly number[], digits = 2): string {
  return values.map((v) => (Math.abs(v) < 0.5 * 10 ** -digits ? 0 : v).toFixed(digits)).join(", ");
}

export function coords(id: SpaceId, read: VertexRead, i: number): readonly number[] {
  if (id === "object") return stored(read, i, 0, 3);
  const clip = clipOf(read, i);
  if (id === "clip") return clip;
  if (id === "ndc") return [clip[0] / clip[3], clip[1] / clip[3], clip[2] / clip[3]];
  if (id === "screen") return screenOf(read, i);
  const world = transform(invert(read.values.viewProj), clip);
  return [world[0] / world[3], world[1] / world[3], world[2] / world[3]];
}

export function coordText(id: SpaceId, read: VertexRead, i: number): string {
  const c = coords(id, read, i);
  return id === "screen" ? `${fixed(c.slice(0, 2), 1)}, ${fixed(c.slice(2))}` : fixed(c);
}

export type Spot = (clip: V4) => readonly number[];

export function spotIn(a: Space, canvas: Canvas, b: Space | null = null, t = 0): Spot {
  return (clip) => {
    const p = placeIn(a, canvas, [], clip);
    if (!b || t <= 0) return p;
    const q = placeIn(b, canvas, [], clip);
    return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2]];
  };
}

export function volumeLines(sheet: Sheet, values: FrameValues, spot: Spot, alpha: number, eye: number): void {
  if (alpha <= 0) return;
  const corners = volume(values).map(spot);
  VOLUME_EDGES.forEach(([a, b], i) => {
    const p = corners[a]!;
    const q = corners[b]!;
    sheet.line([[p[0]!, p[1]!], [q[0]!, q[1]!]], { tone: "blue", alpha: alpha * (i < 4 ? 0.85 : 0.45) });
  });
  if (eye <= 0) return;
  const from = spot(eyeClip(values));
  for (let i = 0; i < 4; i++) sheet.line([[from[0]!, from[1]!], [corners[i]![0]!, corners[i]![1]!]], { tone: "blue", alpha: alpha * eye * 0.5, dash: [2, 3] });
  sheet.dot(from[0]!, from[1]!, 3, "blue", alpha * eye);
}

export function caption(sheet: Sheet, x: number, y: number, name: string, note = "", alpha = 1): void {
  sheet.text(name, x, y, { size: 12.5, tone: "text", alpha });
  if (note) sheet.text(note, x, y + 15, { size: 11, tone: "muted", alpha });
}

export function tag(sheet: Sheet, x: number, y: number, text: string, bounds: Box, alpha = 1): void {
  const w = sheet.measure(text, 11, true);
  const right = x + 10 + w < bounds.x + bounds.w;
  const top = y - 9 > bounds.y + 8;
  sheet.text(text, right ? x + 9 : x - 9, top ? y - 7 : y + 17, { mono: true, tone: "cyan", align: right ? "left" : "right", back: true, alpha });
}
