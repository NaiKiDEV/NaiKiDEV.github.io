import type { CellTone, DrawPart, Part, View } from "../kit/types";
import { imports } from "./layout";
import { PER_ROW, REFUND_STEPS, ROWS, TOTAL, type Seat, type Step, type World } from "./model";
import { Pen, lines, type Line, type Stop } from "../kit/lines";

const CHAR = 6.62;
const PITCH = 15;
const TITLE = 16;

const LENS = `
.la-runs, .la-refs { transition: opacity 320ms ease; }
.la-refs .la-name { fill: var(--muted); transition: fill 320ms ease; }
.la-refs .la-head { stroke: var(--muted); transition: stroke 320ms ease; }
.bp-svg[data-lens="depends"] .la-refs .la-name { fill: var(--bp-depends); }
.bp-svg[data-lens="depends"] .la-refs .la-head { stroke: var(--bp-depends); }
.bp-svg[data-lens="depends"] .la-runs { opacity: 0.75; }
`;

const HAIR = "stroke:var(--line-strong)";

interface Refs {
  readonly names: readonly string[];
  readonly x: number;
  readonly y: number;
  readonly title?: string;
  readonly inline?: "listed" | "apart";
}

function references(pen: Pen, refs: Refs): void {
  const group = pen.group("refs", { class: "la-refs" });
  let { x, y } = refs;
  if (refs.title) {
    group.text("title", x, y + 10, refs.title, { title: true });
    if (refs.inline) x += 48;
    else y += TITLE;
  }
  const names = refs.inline === "listed" ? [refs.names.join(", ")] : refs.names;
  names.forEach((name, i) => {
    group.put("path", `head-${i}`, { d: `M${x + 1} ${y + 3.5}L${x + 7} ${y + 7.5}L${x + 1} ${y + 11.5}Z`, class: "la-head", style: "fill:none;stroke-width:1.1" });
    group.text(`name-${i}`, x + 12, y + 11, name, { name: "la-name" });
    if (refs.inline) x += name.length * CHAR + 28;
    else y += PITCH;
  });
  group.sweep();
}

interface Way {
  readonly key: string;
  readonly from: string;
  readonly to: string;
  readonly up: boolean;
  readonly tone: CellTone;
}

function translate(names: readonly string[], ways: readonly Way[], h: number): DrawPart {
  const state = { names, ways };
  return {
    kind: "draw",
    id: "translate",
    h,
    state,
    draw(host, w, _h, was) {
      const before = was as typeof state | undefined;
      const pen = new Pen(host, Boolean(before));
      pen.put("style", "lens", {}, LENS);
      const runs = pen.group("runs", { class: "la-runs" });
      const tall = h > ways.length * PITCH;
      const below = tall && w < 400;
      const wide = below ? w + 6 : 276;
      ways.forEach((way, i) => {
        const y = i * PITCH;
        const old = before?.ways.find((o) => o.key === way.key);
        const same = JSON.stringify(old) === JSON.stringify(way);
        if (same) runs.put("rect", `wash-${i}`, { class: "bp-wash", x: -3, y, width: wide, height: PITCH });
        else runs.wash(`wash-${i}`, -3, y, wide, PITCH, way.tone);
        const tone = way.from ? way.tone : "muted";
        runs.text(`from-${i}`, 0, y + 11, way.from || (way.up ? "status, body" : "request"), { tone: way.from ? undefined : "muted" });
        const [a, b] = [178, 198];
        const head = way.up ? `M${a + 4} ${y + 4}L${a} ${y + 7.5}L${a + 4} ${y + 11}` : `M${b - 4} ${y + 4}L${b} ${y + 7.5}L${b - 4} ${y + 11}`;
        runs.line(`way-${i}`, `M${a} ${y + 7.5}H${b}${head}`, "stroke:var(--tone, var(--line-strong));stroke-width:1.1", tone);
        runs.text(`to-${i}`, 206, y + 11, way.to || (way.up ? "result" : "call"), { tone: way.to ? undefined : "muted" });
      });
      runs.sweep();
      if (below) references(pen, { names, x: 0, y: ways.length * PITCH, title: "imports", inline: "apart" });
      else {
        const x = tall ? w - 134 : w - 12 - Math.max(...names.map((n) => n.length)) * CHAR;
        pen.line("split", `M${x - (tall ? 10 : 4)} 0V${ways.length * PITCH}`, HAIR);
        references(pen, { names, x, y: 0 });
      }
      pen.sweep();
    },
  };
}

function api(w: World): Part[] {
  const names = imports(w.variant, "api");
  const tone = w.outcome;
  return [
    translate(
      names,
      [
        { key: "down", from: w.request, to: w.call, up: false, tone: w.request.startsWith("GET") ? "read" : "write" },
        { key: "up", from: w.response, to: w.result, up: true, tone },
      ],
      w.variant === "inverted" ? 30 : 45,
    ),
  ];
}

const resultTone = (s: Step): CellTone => (s.state === "failed" ? "fail" : s.state === "done" ? "strong" : "muted");

const stepLines = (steps: readonly Step[]): Line[] =>
  steps.map((s) => ({ key: s.key, cells: [s.text, s.result], tones: [s.state === "idle" ? "muted" : undefined, s.result ? resultTone(s) : "muted"] }));

function handler(id: string, title: string, steps: readonly Step[], names: readonly string[], layout: { wide: boolean; pitch: number; h: number }): DrawPart {
  const rows = stepLines(steps);
  const state = { title, rows, names, layout };
  return {
    kind: "draw",
    id,
    h: layout.h,
    state,
    draw(host, w, _h, was) {
      const before = was as typeof state | undefined;
      const pen = new Pen(host, Boolean(before));
      const inner = layout.wide ? 202 : w;
      const runs = pen.group("runs", { class: "la-runs" });
      const stops: Stop[] = [{ x: 0 }, { x: inner, end: true }];
      lines(runs, "step", { x: 0, y: 0, w: inner, pitch: layout.pitch }, stops, rows, before && before.title !== title ? [] : before?.rows);
      runs.sweep();
      if (names.length > 0 && layout.wide) {
        pen.line("split", `M211.5 0V${layout.h}`, HAIR);
        references(pen, { names, x: 221, y: 0, title: "imports" });
      }
      if (names.length > 0 && !layout.wide) references(pen, { names, x: 0, y: rows.length * layout.pitch, inline: "listed" });
      pen.sweep();
    },
  };
}

function booking(w: World): Part[] {
  const wide = w.variant !== "slices";
  return [handler("steps", w.operation, w.steps, imports(w.variant, "booking"), { wide, pitch: wide ? PITCH : 14, h: wide ? 60 : 71 })];
}

function refund(w: World): Part[] {
  return [handler("steps", "refund", REFUND_STEPS, imports(w.variant, "refund"), { wide: false, pitch: 14, h: 57 })];
}

function order(w: World): Part[] {
  const { asked, placed, refused } = w;
  const rows: Line[] = [
    { key: "rule", cells: [asked ? `${asked.id} sold?` : "seat sold?", asked ? (asked.sold ? "yes, refuse" : "no") : ""], tones: [asked ? undefined : "muted", refused ? "fail" : "ok"] },
    { key: "id", cells: [placed ? `Order ${placed.id}` : refused ? "no order" : "Order", placed?.seat ?? ""], tones: [placed ? "write" : "muted", "write"] },
    { key: "price", cells: ["price", placed?.price ?? ""], tones: [placed ? undefined : "muted", "write"] },
  ];
  const state = { rows };
  return [
    {
      kind: "draw",
      id: "order",
      h: 58,
      state,
      draw(host, width, _h, was) {
        const before = was as typeof state | undefined;
        const pen = new Pen(host, Boolean(before));
        const runs = pen.group("runs", { class: "la-runs" });
        lines(runs, "rule", { x: 0, y: 0, w: width, pitch: 14.5 }, [{ x: 0 }, { x: width, end: true }], rows, before?.rows);
        runs.sweep();
        const refs = pen.group("refs", { class: "la-refs" });
        refs.text("none", 0, 54.5, "imports nothing", { name: "la-name" });
        refs.sweep();
        pen.sweep();
      },
    },
  ];
}

function dataAccess(w: World): Part[] {
  const names = imports(w.variant, "orders-dal");
  const rows: Line[] = w.statements.map((s, i) => ({ key: String(i), cells: [s.call, s.sql, names.length > 0 ? "" : s.rows], tones: [undefined, s.sql.startsWith("INSERT") ? "write" : "read", "strong"] }));
  if (rows.length === 0) rows.push({ key: "0", cells: ["call", "SQL", names.length > 0 ? "" : "rows"], tones: ["muted", "muted", "muted"] });
  const state = { rows, names };
  return [
    {
      kind: "draw",
      id: "statements",
      h: 30,
      state,
      draw(host, width, _h, was) {
        const before = was as typeof state | undefined;
        const pen = new Pen(host, Boolean(before));
        const runs = pen.group("runs", { class: "la-runs" });
        lines(runs, "sql", { x: 0, y: 0, w: width, pitch: PITCH }, [{ x: 0 }, { x: 80 }, { x: width, end: true }], rows, before?.rows);
        runs.sweep();
        if (names.length > 0) references(pen, { names, x: width - 12 - names[0]!.length * CHAR, y: PITCH });
        pen.sweep();
      },
    },
  ];
}

function payments(w: World): Part[] {
  const names = imports(w.variant, "pay-client");
  const { charge } = w;
  const rows: Line[] = [
    { key: "post", cells: ["POST /charges", ""], tones: [charge ? "write" : "muted", undefined] },
    { key: "answer", cells: [charge?.amount ?? "amount", charge?.answer ?? ""], tones: [charge ? undefined : "muted", "ok"] },
  ];
  const state = { rows, names };
  return [
    {
      kind: "draw",
      id: "charge",
      h: 30,
      state,
      draw(host, width, _h, was) {
        const before = was as typeof state | undefined;
        const pen = new Pen(host, Boolean(before));
        const runs = pen.group("runs", { class: "la-runs" });
        lines(runs, "charge", { x: 0, y: 0, w: width, pitch: PITCH }, [{ x: 0 }, { x: width, end: true }], rows, before?.rows);
        runs.sweep();
        if (names.length > 0) references(pen, { names, x: width - 12 - names[0]!.length * CHAR, y: 0 });
        pen.sweep();
      },
    },
  ];
}

interface Place {
  readonly id: string;
  readonly sold: boolean;
  readonly read: boolean;
  readonly fresh: boolean;
}

const BREAK = 12;

function database(w: World): Part[] {
  const places: Place[] = w.db.all().map((s) => ({ ...s, read: w.db.read.has(s.id), fresh: w.placed?.seat === s.id && s.sold }));
  const room = w.variant === "strict" || w.variant === "relaxed" ? 2 : 1;
  const top = room > 1 ? 30 : 24;
  const last = w.db.orders.slice(-room).map((o) => ({ key: String(o.id), cells: ["orders", String(o.id), o.seat, o.price], tone: o.id === w.placed?.id ? ("write" as const) : undefined }));
  const rows: Line[] = last.map((o) => ({ key: o.key, cells: o.cells, tones: ["muted", o.tone, o.tone, o.tone] }));
  const state = { places, rows, sold: w.db.soldCount() };
  return [
    {
      kind: "draw",
      id: "tables",
      h: top + room * PITCH,
      state,
      draw(host, width, _h, was) {
        const before = was as typeof state | undefined;
        const pen = new Pen(host, Boolean(before));
        const step = (width + 1.6 - BREAK * (ROWS.length - 1)) / TOTAL;
        places.forEach((p, i) => {
          const row = Math.floor(i / PER_ROW);
          const x = row * (step * PER_ROW + BREAK) + (i % PER_ROW) * step;
          if (i % PER_ROW === 0) pen.text(`row-${row}`, x, 8, ROWS[row]!, { tone: "muted" });
          const el = pen.put("rect", `seat-${i}`, { x: x + 0.5, y: 12.5, width: step - 2.6, height: step - 2.6, rx: 1 });
          el.style.fill = p.fresh ? "var(--bp-write)" : p.sold ? "rgb(236 232 223 / 0.42)" : "none";
          el.style.stroke = p.fresh ? "var(--bp-write)" : p.read ? "var(--bp-read)" : p.sold ? "none" : "var(--line-strong)";
          const old = before?.places[i];
          if (pen.moving && old && (old.read !== p.read || old.fresh !== p.fresh)) {
            el.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 300, delay: p.fresh ? 0 : i * 6, fill: "backwards", easing: "ease-out" });
          }
        });
        lines(pen, "orders", { x: 0, y: top, w: width, pitch: PITCH }, [{ x: 0 }, { x: 56 }, { x: 104 }, { x: 170, end: true }], rows, before?.rows);
        pen.text("sold", width, top + 11, `${state.sold} of ${TOTAL} seats sold`, { end: true, tone: "muted" });
        pen.sweep();
      },
    },
  ];
}

const GRID = 20;

function mapHandler(w: World): Part[] {
  const rows = stepLines(w.mapSteps);
  const sent: readonly Seat[] = w.sent;
  const state = { rows, sent };
  return [
    {
      kind: "draw",
      id: "map",
      h: 170,
      state,
      draw(host, width, _h, was) {
        const before = was as typeof state | undefined;
        const pen = new Pen(host, Boolean(before));
        const runs = pen.group("runs", { class: "la-runs" });
        lines(runs, "step", { x: 0, y: 0, w: width, pitch: PITCH }, [{ x: 0 }, { x: width, end: true }], rows, before?.rows);
        ROWS.forEach((row, r) => {
          runs.text(`row-${row}`, 0, 49 + r * GRID, row, { tone: "muted" });
          for (let n = 0; n < PER_ROW; n++) {
            const seat = sent[r * PER_ROW + n];
            const fresh = !runs.has(`seat-${r}-${n}`);
            const el = runs.put("rect", `seat-${r}-${n}`, { x: 20.5 + n * GRID, y: 37.5 + r * GRID, width: 14, height: 14, rx: 1.5 });
            el.style.fill = seat?.sold ? "rgb(236 232 223 / 0.42)" : "none";
            el.style.stroke = seat ? (seat.sold ? "none" : "var(--bp-read)") : "var(--line)";
            if (pen.moving && !fresh && before?.sent.length === 0 && seat) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: (r * PER_ROW + n) * 8, fill: "backwards", easing: "ease-out" });
          }
        });
        runs.text("free", 0, 156, sent.length > 0 ? `${sent.filter((s) => !s.sold).length} free` : "", { tone: "read" });
        runs.text("sold", 178, 156, sent.length > 0 ? `${sent.filter((s) => s.sold).length} sold` : "", { end: true });
        runs.sweep();
        pen.sweep();
      },
    },
  ];
}

export function view(w: World): View {
  const parts: Record<string, readonly Part[]> = { api: api(w), booking: booking(w), order: order(w), "pay-client": payments(w), db: database(w) };
  if (w.variant === "slices") {
    parts.map = mapHandler(w);
    parts.refund = refund(w);
  } else parts["orders-dal"] = dataAccess(w);
  return parts;
}
