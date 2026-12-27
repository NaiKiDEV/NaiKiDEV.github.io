import type { RunContext } from "../kit/types";
import { CALL, READ, WRITE, committed, read, versioned, type OrderStore } from "./common";
import { Database } from "./db";
import { Desk, type Session } from "./desk";
import { BrokenOrder, Fee, Money, ORDER, Order, SeatId, type OrderState } from "./domain";

export interface MoneyDoc {
  amount: string;
  currency: string;
}

export interface OrderDoc {
  id: number;
  performance: number;
  status: string;
  total: MoneyDoc;
  tickets: { number: number; seat: string; price: MoneyDoc }[];
  fees: { name: string; price: MoneyDoc }[];
}

const money = (m: Money): MoneyDoc => ({ amount: m.amount, currency: m.currency });

function toDocument(state: OrderState): string {
  const doc: OrderDoc = {
    id: state.id,
    performance: state.performance,
    status: state.status,
    total: money(state.total),
    tickets: state.tickets.map((t) => ({ number: t.number, seat: String(t.seat), price: money(t.price) })),
    fees: state.fees.map((f) => ({ name: f.name, price: money(f.price) })),
  };
  return JSON.stringify(doc);
}

function fromDocument(text: string): OrderState {
  const doc = JSON.parse(text) as OrderDoc;
  if (doc.status !== "awaiting payment" && doc.status !== "paid") throw new Error(`unknown status ${doc.status}`);
  return {
    id: doc.id,
    performance: doc.performance,
    status: doc.status,
    total: Money.of(doc.total.amount, doc.total.currency),
    tickets: doc.tickets.map((t) => ({ number: t.number, seat: SeatId.parse(t.seat), price: Money.of(t.price.amount, t.price.currency) })),
    fees: doc.fees.map((f) => new Fee(f.name, Money.of(f.price.amount, f.price.currency))),
  };
}

export const bytes = (text: string): number => new TextEncoder().encode(text).length;

export class DocumentStore implements OrderStore {
  readonly db = new Database();
  readonly desk = new Desk();

  seed(order: Order): void {
    this.db.documents.set(order.id, { id: order.id, version: 1, document: toDocument(order.state) });
  }

  damage(total: string): void {
    const row = this.db.documents.get(ORDER);
    if (!row) return;
    const doc = JSON.parse(row.document) as OrderDoc;
    doc.total.amount = total;
    this.db.documents.set(ORDER, { ...row, document: JSON.stringify(doc) });
  }

  async load(ctx: RunContext, s: Session, id: number): Promise<Order> {
    const row = await read(ctx, "c-repo-orders", "document", () => this.db.documents.get(id), (r) => (r ? `1 row, version ${r.version}` : "0 rows"));
    if (!row) throw new Error(`no order ${id}`);
    s.version = row.version;
    this.desk.read(s);
    await ctx.hop("c-repo-mapper", "JSON to Order", { ms: CALL, tone: READ, carry: "JSON to Order" });
    s.loaded = fromDocument(row.document);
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
    const id = order.id;
    await ctx.hop("c-repo-mapper", "Order to JSON", { ms: CALL, tone: WRITE, carry: "Order to JSON" });
    const document = toDocument(order.state);
    s.wired = true;
    this.desk.pass(s, "save");
    await ctx.hop("c-repo-mapper", "1 JSON document", { back: true, ms: CALL, tone: WRITE, carry: `${bytes(document)} bytes` });
    const tx = this.db.begin();
    const version = await versioned(ctx, this.desk, tx, "c-repo-orders", s, id, () =>
      s.version === null ? tx.insertDocument({ id, version: 1, document }) : tx.updateDocument({ id, version: s.version, document }, s.version),
    );
    tx.commit();
    committed(ctx, this, s, version, ["orders"]);
    return version;
  }
}
