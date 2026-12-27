import { span } from "../../shaders/motion.ts";
import type { Box, Sheet } from "../../shaders/sheet.ts";
import { components } from "../../shaders/wgsl-shape.ts";
import { cellAt, quadCells, quadOf } from "../patch.ts";
import { cornersOf, inset, type Draw } from "./kit.ts";

export interface QuadValue {
  readonly x: number;
  readonly y: number;
  readonly covered: boolean;
  readonly value: number;
}

export interface QuadRead {
  readonly name: string;
  readonly x: number;
  readonly y: number;
  readonly cells: readonly QuadValue[];
  readonly dx: number;
  readonly dy: number;
}

const AXES = ["x", "y", "z", "w"];

export function readQuad(d: Draw, input: string, axis?: number): QuadRead | null {
  const shown = d.read?.shown;
  const loupe = d.read?.loupe;
  if (!shown || !loupe || !d.pick) return null;
  const at = Math.max(0, loupe.varyings.findIndex((v) => v.name === input));
  const field = loupe.varyings[at];
  if (!field) return null;
  const n = components(field.type)?.count ?? 1;
  let k = axis ?? 0;
  const change = (i: number): number => Math.abs(shown.dx[at]![i]! * shown.dy[at]![i]!);
  if (axis === undefined) for (let i = 1; i < n; i++) if (change(i) > change(k)) k = i;
  const [qx, qy] = quadOf(d.pick[0], d.pick[1], d.read!.offset);
  const slots = quadCells(qx, qy).map(([x, y]) => cellAt(loupe, x, y)?.slots.find((s) => s.triangle === shown.triangle) ?? null);
  const own = quadCells(qx, qy).findIndex(([x, y]) => x === d.pick![0] && y === d.pick![1]);
  const value = (i: number): number => {
    const direct = slots[i];
    if (direct) return direct.values[at]![k]!;
    const beside = slots[i ^ 1];
    if (beside) return beside.values[at]![k]! + beside.dx[at]![k]! * (i & 1 ? 1 : -1);
    const over = slots[i ^ 2];
    if (over) return over.values[at]![k]! + over.dy[at]![k]! * (i & 2 ? 1 : -1);
    const s = slots[own]!;
    return s.values[at]![k]! + s.dx[at]![k]! * ((i & 1) - (own & 1)) + s.dy[at]![k]! * ((i >> 1) - (own >> 1));
  };
  return {
    name: n > 1 ? `${field.name}.${AXES[k]}` : field.name,
    x: qx,
    y: qy,
    cells: quadCells(qx, qy).map(([x, y], i) => ({ x, y, covered: slots[i] !== null, value: value(i) })),
    dx: shown.dx[at]![k]!,
    dy: shown.dy[at]![k]!,
  };
}

export interface QuadLook {
  readonly t: number;
  readonly missing?: readonly boolean[];
  readonly fill?: readonly boolean[];
}

const TAIL = 38;

function short(v: number): string {
  return v.toFixed(3).replace("-0.000", "0.000");
}

function signed(v: number): string {
  return `${v < 0 ? "-" : "+"}${Math.abs(v).toFixed(4)}`;
}

export function drawQuad(sheet: Sheet, box: Box, d: Draw, q: QuadRead, look: QuadLook): void {
  const size = Math.floor(Math.min(box.w, box.h - TAIL) / 2);
  const all = { x: box.x, y: box.y, w: size * 2, h: size * 2 };
  const row = d.pick![1] - q.y;
  const col = d.pick![0] - q.x;
  const lost = look.missing ?? [];
  q.cells.forEach((c, i) => {
    const b = inset({ x: all.x + (i & 1) * size, y: all.y + (i >> 1) * size, w: size, h: size }, 1.5);
    const shown = span(look.t, i * 0.12, i * 0.12 + 0.2);
    if (look.fill?.[i]) sheet.block(b, "blue", 0.3 * shown);
    else if (c.covered && !look.fill) sheet.block(b, "cyan", 0.3 * shown);
    if (!c.covered) sheet.hatch(b, "cyan", (d.focus.has("px:helpers") ? 0.9 : 0.35) * shown, 6);
    sheet.frame(b, { tone: "line-strong" });
    if (c.x === d.pick![0] && c.y === d.pick![1]) sheet.frame(inset(b, 0.5), { tone: "cyan", width: 2 });
    if (lost[i]) sheet.text("none", b.x + 4, b.y + 15, { tone: "coral", alpha: shown, back: true });
    else sheet.text(short(c.value), b.x + 4, b.y + 15, { mono: true, alpha: shown, back: true });
    if (!c.covered) sheet.text("helper", b.x + 4, b.y + b.h - 7, { tone: "cyan", alpha: shown, back: true });
  });
  if (d.live) {
    const t = cornersOf(d, d.read!.shown!.triangle).map((c) => [all.x + (c[0] - q.x) * size, all.y + (c[1] - q.y) * size] as [number, number]);
    sheet.clip(all, () => sheet.line(t, { tone: "cyan", width: 1.5 }, true));
  }
  const t = span(look.t, 0.6, 1);
  if (t <= 0) return;
  const step = (vertical: boolean, broken: boolean, lit: boolean): void => {
    const reach = size * 0.3 * t;
    const x = all.x + (vertical ? (col + 0.9) * size : size);
    const y = all.y + (vertical ? size : (row + 0.58) * size);
    const [ax, ay] = vertical ? [0, 1] : [1, 0];
    const tone = broken ? "coral" : "text";
    sheet.line([[x - ax * reach, y - ay * reach], [x + ax * reach, y + ay * reach]], { tone, width: lit ? 2.6 : 1.6, ...(broken ? { dash: [3, 3] } : {}) });
    if (!broken) sheet.head(x + ax * (reach + 3), y + ay * (reach + 3), vertical ? Math.PI / 2 : 0, 8, tone);
  };
  const acrossLost = Boolean(lost[row * 2] || lost[row * 2 + 1]);
  const downLost = Boolean(lost[col] || lost[col + 2]);
  step(false, acrossLost, d.focus.has("px:dpdx"));
  step(true, downLost, d.focus.has("px:dpdy"));
  const say = (name: string, value: number, gone: boolean, y: number, lit: boolean): void => {
    sheet.text(name, all.x, y, { tone: lit ? "cyan" : "muted", mono: true, alpha: t });
    sheet.text(gone ? "undefined" : signed(value), all.x + 34, y, { mono: true, tone: gone ? "coral" : "text", alpha: t });
  };
  say("dpdx", q.dx, acrossLost, all.y + all.h + 17, d.focus.has("px:dpdx"));
  say("dpdy", q.dy, downLost, all.y + all.h + 33, d.focus.has("px:dpdy"));
}
