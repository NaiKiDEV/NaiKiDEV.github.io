import type { RunContext } from "../kit/types";
import { ORDER, Order, Ticket, plural, type OrderState } from "./domain";
import { Database, VersionConflict } from "./db";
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
  sameRoot,
  sameTicket,
  tableMarks,
  ticketRows,
  versioned,
  type OrderStore,
  type Session,
} from "./common";

function materialise(state: OrderState): Order {
  const order = Object.create(Order.prototype) as Order;
  Object.assign(order, {
    id: state.id,
    performance: state.performance,
    status: state.status,
    total: state.total,
    tickets: state.tickets.map((t) => new Ticket(t.number, t.seat, t.price)),
    fees: [...state.fees],
  });
  return order;
}

export class MappedStore implements OrderStore {
  readonly db = new Database();

  seed(order: Order): void {
    seedRows(this.db, order);
  }

  async load(ctx: RunContext, s: Session, id: number): Promise<Order> {
    await ctx.hop("c-repo-tracker", "find the order with its tickets and fees", { ms: FAST, tone: READ });
    const [root, tickets, fees] = await Promise.all([
      read(ctx, "c-tracker-orders", "read the order row", () => this.db.orders.get(id), (r) => (r ? `1 row, version ${r.version}` : "0 rows")),
      read(ctx, "c-tracker-tickets", "read its ticket rows", () => this.db.ticketsOf(id), (r) => plural(r.length, "row")),
      read(ctx, "c-tracker-fees", "read its fee rows", () => this.db.feesOf(id), (r) => plural(r.length, "row")),
    ]);
    if (!root) throw new Error(`no order ${id}`);
    const order = materialise(stateFrom(root, tickets, fees));
    s.version = root.version;
    s.snapshot = order.state;
    ctx.note("Order filled in field by field, its rules not run", READ);
    await ctx.hop("c-repo-tracker", "Order, now tracked", { back: true, ms: FAST, tone: READ });
    return order;
  }

  async save(ctx: RunContext, s: Session, order: Order): Promise<number> {
    await ctx.hop("c-repo-tracker", "save what changed", { ms: FAST, tone: WRITE });
    const now = order.state;
    const before = s.snapshot;
    const tx = this.db.begin();
    const root = orderRow(now, 0);
    const ticketsNow = ticketRows(now);
    const feesNow = feeRows(now);
    const ticketsBefore = before ? ticketRows(before) : [];
    const feesBefore = before ? feeRows(before) : [];

    const removedTickets = ticketsBefore.filter((b) => !ticketsNow.some((n) => n.number === b.number));
    const addedTickets = ticketsNow.filter((n) => !ticketsBefore.some((b) => b.number === n.number));
    const changedTickets = ticketsNow.filter((n) => ticketsBefore.some((b) => b.number === n.number && !sameTicket(b, n)));
    const removedFees = feesBefore.filter((b) => b.position > feesNow.length);
    const addedFees = feesNow.filter((n) => n.position > feesBefore.length);
    const changedFees = feesNow.filter((n) => feesBefore.some((b) => b.position === n.position && !sameFee(b, n)));

    if (before) {
      const seen = [
        sameRoot(orderRow(before, 0), root) ? "" : "total",
        ...changedTickets.map((t) => `ticket ${t.number} price`),
        ...removedTickets.map((t) => `ticket ${t.number} removed`),
        ...removedFees.map((f) => `fee ${f.position} removed`),
        ...changedFees.map((f) => `fee ${f.position}`),
        ...addedFees.map((f) => `fee ${f.position} added`),
      ].filter(Boolean);
      ctx.note(`changed since the load: ${seen.length ? seen.join(", ") : "nothing"}`, WRITE);
    }

    let version: number;
    try {
      version = await versioned(ctx, tx, "c-tracker-orders", now.id, s.version, () =>
        s.version === null ? tx.insertOrder({ ...root, version: 1 }) : tx.updateOrder(root, s.version!),
      );
    } catch (err) {
      if (err instanceof VersionConflict) await ctx.hop("c-repo-tracker", "version conflict", { back: true, ms: FAST, tone: "fail" });
      throw err;
    }

    if (addedTickets.length) await send(ctx, "c-tracker-tickets", `insert ${plural(addedTickets.length, "ticket row")}`, () => addedTickets.map((t) => tx.insertTicket(t)).length);
    for (const t of changedTickets) await send(ctx, "c-tracker-tickets", `update ticket ${t.number}, price ${t.price_amount}`, () => tx.updateTicket(t));
    for (const t of removedTickets) await send(ctx, "c-tracker-tickets", `delete ticket ${t.number}, an orphan`, () => tx.deleteTicket(now.id, t.number));
    if (addedFees.length) await send(ctx, "c-tracker-fees", `insert ${plural(addedFees.length, "fee row")}`, () => addedFees.map((f) => tx.insertFee(f)).length);
    for (const f of changedFees) await send(ctx, "c-tracker-fees", `update fee ${f.position}`, () => tx.updateFee(f));
    for (const f of removedFees) await send(ctx, "c-tracker-fees", `delete fee ${f.position}`, () => tx.deleteFee(now.id, f.position));

    tx.commit();
    s.version = version;
    s.snapshot = now;
    ctx.note(`commit, the order is at version ${version}`, "ok");
    for (const [piece, text] of Object.entries(this.marks())) ctx.mark(piece, text);
    await ctx.hop("c-repo-tracker", `saved at version ${version}`, { back: true, ms: FAST, tone: WRITE });
    return version;
  }

  marks(): Record<string, string> {
    return tableMarks(this.db, ORDER);
  }
}
