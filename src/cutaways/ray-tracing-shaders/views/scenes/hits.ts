import { title } from "../../../shaders/draft.ts";
import { cross, dot, sub, unit, type V3 } from "../../../shaders/matrix.ts";
import { css } from "../../../shaders/palette.ts";
import type { Box, Sheet } from "../../../shaders/sheet.ts";
import type { TracedRay } from "../../trace.ts";
import { CLOSEST_HIT, along, vertex } from "../../walk.ts";
import { ROLE_TONE, fixed, groupRow, instanceName, hitRows, launchRows, rayRows, shaderName, shown, sideSplit, split, stepsOf, whole, type Draw, type Scene } from "../kit.ts";
import { imageFrame, notes, pixelMark, tag, worldBase, worldRays } from "../marks.ts";
import { timeline, timelineStep } from "../timeline.ts";
import { View, place, stretch, type Shot } from "../world.ts";

interface Corner {
  readonly at: V3;
  readonly normal: V3;
  readonly weight: number;
}

function cornersOf(d: Draw, r: TracedRay | null): Corner[] {
  const e = r?.end;
  const inst = e?.hit ? d.model.instances[e.instance] : undefined;
  const blas = inst && d.model.blases[inst.blas];
  if (!e || !inst || blas?.kind !== "triangles") return [];
  const base = place(inst.objectToWorld, [0, 0, 0]);
  return [1 - e.u - e.v, e.u, e.v].map((weight, k) => ({
    at: place(inst.objectToWorld, vertex(d.model, blas.firstTriangle + e.primitive, k)),
    normal: unit(sub(place(inst.objectToWorld, vertex(d.model, blas.firstTriangle + e.primitive, k + 3)), base)),
    weight,
  }));
}

function closeUp(d: Draw): Shot {
  const r = d.ray;
  if (!r?.end?.hit) return { eye: [6.4, 5.8, 7.4], at: [-0.1, 0.5, 1.4], radius: 3.1 };
  const p = along(r, r.end.t);
  const n = r.payload && Math.hypot(...r.payload.normal) > 0.5 ? r.payload.normal : ([0, 1, 0] as V3);
  const back = r.direction.map((v) => -v) as V3;
  const side = unit(cross(back, [0, 1, 0]));
  const small = d.model.blases[d.model.instances[r.end.instance]!.blas]!.primitives > 8;
  const away = unit([0, 1, 2].map((k) => n[k]! * 0.9 + back[k]! * 0.35 + side[k]! * 0.75 + (k === 1 ? 0.3 : 0)) as V3);
  const radius = small ? 0.42 : 1.1;
  return { eye: p.map((v, k) => v + away[k]! * radius * 4) as V3, at: p.map((v, k) => v + n[k]! * radius * 0.3) as V3, radius };
}

function arrow(sheet: Sheet, view: View, from: V3, n: V3, length: number, tone: "sand" | "teal", width: number): void {
  const to = from.map((v, k) => v + n[k]! * length) as V3;
  stretch(sheet, view, from, to, { tone, width });
  const [a, b] = [view.point(from), view.point(to)];
  sheet.head(b[0], b[1], Math.atan2(b[1] - a[1], b[0] - a[0]), 7, tone);
}

function surface(sheet: Sheet, d: Draw, view: View): void {
  const r = d.ray;
  const points = cornersOf(d, r);
  if (!r?.end?.hit) return;
  const p = along(r, r.end.t);
  const length = view.shot.radius * 0.55;
  if (points.length) {
    const flat = points.map((c) => view.point(c.at));
    sheet.fill(flat, "sand", 0.4);
    sheet.line(flat, { tone: "sand", width: 1.6 }, true);
    points.forEach((c, i) => {
      arrow(sheet, view, c.at, facing(c.normal, r), length * 0.75, "teal", 1.3);
      const [x, y] = flat[i]!;
      tag(sheet, x + 6, y + 13, "abc"[i]!, view.box);
    });
  }
  if (r.payload && Math.hypot(...r.payload.normal) > 0.5) arrow(sheet, view, p, r.payload.normal, length, "sand", 2);
}

const facing = (n: V3, r: TracedRay): V3 => (dot(n, r.direction) > 0 ? (n.map((v) => -v) as V3) : n);

function weights(sheet: Sheet, d: Draw, b: Box): void {
  const list = cornersOf(d, d.ray);
  if (!list.length) {
    const e = d.ray?.end;
    sheet.text(e?.hit ? "Custom geometry has a hit kind and no barycentrics" : "Nothing was hit, so there are no attributes", b.x, b.y + 20, { tone: "muted" });
    return;
  }
  const side = Math.min(b.w * 0.62, (b.h - 26) / 0.87);
  const at: readonly (readonly [number, number])[] = [
    [b.x + 12, b.y + 14 + side * 0.87],
    [b.x + 12 + side, b.y + 14 + side * 0.87],
    [b.x + 12 + side / 2, b.y + 14],
  ];
  const p = [0, 1].map((k) => list.reduce((s, c, i) => s + c.weight * at[i]![k]!, 0)) as [number, number];
  list.forEach((c, i) => {
    sheet.fill([p, at[(i + 1) % 3]!, at[(i + 2) % 3]!], "sand", 0.12 + 0.5 * c.weight);
    sheet.line([p, at[i]!], { tone: "sand", width: 1 });
  });
  sheet.line(at, { tone: "sand", width: 1.6 }, true);
  sheet.dot(p[0], p[1], 5, "bg");
  sheet.dot(p[0], p[1], 3.2, "cyan");
  at.forEach(([x, y], i) => sheet.text("abc"[i]!, x + (i === 2 ? 0 : i ? 9 : -9), y + (i === 2 ? -5 : 4), { align: "center" }));
  const x = b.x + side + 40;
  if (b.x + b.w - x < 70) return;
  list.forEach((c, i) => {
    sheet.text("abc"[i]!, x, b.y + 40 + i * 19);
    sheet.text(c.weight.toFixed(2), x + 16, b.y + 40 + i * 19, { mono: true });
    sheet.block({ x: x + 50, y: b.y + 32 + i * 19, w: Math.max(1, (b.x + b.w - x - 50) * c.weight), h: 8 }, "sand", 0.9);
  });
}

const FIELDS = ["shader", "color", "t", "normal", "reflectance", "missed"] as const;

function payloads(sheet: Sheet, d: Draw, b: Box): void {
  const all = d.log?.rays ?? [];
  const rays = d.phone ? all.filter((r) => r === d.ray) : all.slice(0, 4);
  const label = 78;
  const wide = (b.w - label) / (d.phone ? 1 : Math.max(2, rays.length));
  const row = Math.min(20, b.h / (FIELDS.length + 1.2));
  FIELDS.forEach((f, i) => {
    const y = b.y + row * (i + 1);
    const line = sheet.crisp(y);
    sheet.line([[b.x, line], [b.x + b.w, line]], { tone: "line" });
    sheet.text(f, b.x, y + row / 2 + 4, { tone: "muted", mono: f !== "shader" });
  });
  rays.forEach((r, i) => {
    const x = b.x + label + i * wide;
    const own = r === d.ray;
    if (!shown(d, d.log!.steps[r.first]!)) return;
    sheet.line([[x, b.y + row - 2], [x + wide - 8, b.y + row - 2]], { tone: ROLE_TONE[r.role], width: own ? 2.5 : 1.2, ...(r.role === "shadow" ? { dash: [6, 4] } : {}) });
    const head = `${r.index + 1} ${r.role}`;
    sheet.text(sheet.measure(head) < wide - 6 ? head : String(r.index + 1), x, b.y + row - 8, { tone: own ? "text" : "muted" });
    const last = d.log!.steps[r.last - 1]!;
    if (!shown(d, last)) return;
    const call = stepsOf(d, r).filter((s) => s.kind === "call" && (s.shader === CLOSEST_HIT || s.instance < 0)).at(-1);
    const p = r.payload;
    const written = call?.shader === CLOSEST_HIT;
    const cells = [call ? shaderName(call.shader) : "none", null, written && p ? p.t.toFixed(2) : "", written && p ? (wide > 92 ? p.normal.map((v) => fixed(v, 1)).join(" ") : "set") : "", written && p ? p.reflectance.toFixed(2) : "", p ? String(p.missed) : ""];
    cells.forEach((text, k) => {
      const y = b.y + row * (k + 1);
      if (text !== null) sheet.text(text, x, y + row / 2 + 4, { tone: own ? "text" : "muted", mono: k > 0 });
      else if (p && call && (written || r.role !== "shadow")) {
        const box = { x, y: y + 4, w: 26, h: row - 7 };
        sheet.paint(css(p.color), box);
        sheet.frame(box, { tone: "line-strong" });
      }
    });
  });
}

function rightParts(d: Draw): readonly [Box, Box] {
  const [, right] = split(d, 0.48);
  const top = right.h * 0.46;
  return [
    { ...right, h: top },
    { ...right, y: right.y + top + 22, h: right.h - top - 22 },
  ];
}

export const hits: Scene = {
  detail: "Shader calls",
  scope: "all",
  shot: closeUp,
  main(d) {
    return { world: { view: new View(d.shot, split(d, 0.48)[0]), plane: 0 } };
  },
  side: (d) => ({ image: { box: sideSplit(d)[0], crop: whole(d.size) } }),
  paint(sheet, d, at) {
    const view = at.world!.view;
    const e = d.ray?.end;
    const [top, bottom] = rightParts(d);
    title(sheet, view.box.x, d.area.y - 22, e?.hit ? "Hit" : "Miss", e?.hit ? `${instanceName(d, e.instance)} at ${e.t.toFixed(2)}` : "", view.box.w);
    worldBase(sheet, d, at, "main");
    sheet.clip(view.box, () => {
      const done = d.ray && d.log && shown(d, d.log.steps[d.ray.last - 1]!);
      worldRays(sheet, d, view, () => true, view.shot.radius * 6);
      if (done) surface(sheet, d, view);
    });
    sheet.frame(view.box, { tone: "line" });
    if (!d.phone) {
      title(sheet, top.x, d.area.y - 22, "Hit attributes", "barycentrics", top.w);
      weights(sheet, d, top);
      title(sheet, bottom.x, bottom.y - 22, "Payload after each trace", "", bottom.w);
      payloads(sheet, d, bottom);
    } else {
      const all = split(d, 0.48)[1];
      title(sheet, all.x, d.area.y - 22, "Payload after each trace", "", all.w);
      payloads(sheet, d, all);
    }
    notes(sheet, d, [
      { mark: "line", tone: "teal", text: "vertex normal" },
      { mark: "line", tone: "sand", text: "normal at the hit" },
      { mark: "dash", tone: "accent", text: "shadow ray" },
    ]);
  },
  aside(sheet, d, at) {
    const [, right] = sideSplit(d);
    imageFrame(sheet, at.image!, "Traced image");
    pixelMark(sheet, d, at.image!);
    title(sheet, right.x, d.aside.y, "Shader calls", "", right.w);
    timeline(sheet, d, right);
  },
  step: (d, x, y, side) => (side ? timelineStep(d, sideSplit(d)[1], x, y) : null),
  rows(d) {
    const e = d.ray?.end;
    const flat = cornersOf(d, d.ray).length > 0;
    return [...launchRows(d), ...rayRows(d), ...hitRows(d), ...(e?.hit ? [{ label: "barycentrics", text: flat ? `${e.u.toFixed(3)}, ${e.v.toFixed(3)}` : "none, hit kind 1" }] : []), ...groupRow(d)];
  },
  label: (d) => `Hit point with its normal, and the payload each of ${d.log?.rays.length ?? 0} traces returned`,
};
