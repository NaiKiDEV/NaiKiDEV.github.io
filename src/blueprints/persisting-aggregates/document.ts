import type { RunContext } from "../kit/types";
import { Fee, Money, ORDER, Order, SeatId, type OrderState } from "./domain";
import { Database } from "./db";
import { DB, FAST, READ, WRITE, versioned, type OrderStore, type Session } from "./common";

interface MoneyDoc {
  amount: string;
  currency: string;
}

interface OrderDoc {
  id: number;
  performance: number;
  status: string;
  total: MoneyDoc;
  tickets: { number: number; seat: string; price: MoneyDoc }[];
  fees: { name: string; price: MoneyDoc }[];
}

const money = (m: Money): MoneyDoc => ({ amount: m.amount, currency: m.currency });

export function toDocument(state: OrderState): string {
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

const bytes = (text: string): string => `${new TextEncoder().encode(text).length} bytes`;

export class DocumentStore implements OrderStore {
  readonly db = new Database();

  seed(order: Order): void {
    this.db.documents.set(order.id, { id: order.id, version: 1, document: toDocument(order.state) });
  }

  async load(ctx: RunContext, s: Session, id: number): Promise<Order> {
    await ctx.hop("c-repo-orders", "read the document", { ms: DB, tone: READ });
    const row = this.db.documents.get(id);
    await ctx.hop("c-repo-orders", row ? `1 row, version ${row.version}` : "0 rows", { back: true, ms: DB, tone: READ });
    if (!row) throw new Error(`no order ${id}`);
    await ctx.hop("c-repo-mapper", "JSON to Order", { ms: FAST, tone: READ });
    const order = Order.restore(fromDocument(row.document));
    s.version = row.version;
    await ctx.hop("c-repo-mapper", "Order, rules checked", { back: true, ms: FAST, tone: READ });
    return order;
  }

  async save(ctx: RunContext, s: Session, order: Order): Promise<number> {
    const id = order.id;
    await ctx.hop("c-repo-mapper", "Order to JSON", { ms: FAST, tone: WRITE });
    const document = toDocument(order.state);
    await ctx.hop("c-repo-mapper", "1 JSON document", { back: true, ms: FAST, tone: WRITE });
    const tx = this.db.begin();
    const expected = s.version;
    const version = await versioned(ctx, tx, "c-repo-orders", id, expected, () =>
      expected === null ? tx.insertDocument({ id, version: 1, document }) : tx.updateDocument({ id, version: expected, document }, expected),
    );
    tx.commit();
    s.version = version;
    ctx.note(`commit, the order is at version ${version}`, "ok");
    for (const [piece, text] of Object.entries(this.marks())) ctx.mark(piece, text);
    return version;
  }

  marks(): Record<string, string> {
    const row = this.db.documents.get(ORDER);
    return { "t-orders": row ? `1 row, version ${row.version}, ${bytes(row.document)}` : "0 rows" };
  }
}
