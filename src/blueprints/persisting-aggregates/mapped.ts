import type { RunContext } from "../kit/types";
import { CALL, READ, WRITE, commit, damageRow, feeRows, orderRow, read, rowsRead, seedRows, send, stateFrom, ticketRows, versioned, type OrderStore } from "./common";
import { Database, VersionConflict } from "./db";
import { Desk, type Session } from "./desk";
import { diffFees, diffTickets } from "./diff";
import { ORDER, Order, Ticket, plural, type OrderState } from "./domain";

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
  readonly desk = new Desk();

  seed(order: Order): void {
    seedRows(this.db, order);
  }

  damage(total: string): void {
    damageRow(this.db, ORDER, total);
  }

  async load(ctx: RunContext, s: Session, id: number): Promise<Order> {
    await ctx.hop("c-repo-tracker", "find the order with its tickets and fees", { ms: CALL, tone: READ, carry: "find 1041" });
    const [root, tickets, fees] = await Promise.all([
      read(ctx, "c-tracker-orders", "order", () => this.db.orders.get(id), (r) => (r ? `1 row, version ${r.version}` : "0 rows")),
      read(ctx, "c-tracker-tickets", "tickets", () => this.db.ticketRows(), rowsRead),
      read(ctx, "c-tracker-fees", "fees", () => this.db.feeRows(), rowsRead),
    ]);
    if (!root) throw new Error(`no order ${id}`);
    s.loaded = stateFrom(root, tickets, fees);
    s.version = root.version;
    s.order = materialise(s.loaded);
    s.rules = "skipped";
    this.desk.read(s);
    this.desk.pass(s, "load");
    await ctx.hop("c-repo-tracker", "Order, now tracked, its rules not run", { back: true, ms: CALL, tone: READ, carry: "Order, tracked" });
    return s.order;
  }

  async save(ctx: RunContext, s: Session, order: Order): Promise<number> {
    await ctx.hop("c-repo-tracker", "save what changed", { ms: CALL, tone: WRITE, carry: "save changes" });
    const now = order.state;
    const tickets = diffTickets(s.loaded ? ticketRows(s.loaded) : [], ticketRows(now));
    const fees = diffFees(s.loaded ? feeRows(s.loaded) : [], feeRows(now));
    s.compared = true;
    s.wired = true;
    this.desk.pass(s, "save");
    await ctx.wait(CALL);

    const tx = this.db.begin();
    const root = orderRow(now, 1);
    let version: number;
    try {
      version = await versioned(ctx, this.desk, tx, "c-tracker-orders", s, now.id, () => (s.version === null ? tx.insertOrder(root) : tx.updateOrder(root, s.version)));
    } catch (err) {
      if (err instanceof VersionConflict) await ctx.hop("c-repo-tracker", "version conflict", { back: true, ms: CALL, tone: "fail", carry: "version conflict" });
      throw err;
    }

    if (tickets.added.length) await send(ctx, "c-tracker-tickets", `insert ${plural(tickets.added.length, "ticket")}`, () => tickets.added.forEach((t) => tx.insertTicket(t)));
    for (const t of tickets.changed) await send(ctx, "c-tracker-tickets", `update ticket ${t.number}`, () => tx.updateTicket(t));
    for (const t of tickets.removed) await send(ctx, "c-tracker-tickets", `delete ticket ${t.number}`, () => tx.deleteTicket(t.number));
    if (fees.added.length) await send(ctx, "c-tracker-fees", `insert ${plural(fees.added.length, "fee")}`, () => fees.added.forEach((f) => tx.insertFee(f)));
    for (const f of fees.removed) await send(ctx, "c-tracker-fees", `delete fee ${f.position}`, () => tx.deleteFee(f.position));

    await commit(ctx, this, s, tx, "c-tracker-orders", version);
    await ctx.hop("c-repo-tracker", `saved at version ${version}`, { back: true, ms: CALL, tone: WRITE, carry: `version ${version}` });
    return version;
  }
}
