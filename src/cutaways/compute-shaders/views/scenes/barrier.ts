import { linear } from "../../../shaders/motion.ts";
import { rgba } from "../../../shaders/palette.ts";
import { inside, type Box, type Sheet } from "../../../shaders/sheet.ts";
import { compose, tileShape, type Timeline } from "../../layout.ts";
import { Pixmap, idRows, legend, memoryRow, shade, sizeRows, texelRow, title, type Draw, type Scene } from "../kit.ts";
import { groupMap, halfFrame, laneGrid, laneHit, mapHit } from "../map.ts";

const OPEN = 16;

interface Frames {
  readonly chart: Box;
  readonly early: Box | null;
  readonly after: Box | null;
}

function tiles(box: Box, ratio: number, stacked: boolean): [Box, Box] {
  if (stacked) {
    const h = (box.h - 80) / 2;
    const w = Math.min(box.w, h / ratio);
    return [{ x: box.x, y: box.y + 20, w, h: w * ratio }, { x: box.x, y: box.y + 20 + h + 42, w, h: w * ratio }];
  }
  const w = Math.min((box.w - 14) / 2, (box.h - 38) / ratio);
  return [{ x: box.x, y: box.y + 20, w, h: w * ratio }, { x: box.x + w + 14, y: box.y + 20, w, h: w * ratio }];
}

function frames(d: Draw): Frames {
  const { area } = d;
  if (d.phone) return { chart: area, early: null, after: null };
  const whole = area.y + area.h + 18;
  const side = Math.floor((whole - 80) / 2);
  const [early, after] = tiles({ x: area.x + area.w - side, y: 0, w: side, h: whole }, 1, true);
  return { chart: { ...area, w: area.w - side - 28 }, early, after };
}

export function barrierScene(): Scene {
  const map = new Pixmap();
  const some = new Pixmap();

  function memory(sheet: Sheet, d: Draw, early: Box, after: Box): void {
    const v = d.read?.plan?.vars[0];
    const steps = d.read?.steps(d.group) ?? [];
    title(sheet, early.x, early.y - 20, `As ${d.index} arrives`);
    title(sheet, after.x, after.y - 20, "As the barrier opens");
    if (!d.read || !v || !steps.length || v.dims.length < 1) {
      sheet.text(d.read ? "No shared array." : "", early.x, early.y + 14, { tone: "muted" });
      return;
    }
    const cols = v.dims.length > 1 ? v.dims[v.dims.length - 1]! : 16;
    const rows = Math.ceil(v.count / cols);
    const t = d.motion.get("events", 1);
    const e = d.read.events;
    const at = (i: number): number[] => d.read!.value(v, steps[0]!.base, i);
    let peak = 0;
    if (v.width === 1) for (let i = 0; i < v.count; i++) peak = Math.max(peak, Math.abs(at(i)[0]!));
    const key = [d.read, d.group.join()];
    map.fill(key, cols, rows, (i) => (i < v.count ? shade(v, at(i), peak) : null));
    const lit = d.focus.has("memory");
    if (e && v.count === d.read.plan!.writers && t >= e.lanes[d.index]!.reach / e.events) {
      const own = e.lanes[d.index]!.reach;
      let open = 0;
      const known = Array.from({ length: v.count }, (_, i) => {
        const by = d.read!.writer(i);
        const done = by === null || e.lanes[by]!.reach <= own;
        if (!done) open++;
        return done;
      });
      some.fill([...key, d.index], cols, rows, (i) => (known[i] ? shade(v, at(i), peak) : null));
      sheet.hatch(early, "coral", 0.75, 5);
      some.draw(sheet, early);
      sheet.text(open ? `${open} of ${v.count} not guaranteed` : `all ${v.count} guaranteed`, early.x, early.y + early.h + 14, { tone: open ? "coral" : "muted" });
    }
    if (e && t >= e.last / e.events) {
      map.draw(sheet, after);
      sheet.text(`all ${v.count} guaranteed`, after.x, after.y + after.h + 14, { tone: "muted" });
    }
    for (const b of [early, after]) sheet.frame(b, { tone: lit ? "cyan" : "line-strong", width: lit ? 1.75 : 1 });
  }

  function chart(sheet: Sheet, b: Box, d: Draw, e: Timeline): void {
    const c = sheet.ctx;
    const lane = b.w / d.lanes;
    const x = (i: number): number => b.x + (i + 0.5) * lane;
    const scale = (b.h - OPEN) / e.events;
    const y = (event: number): number => b.y + event * scale + (event > e.last ? OPEN : 0);
    const gate = b.y + e.last * scale + OPEN / 2;
    const now = y(d.motion.get("events", 1) * e.events) + (d.motion.moving("events") ? 0 : 4);
    const strokes = (from: (i: number) => number, to: (i: number) => number, color: string, width: number, dash: number[] = []): void => {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.setLineDash(dash);
      c.beginPath();
      for (let i = 0; i < d.lanes; i++) {
        c.moveTo(x(i), from(i));
        c.lineTo(x(i), to(i));
      }
      c.stroke();
      c.setLineDash([]);
    };
    sheet.clip({ x: b.x, y: b.y - 6, w: b.w, h: Math.max(0, now - b.y + 6) }, () => {
      strokes((i) => y(e.lanes[i]!.start), (i) => y(e.lanes[i]!.reach), rgba("blue", 0.85), Math.min(1.4, lane * 0.6));
      strokes((i) => y(e.lanes[i]!.reach), () => gate, rgba("text", 0.4), 0.8, [1.5, 3]);
      strokes(() => gate, (i) => y(e.lanes[i]!.leave), rgba("text", 0.75), Math.min(1.2, lane * 0.55));
      for (let i = 0; i < d.lanes; i++) sheet.dot(x(i), y(e.lanes[i]!.reach), Math.min(1.5, lane * 0.7), "blue");
      const own = e.lanes[d.index]!;
      const at = x(d.index);
      sheet.line([[at, y(own.start)], [at, y(own.leave)]], { tone: "bg", width: 4.5, alpha: 0.8 });
      sheet.line([[at, y(own.start)], [at, y(own.reach)]], { tone: "cyan", width: 2 });
      sheet.line([[at, y(own.reach)], [at, gate]], { tone: "cyan", width: 1.5, dash: [2, 3] });
      sheet.line([[at, gate], [at, y(own.leave)]], { tone: "cyan", width: 2 });
      for (const v of [own.start, own.reach, own.leave]) sheet.dot(at, y(v), 3, "cyan");
    });
    const closed = now < gate;
    sheet.line([[b.x, gate], [b.x + b.w, gate]], { tone: "text", width: closed ? 2 : 1.5, alpha: closed ? 0.9 : 0.75 });
    const label = closed ? "barrier" : `barrier, opened after all ${d.lanes} arrived`;
    sheet.text(label, b.x + b.w - 4, gate - 5, { align: "right", back: true });
  }

  const gate = (d: Draw): Timeline | null => (d.live ? (d.read?.events ?? null) : null);

  return {
    detail: "Memory",
    events: true,
    moves: true,
    place: "aside",
    picture: (d) => (d.phone ? { x: 0, y: 0, w: 0, h: 0 } : halfFrame(d.aside)),
    enter(m) {
      m.go("events", 1, 2600, { from: 0, ease: linear });
    },
    paint(sheet, d) {
      const f = frames(d);
      title(sheet, f.chart.x, 0, "Order of events", `workgroup ${d.group[0]}, ${d.group[1]}`);
      const e = gate(d);
      if (e) chart(sheet, f.chart, d, e);
      else if (d.live) sheet.text("No barrier ran in this workgroup.", f.chart.x, f.chart.y + 20, { tone: "muted" });
      if (f.early && f.after) memory(sheet, d, f.early, f.after);
      legend(sheet, d, [
        { mark: "line", tone: "blue", text: "before the barrier" },
        { mark: "dash", tone: "text", text: "waiting", alpha: 0.7 },
        ...(d.phone ? [] : [{ mark: "line" as const, tone: "text" as const, text: "after it", alpha: 0.75 }]),
        { mark: "line", tone: "cyan", text: d.phone ? "picked" : `invocation ${d.index}` },
        ...(d.phone ? [] : [{ mark: "hatch" as const, tone: "coral" as const, text: "writer not there yet" }]),
      ]);
    },
    aside(sheet, box, d) {
      if (d.phone) {
        const [early, after] = tiles(box, 1, false);
        memory(sheet, d, early, after);
        return;
      }
      const f = halfFrame(box);
      groupMap(sheet, d, f, "Drawn result");
      const w = { ...f, x: f.x + f.w + 18 };
      title(sheet, w.x, box.y, "Time spent waiting");
      sheet.frame(w, { tone: "line" });
      const e = gate(d);
      if (!e) return;
      const longest = Math.max(...e.lanes.map((l) => e.last - l.reach), 1);
      laneGrid(sheet, d, w, (cell, i) => sheet.dot(cell.x + cell.w / 2, cell.y + cell.h / 2, 0.6 + ((e.last - e.lanes[i]!.reach) / longest) * (cell.w / 2 - 1.2), "text", 0.85));
      sheet.text("a larger dot waited longer", w.x, w.y + w.h + 15, { tone: "muted" });
    },
    asideHit(d, box, x, y) {
      if (d.phone) return null;
      const f = halfFrame(box);
      return mapHit(d, f, x, y) ?? laneHit(d, { ...f, x: f.x + f.w + 18 }, x, y);
    },
    hit(d, x, y) {
      const { chart: b } = frames(d);
      if (!inside(b, x, y)) return null;
      const i = Math.floor(((x - b.x) / b.w) * d.lanes);
      return compose(d.group, [i % d.size[0], Math.floor(i / d.size[0]), 0], d.size);
    },
    seek(d) {
      const e = d.read?.events;
      if (!e) return null;
      const order = e.lanes.map((_, i) => i).sort((a, b) => e.lanes[a]!.reach - e.lanes[b]!.reach);
      const i = order[Math.floor(d.lanes / 5)]!;
      return compose(d.group, [i % d.size[0], Math.floor(i / d.size[0]), 0], d.size);
    },
    rows(d) {
      const own = d.read?.events?.lanes[d.index];
      const v = d.read?.plan?.vars[0];
      const shape = v ? tileShape(v.dims, d.size) : null;
      const at = shape ? (d.local[1] + shape.border) * shape.cols + d.local[0] + shape.border : d.index;
      return [
        ...sizeRows(d).slice(0, 2),
        ...idRows(d),
        { label: "reached it", text: own ? `${String(own.reach).padStart(6)} of ${d.read!.events!.events} events` : "" },
        { label: "left it", text: own ? String(own.leave).padStart(6) : "" },
        ...memoryRow(d, at),
        texelRow(d),
      ];
    },
    label: (d) => {
      const e = d.read?.events;
      return e ? `${d.lanes} invocations of workgroup ${d.group[0]}, ${d.group[1]} reach a barrier in turn, and none passes before event ${e.last}, when the last one arrives` : "Invocations of one workgroup and a barrier";
    },
  };
}

