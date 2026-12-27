import type { CellTone, DrawPart } from "../kit/types";
import { feeRows, ticketRows } from "./common";
import type { FeeRow, TicketRow } from "./db";
import type { Desk, Session } from "./desk";
import { diffFees, diffTickets, sameList } from "./diff";
import { jsonY } from "./document-view";
import type { OrderState } from "./domain";
import { columnY, feeRowY, feeY, feesHeadY, inside, mapper, orderY, ticketRowY, ticketY, ticketsHeadY, tracker } from "./layout";
import { CHAR } from "./pen";
import { wiresPart, type Compared, type Wire } from "./wires-view";

const TOP = inside(tracker);
const DEPTH = mapper.h - 39;
const local = (y: number): number => y - TOP;

const wired = (s: Session): boolean => s.order !== null && (s.loaded !== null || s.wired);

function childWires(prefix: string, before: readonly number[], now: readonly number[], changed: ReadonlySet<number>, from: readonly number[], to: readonly number[], on: boolean): Wire[] {
  const all = [...new Set([...before, ...now])].sort((a, b) => a - b);
  return all.map((n, i): Wire => ({ key: `${prefix} ${n}`, from: local(from[i]!), to: [local(to[i]!)], on: on && now.includes(n), ...(changed.has(n) ? { tone: "write" as const } : {}) }));
}

interface Mapped {
  readonly was: OrderState | null;
  readonly now: OrderState | null;
  readonly tickets: { readonly before: readonly TicketRow[]; readonly now: readonly TicketRow[] };
  readonly fees: { readonly before: readonly FeeRow[]; readonly now: readonly FeeRow[] };
}

function mappedOf(s: Session): Mapped {
  const now = s.order?.state ?? null;
  return {
    was: s.loaded,
    now,
    tickets: { before: s.loaded ? ticketRows(s.loaded) : [], now: now ? ticketRows(now) : [] },
    fees: { before: s.loaded ? feeRows(s.loaded) : [], now: now ? feeRows(now) : [] },
  };
}

const positions = (list: readonly FeeRow[]): number[] => list.map((f) => f.position);
const numbers = (list: readonly TicketRow[]): number[] => list.map((t) => t.number);

function rowWires(s: Session, versioned: boolean): Wire[] {
  const { was, now, tickets, fees } = mappedOf(s);
  const on = wired(s);
  const [idY, performanceY, statusY, totalY, versionY] = orderY as [number, number, number, number, number, number];
  const [toId, toPerformance, toStatus, toAmount, toCurrency, toVersion] = columnY.map(local) as [number, number, number, number, number, number];
  const tone = (changed: boolean): { tone?: CellTone } => (changed ? { tone: "write" } : {});
  const repriced = tickets.now.filter((t) => tickets.before.some((b) => b.number === t.number && b.price_amount !== t.price_amount)).map((t) => t.number);
  return [
    { key: "id", from: local(idY), to: [toId], on },
    { key: "performance", from: local(performanceY), to: [toPerformance], on },
    { key: "status", from: local(statusY), to: [toStatus], on, ...tone(Boolean(was && now && was.status !== now.status)) },
    { key: "total", from: local(totalY), to: [toAmount, toCurrency], on, ...tone(Boolean(was && now && !was.total.equals(now.total))) },
    ...(versioned ? [{ key: "version", from: local(versionY), to: [toVersion], on }] : []),
    ...childWires("ticket", numbers(tickets.before), numbers(tickets.now), new Set(repriced), ticketY, ticketRowY, on),
    ...childWires("fee", positions(fees.before), positions(fees.now), new Set(), feeY, feeRowY, on),
  ];
}

const plain = (was: string, now: string): string => (was === now ? "same" : now);
const short = (status: string): string => status.split(" ")[0]!;

function compared(s: Session, whole: boolean): Compared[] {
  const { was, now, tickets, fees } = mappedOf(s);
  if (!was && !s.compared) return [];
  const [, performanceAt, statusAt, amountAt, currencyAt, versionAt] = columnY.map(local) as [number, number, number, number, number, number];
  const after = s.compared ? now : null;
  const pick = (get: (o: OrderState) => string): { was: string; now: string } => {
    const old = was ? get(was) : "none";
    return { was: old, now: after ? plain(old, get(after)) : "" };
  };
  const ticketDiff = diffTickets(tickets.before, tickets.now);
  const feeDiff = diffFees(fees.before, fees.now);
  const listSame = sameList(fees.before, fees.now);
  const child = <T extends TicketRow | FeeRow>(prefix: string, before: readonly T[], next: readonly T[], n: (row: T) => number, ys: readonly number[], verb: (n: number) => string): Compared[] =>
    [...new Set([...before, ...(after ? next : [])].map(n))]
      .sort((a, b) => a - b)
      .map((key, i) => {
        const old = before.find((x) => n(x) === key)?.price_amount ?? "none";
        const fresh = next.find((x) => n(x) === key)?.price_amount ?? "gone";
        return { key: `${prefix} ${key}`, y: local(ys[i]!), was: old, now: after ? plain(old, fresh) : "", verb: after && !whole ? verb(key) : "" };
      });
  const ticketVerb = (n: number): string => {
    if (ticketDiff.added.some((t) => t.number === n)) return "insert";
    if (ticketDiff.changed.some((t) => t.number === n)) return "update";
    return ticketDiff.removed.some((t) => t.number === n) ? "delete" : "";
  };
  const feeVerb = (n: number): string => (feeDiff.added.some((f) => f.position === n) ? "insert" : feeDiff.removed.some((f) => f.position === n) ? "delete" : "");
  const version = s.version === null ? "none" : String(s.version);
  const listNow = (row: Compared): Compared => (whole && after && !listSame && row.now === "same" ? { ...row, now: row.was } : row);
  return [
    { key: "performance", y: performanceAt, ...pick((o) => String(o.performance)), verb: "" },
    { key: "status", y: statusAt, ...pick((o) => short(o.status)), verb: "" },
    { key: "amount", y: amountAt, ...pick((o) => o.total.amount), verb: "" },
    ...(whole ? [{ key: "currency", y: currencyAt, ...pick((o) => o.total.currency), verb: "" }] : []),
    { key: "version", y: versionAt, was: version, now: after ? String((s.version ?? 0) + 1) : "", verb: "" },
    ...child("ticket", tickets.before, tickets.now, (t) => t.number, ticketRowY, ticketVerb),
    ...child("fee", fees.before, fees.now, (f) => f.position, feeRowY, feeVerb).map(listNow),
  ];
}

const COMPARE_X = [40, 98, 156] as const;

function around(wires: readonly Wire[], rows: readonly Compared[]): Wire[] {
  const ends = new Map(rows.map((row) => [row.y, Math.max(...[row.was, row.now, row.verb].map((text, i) => (text ? COMPARE_X[i]! + text.length * CHAR + 6 : 0)))]));
  ends.set(local(columnY[0]!), COMPARE_X[1] + 26);
  return wires.map((wire) => ({ ...wire, ...(ends.has(wire.to[0]!) ? { resume: ends.get(wire.to[0]!)! } : {}) }));
}

export function trackerPart(desk: Desk): DrawPart {
  const s = desk.shown;
  const rows = compared(s, false);
  const heads = [columnY[0]!, ticketsHeadY, feesHeadY].map((y) => ({
    y: local(y),
    texts: [
      { x: COMPARE_X[0], text: "loaded" },
      { x: COMPARE_X[1], text: "now" },
    ],
  }));
  return wiresPart(DEPTH, {
    wires: around(rowWires(s, true), rows),
    bend: 34,
    columns: COMPARE_X,
    rows,
    heads,
    passes: desk.passes,
    way: desk.way,
  });
}

export function mapperPart(desk: Desk): DrawPart {
  return wiresPart(DEPTH, { wires: rowWires(desk.shown, false), bend: 53, passes: desk.passes, way: desk.way });
}

export function rowsPart(desk: Desk): DrawPart {
  const frame = (from: number, to: number) => ({ y: local(from) - 7.5, h: to - from + 15 });
  const { tickets, fees } = mappedOf(desk.shown);
  const rows = compared(desk.shown, true);
  const count = (prefix: string): number => rows.filter((r) => r.key.startsWith(prefix)).length;
  const differs = desk.shown.compared && !sameList(fees.before, fees.now);
  return wiresPart(DEPTH, {
    columns: [0, 56, 0],
    rows,
    heads: [
      { y: local(columnY[0]!), texts: [{ x: 0, text: "OrderRow" }] },
      { y: local(ticketsHeadY), texts: [{ x: 0, text: "TicketRow" }, ...(tickets.before.length ? [{ x: 58, text: "by key" }] : [])] },
      { y: local(feesHeadY), texts: [{ x: 0, text: "FeeRow" }, ...(fees.before.length ? [{ x: 44, text: differs ? "list differs" : "as a list" }] : [])] },
    ],
    frames: rows.length ? [frame(columnY[1]!, columnY[5]!), ...ticketRowY.slice(0, count("ticket")).map((y) => frame(y, y)), ...feeRowY.slice(0, count("fee")).map((y) => frame(y, y))] : [],
  });
}

export function serializerPart(desk: Desk): DrawPart {
  const s = desk.shown;
  const now = s.order?.state;
  const old = s.loaded;
  const on = wired(s);
  const single = (key: string, from: number, to: number): Wire => ({ key, from: local(from), to: [local(to)], on });
  const items = (key: string, count: number, kept: number, from: readonly number[], to: readonly number[]): Wire[] =>
    Array.from({ length: count }, (_, i) => ({ ...single(`${key} ${i}`, from[i]!, to[i]!), on: on && i < kept }));
  return wiresPart(DEPTH, {
    wires: [
      single("id", orderY[0]!, jsonY.id),
      single("performance", orderY[1]!, jsonY.performance),
      single("status", orderY[2]!, jsonY.status),
      single("total", orderY[3]!, jsonY.total),
      ...items("ticket", Math.max(now?.tickets.length ?? 0, old?.tickets.length ?? 0), now?.tickets.length ?? 0, ticketY, jsonY.tickets),
      ...items("fee", Math.max(now?.fees.length ?? 0, old?.fees.length ?? 0), now?.fees.length ?? 0, feeY, jsonY.fees),
    ],
    bend: 83,
    passes: desk.passes,
    way: desk.way,
  });
}
