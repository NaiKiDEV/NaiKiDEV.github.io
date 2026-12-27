import type { RunContext, Tone } from "../kit/types";
import { VersionConflict, type Database, type FeeRow, type OrderRow, type TicketRow, type Transaction } from "./db";
import type { Desk, Session } from "./desk";
import { Fee, Money, SeatId, plural, type Order, type OrderState } from "./domain";

export const WEB = 340;
export const CALL = 220;
const DB = 380;

export const READ: Tone = "read";
export const WRITE: Tone = "write";

export interface OrderStore {
  readonly db: Database;
  readonly desk: Desk;
  seed(order: Order): void;
  damage(total: string): void;
  load(ctx: RunContext, s: Session, id: number): Promise<Order>;
  save(ctx: RunContext, s: Session, order: Order): Promise<number>;
}

export async function read<T>(ctx: RunContext, arrow: string, what: string, fetch: () => T, answer: (value: T) => string): Promise<T> {
  await ctx.hop(arrow, `read ${what}`, { ms: DB, tone: READ, carry: `read ${what}` });
  const value = fetch();
  await ctx.hop(arrow, answer(value), { back: true, ms: DB, tone: READ, carry: answer(value) });
  return value;
}

export async function send(ctx: RunContext, arrow: string, text: string, run: () => void): Promise<void> {
  await ctx.hop(arrow, text, { ms: DB, tone: WRITE, carry: text });
  run();
}

export async function versioned(ctx: RunContext, desk: Desk, tx: Transaction, arrow: string, s: Session, id: number, write: () => Promise<number>): Promise<number> {
  const expected = s.version;
  const label = expected === null ? "insert the order at version 1" : `update the order if still at version ${expected}`;
  await ctx.hop(arrow, label, { ms: DB, tone: WRITE, carry: expected === null ? "insert order, version 1" : `update if version ${expected}` });
  const n = await write();
  if (n === 1) {
    desk.end(s, "not committed", "muted");
    return expected === null ? 1 : expected + 1;
  }
  const actual = tx.version(id);
  tx.rollback();
  ctx.mark("t-orders", "0 rows matched", "fail");
  await ctx.hop(arrow, `no row matched, the order is at version ${actual}, rolled back`, { back: true, ms: DB, tone: "fail", carry: "0 rows" });
  desk.end(s, `refused, now ${actual}`, "fail");
  throw new VersionConflict(expected ?? 0, actual);
}

export async function commit(ctx: RunContext, store: OrderStore, s: Session, tx: Transaction, arrow: string, version: number): Promise<void> {
  await ctx.hop(arrow, "commit", { ms: DB, tone: WRITE, carry: "commit" });
  tx.commit();
  committed(ctx, store, s, version, ["orders", "tickets", "fees"]);
}

export function committed(ctx: RunContext, { desk, db }: OrderStore, s: Session, version: number, tables: readonly string[]): void {
  s.saved = version;
  desk.end(s, `saved as ${version}`, "write");
  for (const table of tables) ctx.mark(`t-${table}`, written(db, table), db.changes.some((c) => c.table === table) ? "write" : undefined);
}

function written(db: Database, table: string): string {
  const count = (verb: string): number => db.changes.filter((c) => c.table === table && c.verb === verb).length;
  const parts = [
    ["update", "updated"],
    ["delete", "deleted"],
    ["insert", "inserted"],
  ].flatMap(([verb, done]) => (count(verb!) ? [`${count(verb!)} ${done}`] : []));
  return parts.join(", ") || "not touched";
}

export const rowsRead = (rows: readonly unknown[]): string => plural(rows.length, "row");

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

export function seedRows(db: Database, order: Order): void {
  const state = order.state;
  db.orders.set(state.id, orderRow(state, 1));
  for (const t of ticketRows(state)) db.tickets.set(t.number, t);
  for (const f of feeRows(state)) db.fees.set(f.position, f);
}

export function damageRow(db: Database, id: number, total: string): void {
  const row = db.orders.get(id);
  if (row) db.orders.set(id, { ...row, total_amount: total });
}
