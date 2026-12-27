import type { CellTone } from "../kit/types";
import { Ink } from "../kit/ink";
import type { Module, Use } from "./data";

export interface Line {
  readonly key: string;
  readonly name: string;
  readonly value: string;
  readonly tone?: CellTone;
}

export interface TicketState {
  readonly code?: string;
  readonly seat?: string;
  readonly seatName?: string;
  readonly corner?: string;
  readonly lines: readonly Line[];
}

const STUB = 36;
const PITCH = 15;
const BIG = 22;

export const ticketHeight = (lines: number): number => STUB + 5 + lines * PITCH;

function bars(code: string, w: number): string {
  const widths = [...code].flatMap((c) => [0, 1, 2, 3, 4, 5].map((bit) => 1 + ((c.charCodeAt(0) >> bit) & 1)));
  const unit = w / widths.reduce((sum, n) => sum + n, 0);
  let x = 0;
  let d = "";
  widths.forEach((n, i) => {
    if (i % 2 === 0) d += `M${(x * unit).toFixed(1)} 0h${(n * unit).toFixed(1)}v16h-${(n * unit).toFixed(1)}z`;
    x += n;
  });
  return d;
}

export function drawTicket(host: SVGGElement, w: number, state: TicketState, before: TicketState | undefined): void {
  const ink = new Ink(host, before !== undefined);
  if (state.code !== undefined) {
    const known = state.code !== "";
    ink.put("bars", "path", { d: known ? bars(state.code, w) : `M0 15.5H${w}`, style: known ? "fill:var(--text-soft);stroke:none" : "fill:none;stroke:var(--line-strong);stroke-dasharray:3 3" });
    ink.text("code", w / 2, 29, known ? state.code : "no such ticket", { middle: true, tone: known ? "strong" : "muted" });
    if (before && before.code !== state.code) ink.arrive("bars", 0, -5);
  } else {
    const seat = state.seat ?? "";
    ink.text("seat", 0, 22, seat, { size: BIG, tone: "strong" });
    ink.text("seatName", seat.length * BIG * 0.6 + 7, 22, state.seatName ?? "", { tone: before && before.seatName !== state.seatName ? "write" : "muted" });
    ink.text("corner", w, 22, state.corner ?? "", { end: true });
    if (before && before.seat !== state.seat) ink.arrive("seat", 0, -5);
  }
  ink.line("tear", `M-12 ${STUB}H${w + 12}`, { dash: "2 4" });
  state.lines.forEach((line, i) => {
    const y = STUB + 5 + i * PITCH;
    const old = before?.lines.find((l) => l.key === line.key);
    ink.wash(`w${line.key}`, -3, y, w + 6, PITCH, before !== undefined && (old?.value !== line.value || old.name !== line.name), line.tone);
    ink.text(`n${line.key}`, 0, y + 11, line.name, { tone: "muted" });
    ink.text(`v${line.key}`, w, y + 11, line.value, { tone: line.tone, end: true });
  });
  ink.done();
}

export interface Row extends Line {
  readonly group: boolean;
  readonly use: Readonly<Record<Module, Use | "">>;
  readonly fresh: readonly Module[];
}

export interface RecordState {
  readonly rows: readonly Row[];
}

const SIZE = 12;
const NAMES: readonly { module: Module; label: string; x: (w: number) => number }[] = [
  { module: "sales", label: "Sales", x: () => 15 },
  { module: "payments", label: "Payments", x: () => 64 },
  { module: "entry", label: "Entry", x: (w) => w - 68 },
  { module: "catalogue", label: "Catalogue", x: (w) => w - 22 },
];

export const RECORD_PITCH = 22;

export function drawRecord(host: SVGGElement, w: number, state: RecordState, before: RecordState | undefined): void {
  const ink = new Ink(host, before !== undefined);
  for (const n of NAMES) ink.text(`h${n.module}`, n.x(w), 10, n.label, { middle: true, title: true });
  const left = 100;
  const right = w - 94;
  state.rows.forEach((row, i) => {
    const y = 18 + i * RECORD_PITCH;
    const old = before?.rows.find((r) => r.key === row.key);
    ink.line(`l${row.key}`, `M0 ${y + 0.5}H${w}`, row.group ? {} : { faint: true });
    ink.wash(`w${row.key}`, left - 6, y + 2, right - left + 12, RECORD_PITCH - 3, before !== undefined && old?.value !== row.value, row.tone);
    ink.text(`n${row.key}`, left, y + 15, row.name, { tone: "muted" });
    ink.text(`v${row.key}`, right, y + 15, row.value, { end: true, tone: row.tone });
    for (const n of NAMES) {
      const use = row.use[n.module];
      const fresh = row.fresh.includes(n.module);
      const x = n.x(w) - SIZE / 2;
      const key = `${n.module}.${row.key}`;
      if (!use) {
        ink.put(`d${key}`, "circle", { cx: x + SIZE / 2, cy: y + RECORD_PITCH / 2, r: 1, style: "fill:var(--line-strong)" });
        continue;
      }
      ink.wash(`u${key}`, x - 3, y + 2, SIZE + 6, RECORD_PITCH - 3, fresh && !old?.fresh.includes(n.module), use);
      ink.square(key, x, y + (RECORD_PITCH - SIZE) / 2, SIZE, SIZE, use === "write" ? "full" : "half", fresh ? use : "muted");
    }
  });
  const y = 18 + state.rows.length * RECORD_PITCH;
  ink.line("end", `M0 ${y + 0.5}H${w}`);
  ink.square("lw", left, y + 9, SIZE, SIZE, "full", "write");
  ink.text("lwt", left + 18, y + 19, "writes", { title: true });
  ink.square("lr", left + 68, y + 9, SIZE, SIZE, "half", "read");
  ink.text("lrt", left + 86, y + 19, "reads", { title: true });
  ink.done();
}
