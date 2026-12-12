import type { RunContext, Tone } from "../kit/types";
import { Fee, Money, Order, SeatId, plural, type OrderState } from "./domain";
import { VersionConflict, type Database, type FeeRow, type OrderRow, type TicketRow, type Transaction } from "./db";

export const FAST = 110;
export const DB = 150;

export interface Session {
  version: number | null;
  snapshot: OrderState | null;
  tickets: readonly TicketRow[];
  fees: readonly FeeRow[];
}

export const session = (): Session => ({ version: null, snapshot: null, tickets: [], fees: [] });

export interface OrderStore {
  readonly db: Database;
  seed(order: Order): void;
  load(ctx: RunContext, s: Session, id: number): Promise<Order>;
  save(ctx: RunContext, s: Session, order: Order): Promise<number>;
  marks(): Record<string, string>;
}

export const READ: Tone = "read";
export const WRITE: Tone = "write";

export async function read<T>(
  ctx: RunContext,
  arrow: string,
  ask: string,
  fetch: () => T,
  answer: (value: T) => string,
): Promise<T> {
  await ctx.hop(arrow, ask, { ms: DB, tone: READ });
  const value = fetch();
  await ctx.hop(arrow, answer(value), { back: true, ms: DB, tone: READ });
  return value;
}

export async function send(ctx: RunContext, arrow: string, label: string, run: () => number): Promise<number> {
  await ctx.hop(arrow, label, { ms: DB, tone: WRITE });
  return run();
}

export async function versioned(
  ctx: RunContext,
  tx: Transaction,
  arrow: string,
  id: number,
  expected: number | null,
  write: () => Promise<number>,
): Promise<number> {
  const label = expected === null ? "insert the order at version 1" : `update the order if still at version ${expected}`;
  await ctx.hop(arrow, label, { ms: DB, tone: WRITE });
  const n = await write();
  if (n === 1) return expected === null ? 1 : expected + 1;
  const actual = tx.version(id);
  tx.rollback();
  await ctx.hop(arrow, `no row matched, the order is at version ${actual}, rolled back`, { back: true, ms: DB, tone: "fail" });
  throw new VersionConflict(expected ?? 0, actual);
}

export function orderRow(state: OrderState, version: number): OrderRow {
  return {
    id: state.id,
    performance_id: state.performance,
    status: state.status,
    total_amount: state.total.amount,
    total_currency: state.total.currency,
    version,
  };
}

export function ticketRows(state: OrderState): TicketRow[] {
  return state.tickets.map((t) => ({
    order_id: state.id,
    number: t.number,
    seat: String(t.seat),
    price_amount: t.price.amount,
    price_currency: t.price.currency,
  }));
}

export function feeRows(state: OrderState): FeeRow[] {
  return state.fees.map((f, i) => ({
    order_id: state.id,
    position: i + 1,
    name: f.name,
    price_amount: f.price.amount,
    price_currency: f.price.currency,
  }));
}

export function stateFrom(order: OrderRow, tickets: readonly TicketRow[], fees: readonly FeeRow[]): OrderState {
  if (order.status !== "awaiting payment" && order.status !== "paid") throw new Error(`unknown status ${order.status}`);
  return {
    id: order.id,
    performance: order.performance_id,
    status: order.status,
    total: Money.of(order.total_amount, order.total_currency),
    tickets: tickets.map((t) => ({ number: t.number, seat: SeatId.parse(t.seat), price: Money.of(t.price_amount, t.price_currency) })),
    fees: fees.map((f) => new Fee(f.name, Money.of(f.price_amount, f.price_currency))),
  };
}

export const sameTicket = (a: TicketRow, b: TicketRow): boolean =>
  a.seat === b.seat && a.price_amount === b.price_amount && a.price_currency === b.price_currency;

export const sameFee = (a: FeeRow, b: FeeRow): boolean =>
  a.name === b.name && a.price_amount === b.price_amount && a.price_currency === b.price_currency;

export const sameRoot = (a: OrderRow, b: OrderRow): boolean =>
  a.status === b.status && a.total_amount === b.total_amount && a.total_currency === b.total_currency && a.performance_id === b.performance_id;

export function tableMarks(db: Database, id: number): Record<string, string> {
  const row = db.orders.get(id);
  return {
    "t-orders": row ? `1 row, version ${row.version}` : "0 rows",
    "t-tickets": plural(db.ticketsOf(id).length, "row"),
    "t-fees": plural(db.feesOf(id).length, "row"),
  };
}

export function seedRows(db: Database, order: Order): void {
  const state = order.state;
  db.orders.set(state.id, orderRow(state, 1));
  for (const t of ticketRows(state)) db.tickets.set(`${t.order_id}:${t.number}`, t);
  for (const f of feeRows(state)) db.fees.set(`${f.order_id}:${f.position}`, f);
}
