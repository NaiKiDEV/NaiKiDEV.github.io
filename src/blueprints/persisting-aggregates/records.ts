import type { RunContext } from "../kit/types";
import { CALL, READ, WRITE, commit, damageRow, feeRows, orderRow, read, rowsRead, seedRows, send, stateFrom, ticketRows, versioned, type OrderStore } from "./common";
import { Database } from "./db";
import { Desk, type Session } from "./desk";
import { diffTickets, sameList } from "./diff";
import { BrokenOrder, ORDER, Order, plural } from "./domain";

export class RecordStore implements OrderStore {
  readonly db = new Database();
  readonly desk = new Desk();

  seed(order: Order): void {
    seedRows(this.db, order);
  }

  damage(total: string): void {
    damageRow(this.db, ORDER, total);
  }

  async load(ctx: RunContext, s: Session, id: number): Promise<Order> {
    const [root, tickets, fees] = await Promise.all([
      read(ctx, "c-repo-orders", "order", () => this.db.orders.get(id), (r) => (r ? `1 row, version ${r.version}` : "0 rows")),
      read(ctx, "c-repo-tickets", "tickets", () => this.db.ticketRows(), rowsRead),
      read(ctx, "c-repo-fees", "fees", () => this.db.feeRows(), rowsRead),
    ]);
    if (!root) throw new Error(`no order ${id}`);
    s.loaded = stateFrom(root, tickets, fees);
    s.version = root.version;
    this.desk.read(s);
    await ctx.hop("c-repo-mapper", "rows to Order", { ms: CALL, tone: READ, carry: "rows to Order" });
    try {
      s.order = Order.restore(s.loaded);
    } catch (err) {
      if (!(err instanceof BrokenOrder)) throw err;
      s.rules = "refused";
      this.desk.end(s, "not built", "fail");
      await ctx.hop("c-repo-mapper", err.message, { back: true, ms: CALL, tone: "fail", carry: "total does not add up" });
      throw err;
    }
    s.rules = "checked";
    this.desk.pass(s, "load");
    await ctx.hop("c-repo-mapper", "Order, rules checked", { back: true, ms: CALL, tone: READ, carry: "Order, rules checked" });
    return s.order;
  }

  async save(ctx: RunContext, s: Session, order: Order): Promise<number> {
    const now = order.state;
    await ctx.hop("c-repo-mapper", "Order to rows", { ms: CALL, tone: WRITE, carry: "Order to rows" });
    const root = orderRow(now, 1);
    const tickets = ticketRows(now);
    const fees = feeRows(now);
    const feesBefore = s.loaded ? feeRows(s.loaded) : [];
    const changes = diffTickets(s.loaded ? ticketRows(s.loaded) : [], tickets);
    s.wired = true;
    s.compared = true;
    this.desk.pass(s, "save");
    await ctx.hop("c-repo-mapper", `1 order, ${plural(tickets.length, "ticket")}, ${plural(fees.length, "fee")}`, { back: true, ms: CALL, tone: WRITE, carry: `${1 + tickets.length + fees.length} rows` });

    const tx = this.db.begin();
    const version = await versioned(ctx, this.desk, tx, "c-repo-orders", s, now.id, () => (s.version === null ? tx.insertOrder(root) : tx.updateOrder(root, s.version)));

    if (changes.added.length) await send(ctx, "c-repo-tickets", `insert ${plural(changes.added.length, "ticket")}`, () => changes.added.forEach((t) => tx.insertTicket(t)));
    for (const t of changes.changed) await send(ctx, "c-repo-tickets", `update ticket ${t.number}`, () => tx.updateTicket(t));
    for (const t of changes.removed) await send(ctx, "c-repo-tickets", `delete ticket ${t.number}`, () => tx.deleteTicket(t.number));
    if (!sameList(feesBefore, fees))
      await send(ctx, "c-repo-fees", feesBefore.length ? `delete ${feesBefore.length}, insert ${fees.length}` : `insert ${plural(fees.length, "fee")}`, () => {
        for (const f of feesBefore) tx.deleteFee(f.position);
        for (const f of fees) tx.insertFee(f);
      });

    await commit(ctx, this, s, tx, "c-repo-orders", version);
    return version;
  }
}
