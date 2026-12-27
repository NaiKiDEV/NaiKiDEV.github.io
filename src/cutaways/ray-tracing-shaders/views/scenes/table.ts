import { title } from "../../../shaders/draft.ts";
import type { Box, Sheet } from "../../../shaders/sheet.ts";
import { lookup } from "../../layout.ts";
import type { Step } from "../../trace.ts";
import { ANY_HIT, CLOSEST_HIT, HIT_GROUPS, INTERSECTION, MISS_SHADERS } from "../../walk.ts";
import { groupRow, hitRows, launchRows, shaderName, shown, sideSplit, stepsOf, whole, type Draw, type Scene } from "../kit.ts";
import { imageFrame, notes, pixelMark, worldBase, worldRays } from "../marks.ts";
import { View } from "../world.ts";

const COLUMNS = [CLOSEST_HIT, ANY_HIT, INTERSECTION];

interface Grid {
  readonly instances: Box;
  readonly records: Box;
  readonly misses: Box;
  readonly row: number;
}

function grid(d: Draw): Grid {
  const { x, y, w, h } = d.area;
  const row = Math.min(38, (h - 34) / 8);
  const left = w * (d.phone ? 0.3 : 0.27);
  const right = w * (d.phone ? 0.59 : 0.5);
  return {
    row,
    instances: { x, y: y + 6, w: left, h: row * 5 },
    records: { x: x + w - right, y: y + 6, w: right, h: row * 6 },
    misses: { x: x + w - right, y: y + 6 + row * 6 + 28, w: right, h: row * 2 },
  };
}

const callIn = (d: Draw, instance: number, shader: number): Step | undefined => stepsOf(d).filter((s) => shown(d, s)).findLast((s) => s.kind === "call" && s.instance === instance && s.shader === shader);

function reached(d: Draw): readonly number[] {
  const out = new Set<number>();
  for (const s of stepsOf(d)) if (shown(d, s) && s.instance >= 0) out.add(s.instance);
  return [...out];
}

function record(sheet: Sheet, b: Box, name: string, cells: readonly { text: string; on: "called" | "ignored" | "set" | "none" }[], state: "final" | "read" | "idle"): void {
  sheet.text(name, b.x, b.y + b.h / 2 + 4, { tone: state === "idle" ? "muted" : "text", mono: true });
  const from = b.x + 22;
  const wide = (b.w - 22) / cells.length;
  const box = { x: from, y: b.y + 3, w: b.w - 22, h: b.h - 6 };
  cells.forEach((c, i) => {
    const cell = { x: from + i * wide, y: box.y, w: wide, h: box.h };
    if (c.on === "called") sheet.block(cell, "sand", 0.3);
    if (c.on === "ignored") sheet.hatch(cell, "coral", 0.5, 5);
    if (i) sheet.line([[sheet.crisp(cell.x), cell.y], [sheet.crisp(cell.x), cell.y + cell.h]], { tone: "line-strong" });
    if (c.text) sheet.text(c.text, cell.x + wide / 2, cell.y + cell.h / 2 + 4, { align: "center", tone: c.on === "called" || c.on === "ignored" ? "text" : "muted" });
  });
  sheet.frame(box, state === "final" ? { tone: "cyan", width: 2 } : state === "read" ? { tone: "text", alpha: 0.8, width: 1.2 } : { tone: "line-strong" });
}

export const table: Scene = {
  detail: "Picked ray",
  scope: "ray",
  shot: () => ({ eye: [6.4, 5.8, 7.4], at: [-0.1, 0.5, 1.4], radius: 3.1 }),
  main: () => ({}),
  side(d) {
    const [left, right] = sideSplit(d);
    return { image: { box: left, crop: whole(d.size) }, world: { view: new View({ eye: [6.4, 5.8, 7.4], at: [-0.1, 0.6, 1.4], radius: 3 }, { ...right, h: left.h }), plane: 1.5 } };
  },
  paint(sheet, d) {
    const g = grid(d);
    const r = d.ray;
    const end = r?.end;
    const done = r !== null && d.log !== null && shown(d, d.log.steps[r.last - 1]!);
    const seen = reached(d);
    title(sheet, g.instances.x, d.area.y - 22, "Instances", d.phone ? "" : "offset", g.instances.w);
    title(sheet, g.records.x, d.area.y - 22, "Hit group records", d.phone ? "" : "offset + ray type", g.records.w);
    title(sheet, g.misses.x, g.misses.y - 22, "Miss records", "", g.misses.w);
    const [from, to] = [g.instances.x + g.instances.w, g.records.x];
    const join = from + (to - from) * 0.42;
    const type = r?.contribution ?? 0;
    d.model.instances.forEach((inst, i) => {
      const y = g.instances.y + i * g.row;
      const on = seen.includes(i);
      const final = done && end?.hit && end.instance === i;
      const box = { x: g.instances.x, y: y + 3, w: g.instances.w, h: g.row - 6 };
      sheet.frame(box, final ? { tone: "cyan", width: 2 } : on ? { tone: "text", alpha: 0.8, width: 1.2 } : { tone: "line-strong" });
      sheet.text(`${i} ${inst.name}`, box.x + 8, y + g.row / 2 + 4, { tone: on ? "text" : "muted" });
      sheet.text(`${d.phone ? "" : "+ "}${inst.hitGroupOffset}`, box.x + box.w - 8, y + g.row / 2 + 4, { align: "right", mono: true, tone: on ? "text" : "muted" });
      if (!r || !on) return;
      const { record: at } = lookup(d.model, r, i);
      const a = [from, y + g.row / 2] as const;
      const b = [to - 4, g.records.y + (at + 0.5) * g.row] as const;
      const style = final ? ({ tone: "cyan", width: 2 } as const) : ({ tone: "text", alpha: 0.5, width: 1.1 } as const);
      sheet.line([a, [join, a[1]], [to - 18, b[1]], b], style);
      sheet.head(b[0] + 3, b[1], 0, 7, final ? "cyan" : "text", final ? 1 : 0.6);
    });
    if (r && !d.phone) {
      sheet.text(`+ ${type}`, join, g.instances.y + g.row * 5 + 20, { align: "center", mono: true, back: true });
      sheet.text(`ray type, ${type === 0 ? "shading" : type === 1 ? "shadow" : type}`, join, g.instances.y + g.row * 5 + 36, { align: "center", tone: "muted" });
      sheet.line([[join, g.instances.y + 4], [join, g.instances.y + g.row * 5 + 6]], { tone: "muted", dash: [2, 4], alpha: 0.7 });
    }
    HIT_GROUPS.forEach((group, i) => {
      const box = { x: g.records.x, y: g.records.y + i * g.row, w: g.records.w, h: g.row };
      const users = r ? seen.filter((k) => lookup(d.model, r, k).record === i) : [];
      const final = done && end?.hit && end.group === i;
      const cells = COLUMNS.map((id, k) => {
        if (!group[k]) return { text: "", on: "none" as const };
        const call = users.map((u) => callIn(d, u, id)).find((s) => s);
        return { text: shaderName(id), on: call ? (call.accepted ? ("called" as const) : ("ignored" as const)) : ("set" as const) };
      });
      record(sheet, box, String(i), cells, final ? "final" : users.length ? "read" : "idle");
    });
    MISS_SHADERS.forEach((id, i) => {
      const box = { x: g.misses.x, y: g.misses.y + i * g.row, w: g.misses.w, h: g.row };
      const final = done && !end?.hit && r?.miss === i;
      record(sheet, box, String(i), [{ text: shaderName(id), on: final ? "called" : "set" }], final ? "final" : "idle");
      if (final) {
        const y = box.y + g.row / 2;
        sheet.line([[g.instances.x + 78, y], [to - 4, y]], { tone: "cyan", width: 2 });
        sheet.head(to - 1, y, 0, 7, "cyan");
      }
    });
    if (r) sheet.text(d.phone ? "miss" : `miss index ${r.miss}`, g.instances.x, g.misses.y + (r.miss + 0.5) * g.row + 4, { tone: done && !end?.hit ? "text" : "muted" });
    notes(sheet, d, [
      { mark: "frame", tone: "cyan", text: "record of the result" },
      { mark: "fill", tone: "sand", text: "shader called" },
      { mark: "hatch", tone: "coral", text: "hit ignored" },
    ]);
  },
  aside(sheet, d, at) {
    imageFrame(sheet, at.image!, "Traced image");
    pixelMark(sheet, d, at.image!);
    const view = at.world!.view;
    title(sheet, view.box.x, d.aside.y, "Scene", "", view.box.w);
    worldBase(sheet, d, at, "side");
    sheet.clip(view.box, () => worldRays(sheet, d, view, (r) => r === d.ray));
  },
  rows(d) {
    const r = d.ray;
    if (!r) return launchRows(d);
    return [
      ...launchRows(d),
      { label: "ray type", text: `${r.contribution}` },
      { label: "stride", text: `${r.multiplier} per geometry` },
      { label: "miss index", text: `${r.miss}` },
      ...hitRows(d).slice(0, 1),
      ...groupRow(d),
      ...COLUMNS.map((id) => ({ label: shaderName(id), text: r.end?.hit ? (callIn(d, r.end.instance, id) ? "called" : lookup(d.model, r, r.end.instance).shaders.includes(id) ? "not called" : "not in the group") : "" })),
    ];
  },
  label(d) {
    const e = d.ray?.end;
    return e?.hit ? `Shader binding table. The hit on ${d.model.instances[e.instance]?.name} uses hit group record ${e.group}` : `Shader binding table. The ray missed and uses miss record ${d.ray?.miss ?? 0}`;
  },
};
