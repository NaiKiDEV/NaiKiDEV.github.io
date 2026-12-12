export type VariantId = "after" | "before" | "outbox" | "inbox" | "keyed";

export const VARIANTS: readonly VariantId[] = ["after", "before", "outbox", "inbox", "keyed"];

export const usesOutbox = (v: VariantId): boolean => v === "outbox" || v === "inbox" || v === "keyed";
export const usesInbox = (v: VariantId): boolean => v === "inbox" || v === "keyed";
export const isKeyed = (v: VariantId): boolean => v === "keyed";

export const POLL_MS = 1000;
export const RESTART_MS = 1500;
export const INSTANCES = 2;

const ROWS = ["A", "B", "C", "D", "E"];
const PER_ROW = 8;
const SEATS = ROWS.flatMap((row) => Array.from({ length: PER_ROW }, (_, i) => `${row}${i + 1}`));
const FIRST_PICK = SEATS.indexOf("B7");
const DOORS: Readonly<Record<string, string>> = { A: "door 1", B: "door 1", C: "door 2", D: "door 2", E: "door 3" };

export type EventType = "TicketSold" | "TicketRefunded";

export interface Message {
  readonly id: number;
  readonly type: EventType;
  readonly order: number;
  readonly seat: string;
}

export interface Order {
  readonly id: number;
  readonly seat: string;
  refunded: boolean;
}

export interface OutboxRow {
  readonly message: Message;
  published: boolean;
}

export interface Ticket {
  readonly order: number;
  readonly seat: string;
  voided: boolean;
}

export class CommitFailed extends Error {}

export class Transaction {
  readonly orders: Order[] = [];
  readonly refunds: number[] = [];
  readonly outbox: Message[] = [];
}

export class SalesDb {
  readonly orders = new Map<number, Order>();
  readonly outbox: OutboxRow[] = [];

  begin(): Transaction {
    return new Transaction();
  }

  commit(tx: Transaction): void {
    for (const id of tx.refunds) {
      const order = this.orders.get(id);
      if (order) order.refunded = true;
    }
    for (const order of tx.orders) this.orders.set(order.id, order);
    for (const message of tx.outbox) this.outbox.push({ message, published: false });
  }

  unpublished(): OutboxRow[] {
    return this.outbox.filter((r) => !r.published);
  }
}

export class EntryDb {
  readonly tickets: Ticket[] = [];
  readonly inbox = new Set<number>();

  insertTicket(message: Message): void {
    this.tickets.push({ order: message.order, seat: message.seat, voided: false });
  }

  voidTickets(order: number): number {
    const hit = this.tickets.filter((t) => t.order === order && !t.voided);
    for (const t of hit) t.voided = true;
    return hit.length;
  }
}

export class World {
  readonly sales = new SalesDb();
  readonly entry = new EntryDb();
  readonly queue: Message[] = [];
  readonly busy: (number | null)[] = Array.from({ length: INSTANCES }, () => null);
  readonly inflight = new Set<Promise<void>>();
  relayUp = true;
  nextOrder = 1041;
  private nextMessage = 1;

  constructor(readonly variant: VariantId) {
    const earlier = ["B2", "B3", "B4", "B5", "B6"];
    earlier.forEach((seat, i) => {
      const order: Order = { id: this.nextOrder - earlier.length + i, seat, refunded: false };
      this.sales.orders.set(order.id, order);
      const message = this.message("TicketSold", order);
      if (usesOutbox(variant)) this.sales.outbox.push({ message, published: true });
      this.entry.insertTicket(message);
      if (usesInbox(variant)) this.entry.inbox.add(message.id);
    });
  }

  message(type: EventType, order: Order): Message {
    return { id: this.nextMessage++, type, order: order.id, seat: order.seat };
  }

  nextSeat(): string | null {
    const taken = new Set([...this.sales.orders.values()].filter((o) => !o.refunded).map((o) => o.seat));
    for (let i = 0; i < SEATS.length; i++) {
      const id = SEATS[(FIRST_PICK + i) % SEATS.length]!;
      if (!taken.has(id)) return id;
    }
    return null;
  }

  newOrder(seat: string): Order {
    return { id: this.nextOrder++, seat, refunded: false };
  }

  claim(instance: number): Message | null {
    const keyed = isKeyed(this.variant);
    const index = this.queue.findIndex((m) => !keyed || !this.busy.includes(m.order));
    if (index < 0) return null;
    const [message] = this.queue.splice(index, 1);
    this.busy[instance] = message!.order;
    return message!;
  }

  release(instance: number): void {
    this.busy[instance] = null;
  }

  findings(orders: readonly number[]): { text: string; ok: boolean }[] {
    const out: { text: string; ok: boolean }[] = [];
    for (const id of orders) {
      const order = this.sales.orders.get(id);
      const tickets = this.entry.tickets.filter((t) => t.order === id);
      const valid = tickets.filter((t) => !t.voided).length;
      if (!order) {
        if (tickets.length > 0) out.push({ text: `Entry has a ticket for rolled-back order ${id}`, ok: false });
        else out.push({ text: `no order ${id} in Sales, no ticket at Entry`, ok: true });
        continue;
      }
      if (tickets.length === 0) out.push({ text: `Entry has no ticket for order ${id}`, ok: false });
      else if (tickets.length > 1) out.push({ text: `Entry has ${tickets.length} tickets for order ${id}`, ok: false });
      else if (order.refunded && valid > 0) out.push({ text: `order ${id} refunded, Entry's ticket still valid`, ok: false });
      else out.push({ text: `Sales and Entry agree on order ${id}`, ok: true });
    }
    return out;
  }

  marks(): Record<string, string> {
    const orders = [...this.sales.orders.values()];
    const refunded = orders.filter((o) => o.refunded).length;
    const voided = this.entry.tickets.filter((t) => t.voided).length;
    const out: Record<string, string> = {
      "sales-db": `${plural(orders.length, "order")}${refunded ? `, ${refunded} refunded` : ""}`,
      "entry-db": `${plural(this.entry.tickets.length, "ticket")}${voided ? `, ${voided} void` : ""}`,
    };
    if (usesOutbox(this.variant)) out.relay = this.relayMark();
    return out;
  }

  relayMark(): string {
    if (!this.relayUp) return "stopped";
    const n = this.sales.unpublished().length;
    return n === 0 ? "caught up" : `${n} to publish`;
  }
}

export function doorFor(seat: string): string {
  return DOORS[seat.charAt(0)] ?? "door 1";
}

export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}
