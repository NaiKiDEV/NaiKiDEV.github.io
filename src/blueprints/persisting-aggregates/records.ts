import type { RunContext } from "../kit/types";
import { ORDER, Order, plural } from "./domain";
import { Database } from "./db";
import {
  FAST,
  READ,
  WRITE,
  feeRows,
  orderRow,
  read,
  seedRows,
  send,
  stateFrom,
  sameFee,
  sameTicket,
  tableMarks,
  ticketRows,
  versioned,
  type OrderStore,
  type Session,
} from "./common";

export class RecordStore implements OrderStore {
  readonly db = new Database();

  seed(order: Order): void {
    seedRows(this.db, order);
  }

  async load(ctx: RunContext, s: Session, id: number): Promise<Order> {
    const [root, tickets, fees] = await Promise.all([
      read(ctx, "c-repo-orders", "read the order row", () => this.db.orders.get(id), (r) => (r ? `1 row, version ${r.version}` : "0 rows")),
      read(ctx, "c-repo-tickets", "read its ticket rows", () => this.db.ticketsOf(id), (r) => plural(r.length, "row")),
      read(ctx, "c-repo-fees", "read its fee rows", () => this.db.feesOf(id), (r) => plural(r.length, "row")),
    ]);
    if (!root) throw new Error(`no order ${id}`);
    await ctx.hop("c-repo-mapper", "rows to Order", { ms: FAST, tone: READ });
    const order = Order.restore(stateFrom(root, tickets, fees));
    s.version = root.version;
    s.tickets = tickets;
    s.fees = fees;
    await ctx.hop("c-repo-mapper", "Order, rules checked", { back: true, ms: FAST, tone: READ });
    return order;
  }

  async save(ctx: RunContext, s: Session, order: Order): Promise<number> {
    const now = order.state;
    await ctx.hop("c-repo-mapper", "Order to rows", { ms: FAST, tone: WRITE });
    const root = orderRow(now, 0);
    const tickets = ticketRows(now);
    const fees = feeRows(now);
    await ctx.hop("c-repo-mapper", `1 order, ${plural(tickets.length, "ticket")}, ${plural(fees.length, "fee")}`, { back: true, ms: FAST, tone: WRITE });

    const removed = s.tickets.filter((b) => !tickets.some((n) => n.number === b.number));
    const added = tickets.filter((n) => !s.tickets.some((b) => b.number === n.number));
    const changed = tickets.filter((n) => s.tickets.some((b) => b.number === n.number && !sameTicket(b, n)));
    const feesSame = fees.length === s.fees.length && fees.every((f, i) => sameFee(f, s.fees[i]!));

    const tx = this.db.begin();
    const version = await versioned(ctx, tx, "c-repo-orders", now.id, s.version, () =>
      s.version === null ? tx.insertOrder({ ...root, version: 1 }) : tx.updateOrder(root, s.version!),
    );

    if (added.length) await send(ctx, "c-repo-tickets", `insert ${plural(added.length, "ticket row")}`, () => added.map((t) => tx.insertTicket(t)).length);
    for (const t of changed) await send(ctx, "c-repo-tickets", `update ticket ${t.number}, price ${t.price_amount}`, () => tx.updateTicket(t));
    for (const t of removed) await send(ctx, "c-repo-tickets", `delete ticket ${t.number}, no longer in the order`, () => tx.deleteTicket(now.id, t.number));
    if (feesSame) ctx.note("fees unchanged by value, fee rows left alone", WRITE);
    else if (s.fees.length === 0) await send(ctx, "c-repo-fees", `insert ${plural(fees.length, "fee row")}`, () => fees.map((f) => tx.insertFee(f)).length);
    else
      await send(ctx, "c-repo-fees", `delete ${plural(s.fees.length, "fee row")}, insert ${fees.length}`, () => {
        tx.deleteFeesOf(now.id);
        return fees.map((f) => tx.insertFee(f)).length;
      });

    tx.commit();
    s.version = version;
    s.tickets = tickets;
    s.fees = fees;
    ctx.note(`commit, the order is at version ${version}`, "ok");
    for (const [piece, text] of Object.entries(this.marks())) ctx.mark(piece, text);
    return version;
  }

  marks(): Record<string, string> {
    return tableMarks(this.db, ORDER);
  }
}
