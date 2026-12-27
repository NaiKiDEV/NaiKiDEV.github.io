import { svg } from "../kit/sheets";
import type { CellTone, DrawPart, Part } from "../kit/types";
import type { Rules, Session } from "./desk";
import { addUp, type Money, type OrderState } from "./domain";
import { CHILD_PITCH, ORDER_PITCH } from "./layout";
import { CHAR, LINE, appear, box, changedKeys, fieldWidth, flash, glyph, struct, structWidth, words, type Area, type Glyph } from "./pen";

const VALUE_X = 72;
const SEAT_X = 20;
const WAS_X = 158;

interface Line {
  readonly key: string;
  readonly name: string;
  readonly text?: string;
  readonly glyph?: Glyph;
  readonly seat?: readonly string[];
  readonly money?: readonly string[];
  readonly was?: string;
  readonly tone?: CellTone;
  readonly gone?: boolean;
  readonly wired?: boolean;
}

interface Lines {
  readonly pitch: number;
  readonly lines: readonly Line[];
}

function paint(line: Line, y: number, w: number): SVGElement[] {
  const tone = line.gone ? "muted" : line.tone;
  const parts = words(0, y, line.name, { sans: true, tone: line.gone ? "muted" : undefined });
  if (line.seat) parts.push(...struct(SEAT_X, y, line.seat, line.gone ? "muted" : undefined));
  if (line.money) parts.push(...struct(VALUE_X, y, line.money, tone));
  if (line.glyph) parts.push(glyph(line.glyph, VALUE_X, y));
  if (line.text) parts.push(...words(VALUE_X + (line.glyph ? 13 : 0), y, line.text, { tone }));
  if (line.was) parts.push(...words(WAS_X, y, line.was, { tone: "muted", struck: true }));
  if (line.gone) parts.push(svg("line", { class: "bp-strike", x1: -2, x2: w, y1: y, y2: y }));
  const end = line.was ? WAS_X + line.was.length * CHAR : line.money ? VALUE_X + structWidth(line.money) : VALUE_X + (line.text ?? "").length * CHAR;
  if (line.wired && !line.gone) parts.push(svg("line", { x1: end + 6, x2: w + 3, y1: y, y2: y, stroke: line.tone === "write" ? "var(--bp-write)" : LINE }));
  return parts;
}

function draw(host: SVGGElement, w: number, state: Lines, before: Lines | undefined): void {
  const changed = changedKeys(before?.lines, state.lines);
  const had = new Set((before?.lines ?? []).map((l) => l.key));
  const old: SVGElement[] = [];
  const fresh: SVGElement[] = [];
  const washed: Area[] = [];
  state.lines.forEach((line, i) => {
    const y = (i + 0.5) * state.pitch;
    (before && !had.has(line.key) ? fresh : old).push(...paint(line, y, w));
    if (changed.has(line.key)) washed.push({ x: -3, y: y - state.pitch / 2, w: w + 6, h: state.pitch, tone: line.gone ? undefined : line.tone });
  });
  host.replaceChildren(...old);
  appear(host, fresh);
  flash(host, washed);
}

function linesPart(id: string, pitch: number, count: number, lines: readonly Line[]): DrawPart {
  const state: Lines = { pitch, lines };
  return { kind: "draw", id, h: pitch * count, state, draw: (host, w, _h, before) => draw(host, w, state, before as Lines | undefined) };
}

const pair = (m: Money): string[] => [m.amount, m.currency];

function rulesLine(rules: Rules, state: OrderState | null): Line {
  const base = { key: "rules", name: "rules" };
  if (rules === "none" || !state) return base;
  if (rules === "checked") return { ...base, glyph: "pass", text: "checked", tone: "ok" };
  if (rules === "skipped") return { ...base, glyph: "open", text: "not run", tone: "muted" };
  return { ...base, glyph: "fail", text: `adds to ${addUp(state)}`, tone: "fail" };
}

function orderLines(s: Session, versioned: boolean): Line[] {
  const now = s.order?.state ?? null;
  const was = s.loaded;
  const rules = rulesLine(s.rules, now ?? was);
  const held = s.saved ?? s.version;
  const version: Line[] = versioned ? [{ key: "version", name: "version", ...(now && held !== null ? { text: String(held), wired: true, ...(s.saved ? { tone: "write" as const } : {}) } : {}) }] : [];
  if (!now) return [{ key: "id", name: "id" }, { key: "performance", name: "performance" }, { key: "status", name: "status" }, { key: "total", name: "total" }, ...version, rules];
  const edited = !addUp(now).equals(now.total);
  const repriced = was !== null && !was.total.equals(now.total);
  const wired = was !== null || s.wired;
  return [
    { key: "id", name: "id", text: String(now.id), wired },
    { key: "performance", name: "performance", text: String(now.performance), wired },
    { key: "status", name: "status", text: now.status, wired, ...(was && was.status !== now.status ? { tone: "write" as const } : {}) },
    {
      key: "total",
      name: "total",
      money: pair(now.total),
      wired,
      ...(repriced ? { was: was.total.amount, tone: "write" as const } : {}),
      ...(edited ? { tone: "fail" as const } : {}),
    },
    ...version,
    rules,
  ];
}

function ticketLines(s: Session): Line[] {
  const now = s.order?.state.tickets ?? [];
  const old = s.order ? (s.loaded?.tickets ?? []) : [];
  const numbers = [...new Set([...old, ...now].map((t) => t.number))].sort((a, b) => a - b);
  return numbers.map((n): Line => {
    const t = now.find((x) => x.number === n);
    const b = old.find((x) => x.number === n);
    const shown = (t ?? b)!;
    const line = { key: String(n), name: String(n), seat: [shown.seat.row, String(shown.seat.number)], money: pair(shown.price), wired: s.loaded !== null || s.wired };
    if (!t) return { ...line, gone: true };
    return b && !b.price.equals(t.price) ? { ...line, was: b.price.amount, tone: "write" } : line;
  });
}

function feeLines(s: Session): Line[] {
  const now = s.order?.state.fees ?? [];
  const old = s.order ? (s.loaded?.fees ?? []) : [];
  return Array.from({ length: Math.max(now.length, old.length) }, (_, i): Line => {
    const fee = (now[i] ?? old[i])!;
    return { key: String(i), name: fee.name, money: pair(fee.price), wired: s.loaded !== null || s.wired, ...(now[i] ? {} : { gone: true }) };
  });
}

interface Stored {
  readonly fields: readonly string[];
  readonly cells: readonly string[];
  readonly nested: boolean;
}

const TOP = 8;
const LOW = 36;

function drawStored(host: SVGGElement, state: Stored, before: Stored | undefined): void {
  if (state.fields.length === 0) {
    host.replaceChildren();
    return;
  }
  const parts = struct(0.5, TOP, state.fields);
  const centres = (list: readonly string[], gap: number): number[] => {
    let x = 0.5;
    return list.map((text) => {
      const at = x + fieldWidth(text) / 2;
      x += fieldWidth(text) + gap;
      return at;
    });
  };
  const from = centres(state.fields, 0);
  const gap = state.nested ? 0 : 4;
  const to = centres(state.cells, gap);
  from.forEach((x, i) => {
    const end = to[Math.min(i, to.length - 1)]!;
    parts.push(svg("path", { d: `M${x} ${TOP + 8}C${x} ${TOP + 15} ${end} ${LOW - 15} ${end} ${LOW - 8}`, fill: "none", stroke: LINE }));
  });
  if (state.nested) parts.push(box(0.5, LOW - 7.5, structWidth(state.cells), 15));
  state.cells.forEach((text, i) => {
    const w = fieldWidth(text);
    if (!state.nested) parts.push(box(to[i]! - w / 2, LOW - 7.5, w, 15));
    parts.push(...words(to[i]! - w / 2 + 5, LOW, text));
  });
  host.replaceChildren(...parts);
  if (before && JSON.stringify(before) !== JSON.stringify(state)) flash(host, [{ x: -3, y: 0, w: 90, h: 44 }]);
}

function storedPart(id: string, state: Stored): DrawPart {
  return { kind: "draw", id, h: 44, state, draw: (host, _w, _h, before) => drawStored(host, state, before as Stored | undefined) };
}

export function objectParts(s: Session, variant: string): Record<string, readonly Part[]> {
  const tickets = s.order?.state.tickets ?? [];
  const last = tickets[tickets.length - 1];
  const nested = variant === "document";
  return {
    order: [linesPart("fields", ORDER_PITCH, 6, orderLines(s, variant === "mapped"))],
    ticket: [linesPart("tickets", CHILD_PITCH, 2, ticketLines(s))],
    fee: [linesPart("fees", CHILD_PITCH, 2, feeLines(s))],
    seatid: [storedPart("seat", { fields: last ? [last.seat.row, String(last.seat.number)] : [], cells: last ? [String(last.seat)] : [], nested })],
    money: [storedPart("price", { fields: last ? pair(last.price) : [], cells: last ? pair(last.price) : [], nested })],
  };
}
