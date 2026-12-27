import type { Column, InputGroup, Layer, Scene } from "./scene.ts";

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Box extends Point {
  readonly w: number;
  readonly h: number;
}

export interface Row {
  readonly step: number;
  readonly box: Box;
  readonly slab: Box;
  readonly slot: Box;
  readonly dots: Point;
  readonly slotDots: Point;
  readonly node: Point;
  readonly text: Box;
}

export interface ColumnBox {
  readonly stage: number;
  readonly x: number;
  readonly w: number;
  readonly top: number;
  readonly foot: number;
  readonly inherited: Box | null;
  readonly inheritedDots: Point;
  readonly rows: readonly Row[];
  readonly config: { readonly slab: Box; readonly lines: readonly { readonly step: number; readonly y: number }[]; readonly more: number } | null;
}

export interface GroupBox {
  readonly x: number;
  readonly w: number;
}

export interface Layout {
  readonly width: number;
  readonly height: number;
  readonly narrow: boolean;
  readonly single: boolean;
  readonly labels: "full" | "line" | "short" | "none";
  readonly pitch: number;
  readonly perRow: number;
  readonly head: number;
  readonly gutter: number;
  readonly channel: number;
  readonly columns: readonly ColumnBox[];
  readonly rows: ReadonlyMap<number, Row>;
  readonly ground: number;
  readonly inputs: {
    readonly y: number;
    readonly pitch: number;
    readonly marks: readonly Point[];
    readonly groups: readonly GroupBox[];
    readonly right: number;
    readonly images: Point;
    readonly mounts: Point;
    readonly stacked: boolean;
    readonly height: number;
  };
  readonly time: { readonly x: number; readonly y: number; readonly w: number; readonly lane: number; readonly lanes: ReadonlyMap<number, number>; readonly axis: number };
}


function dotRows(count: number, perRow: number): number {
  return Math.ceil(count / perRow);
}

export function dotAt(origin: Point, k: number, perRow: number, pitch: number): Point {
  return { x: origin.x + ((k % perRow) + 0.5) * pitch, y: origin.y - (Math.floor(k / perRow) + 0.5) * pitch };
}

function fitted(natural: (pitch: number) => number, room: number, from: number, to: number): number | null {
  for (let pitch = from; pitch >= to; pitch -= 0.5) if (natural(pitch) <= room) return pitch;
  return null;
}

function inputsAt(scene: Scene, width: number, y: number, narrow: boolean): Layout["inputs"] {
  const pitch = narrow ? 4.4 : 6.5;
  const gap = narrow ? 3 : 6;
  const points: Point[] = [];
  const groups: GroupBox[] = [];
  let x = 0;
  const mid = y + 6;
  scene.groups.forEach((group: InputGroup) => {
    const start = x;
    let column = 0;
    for (const m of group.marks) {
      if (scene.marks[m]?.kind === "mb") {
        points[m] = { x: x + (Math.floor(column / 2) + 0.5) * pitch, y: mid + (column % 2 ? 0.5 : -0.5) * pitch };
        column += 1;
        continue;
      }
      points[m] = { x: x + pitch / 2, y: mid };
      x += pitch;
    }
    x += Math.ceil(column / 2) * pitch;
    groups.push({ x: start, w: x - start });
    x += gap;
  });
  const right = x - gap;
  const rest = width - right;
  const stacked = rest < 230 && scene.mounts.length > 0 && scene.columns.length === 1;
  const images = { x: right + (narrow ? 14 : 34), y };
  return {
    y,
    pitch,
    marks: points,
    groups,
    right,
    images,
    mounts: stacked ? { x: width - 4, y: y + 28 } : { x: narrow ? width - 6 : Math.max(images.x + 120, width - 126), y },
    stacked,
    height: narrow ? (stacked ? 40 : 26) : 40,
  };
}

function configLines(column: Column, limit: number): { shown: Column["config"]; more: number } {
  if (column.config.length <= limit) return { shown: column.config, more: 0 };
  return { shown: column.config.slice(0, limit - 1), more: column.config.length - limit + 1 };
}

interface Frame {
  readonly width: number;
  readonly narrow: boolean;
  readonly top: number;
  readonly ground: number;
}

interface Stacks {
  readonly columns: ColumnBox[];
  readonly labels: Layout["labels"];
  readonly pitch: number;
  readonly perRow: number;
  readonly over: number;
  readonly gutter: number;
}

function singleStack(column: Column, f: Frame): Stacks {
  const slabW = Math.min(210, Math.max(82, Math.round(f.width * 0.25)));
  const left = f.narrow ? 7 : 16;
  const gap = f.narrow ? 9 : 26;
  const imageX = f.width - slabW - 0.5;
  const textX = left + slabW + gap;
  const textW = imageX - (f.narrow ? 8 : 22) - textX;
  const inner = slabW - 8;
  const lineH = f.narrow ? 14 : 16;
  const { shown, more } = f.narrow ? { shown: column.config.slice(0, 1), more: 0 } : configLines(column, 4);
  const lines = shown.length + (more ? 1 : 0);
  const configH = lines ? lines * lineH + (f.narrow ? 4 : 6) : 0;
  const room = f.ground - f.top - configH;
  const heights = (pitch: number, min: number, plain: boolean): number[] =>
    column.layers.map((l: Layer) => Math.max(min, dotRows(l.marks.length, Math.floor(inner / pitch)) * pitch + (plain ? 5 : 19)));
  const sum = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0);
  const most = f.narrow ? 6 : 8;
  let labels: Layout["labels"] = "full";
  let min = f.narrow ? 29 : 33;
  let pitch = fitted((p) => sum(heights(p, min, false)), room, most, 4);
  if (pitch === null) {
    labels = "line";
    min = 18;
    pitch = fitted((p) => sum(heights(p, min, true)), room, most, 3.5);
  }
  const own = heights(pitch ?? 4.5, min, labels === "line");
  const over = Math.max(0, sum(own) - room);
  const spare = Math.max(0, Math.min(f.narrow ? 6 : 12, (room - sum(own)) / Math.max(1, own.length)));
  const perRow = Math.floor(inner / (pitch ?? 4.5));
  const ground = f.ground + over;
  let y = ground;
  const rows: Row[] = column.layers.map((layer, i) => {
    const h = (own[i] ?? min) + spare;
    y -= h;
    return {
      step: layer.step,
      box: { x: 0, y, w: f.width, h },
      slab: { x: imageX, y, w: slabW, h },
      slot: { x: left, y, w: slabW, h },
      dots: { x: imageX + 4, y: y + h - 3 },
      slotDots: { x: left + 4, y: y + h - 3 },
      node: { x: textX, y: y + h / 2 },
      text: { x: textX + (f.narrow ? 9 : 14), y, w: textW - (f.narrow ? 9 : 14), h },
    };
  });
  const configTop = y - configH;
  const config = lines
    ? { slab: { x: imageX, y: configTop, w: slabW, h: configH - 3 }, lines: shown.map((c, i) => ({ step: c.step, y: configTop + (lines - 1 - i + 0.5) * lineH + 1 })), more }
    : null;
  return { columns: [{ stage: column.stage, x: 0, w: f.width, top: f.top, foot: ground, inherited: null, inheritedDots: { x: 0, y: 0 }, rows, config }], labels, pitch: pitch ?? 4.5, perRow, over, gutter: gap };
}

function stageStacks(scene: Scene, f: Frame): Stacks {
  const n = scene.columns.length;
  const gutter = f.narrow ? 7 : 15;
  const inset = f.narrow ? 4 : 9;
  const colW = (f.width - inset - gutter * (n - 1)) / n;
  const rail = f.narrow ? 7 : 11;
  const slabW = Math.min(260, colW - rail - 3);
  const inner = slabW - 4;
  const labels: Layout["labels"] = slabW >= 66 ? "short" : "none";
  const labelH = labels === "short" ? 14 : 0;
  const gap = labels === "short" ? 5 : 2;
  const thin = labels === "short" ? 9 : 10;
  const slab = (count: number, pitch: number): number => Math.max(thin, dotRows(count, Math.floor(inner / pitch)) * pitch + 4);
  const inheritedCount = (c: Column): number => c.inherited.reduce((sum, i) => sum + (scene.layers.get(i)?.marks.length ?? 0), 0);
  const natural = (c: Column, pitch: number): number =>
    (c.inherited.length ? labelH + slab(inheritedCount(c), pitch) + gap : 0) + c.layers.reduce((sum, l) => sum + labelH + slab(l.marks.length, pitch) + gap, 0) + (c.target && c.config.length ? labelH + thin + gap : 0);
  const room = f.ground - f.top;
  const tallest = (pitch: number): number => Math.max(0, ...scene.columns.map((c) => natural(c, pitch)));
  const pitch = fitted(tallest, room, f.narrow ? 5.5 : 7, 3) ?? 4;
  const over = Math.max(0, tallest(pitch) - room);
  const ground = f.ground + over;
  const columns = scene.columns.map((c, i): ColumnBox => {
    const x = inset + i * (colW + gutter);
    const left = x + rail + 3;
    let y = ground;
    let inherited: Box | null = null;
    let inheritedDots: Point = { x: 0, y: 0 };
    if (c.inherited.length) {
      const h = slab(inheritedCount(c), pitch);
      y -= h;
      inherited = { x: left, y, w: slabW, h };
      inheritedDots = { x: left + 2, y: y + h - 2 };
      y -= labelH + gap;
    }
    const rows = c.layers.map((l): Row => {
      const h = slab(l.marks.length, pitch);
      const low = y;
      y -= h;
      const box = { x: left, y, w: slabW, h };
      const row = {
        step: l.step,
        box: { x, y: y - labelH - gap / 2, w: colW, h: h + labelH + gap },
        slab: box,
        slot: { x, y, w: rail, h },
        dots: { x: left + 2, y: low - 2 },
        slotDots: { x, y: low - 2 },
        node: { x: x + rail / 2, y: y + h / 2 },
        text: { x: left, y: y - labelH, w: colW - rail - 3, h: labelH },
      };
      y -= labelH + gap;
      return row;
    });
    const config = c.target && c.config.length ? { slab: { x: left, y: y - thin, w: slabW, h: thin }, lines: [], more: c.config.length } : null;
    return { stage: c.stage, x, w: colW, top: f.top, foot: ground, inherited, inheritedDots, rows, config };
  });
  return { columns, labels, pitch, perRow: Math.floor(inner / pitch), over, gutter };
}

export function layoutOf(scene: Scene, room: { readonly width: number; readonly height: number }, narrow: boolean): Layout {
  const n = scene.columns.length;
  const single = n === 1;
  const width = single ? room.width : Math.max(room.width, n * (narrow ? 44 : 84));
  const lanes = new Map(scene.columns.filter((c) => !narrow || c.needed).map((c, i) => [c.stage, i] as const));
  const count = Math.max(1, lanes.size);
  const lane = single ? (narrow ? 15 : 20) : narrow ? 10.5 : Math.max(11, Math.min(12.5, 80 / count));
  const timeH = count * lane + (narrow ? 17 : 19);
  const measured = inputsAt(scene, width, 0, narrow);
  const channel = single ? (narrow ? 11 : 15) : narrow ? 17 : 24;
  const head = single ? 18 : narrow ? 30 : 34;
  const top = head + (single ? (narrow ? 0 : 4) : narrow ? 7 : 16);
  const between = narrow ? 5 : 12;
  const ground = room.height - timeH - between - measured.height - channel;
  const f = { width, narrow, top, ground: Math.max(ground, top + 60) };
  const only = scene.columns[0];
  const stacks: Stacks = single && only ? singleStack(only, f) : n ? stageStacks(scene, f) : { columns: [], labels: "full", pitch: 6, perRow: 20, over: 0, gutter: 10 };
  const foot = f.ground + stacks.over;
  const inputs = inputsAt(scene, width, foot + channel, narrow);
  const timeY = foot + channel + inputs.height + between;
  const nameW = single ? 0 : narrow ? 56 : 66;
  return {
    width,
    height: Math.max(room.height, timeY + timeH),
    narrow,
    single,
    labels: stacks.labels,
    pitch: stacks.pitch,
    perRow: stacks.perRow,
    head,
    gutter: stacks.gutter,
    channel,
    columns: stacks.columns,
    rows: new Map(stacks.columns.flatMap((c) => c.rows.map((r) => [r.step, r] as const))),
    ground: foot,
    inputs,
    time: { x: nameW, y: timeY, w: width - nameW - 1, lane, lanes, axis: timeY + count * lane + 2 },
  };
}

