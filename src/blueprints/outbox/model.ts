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

export interface Delivery {
  readonly message: Message;
  state: "waiting" | "delivered" | "acknowledged";
}

export class World {
  readonly sales = new SalesDb();
  readonly entry = new EntryDb();
  readonly queue: Message[] = [];
  readonly busy: (number | null)[] = Array.from({ length: INSTANCES }, () => null);
  readonly held: (Message | null)[] = Array.from({ length: INSTANCES }, () => null);
  readonly inflight = new Set<Promise<void>>();
  readonly doing: string[] = Array.from({ length: INSTANCES }, () => "");
  readonly log: Delivery[] = [];
  tx: { readonly rows: Transaction; state: "open" | "committed" | "rolled back" } | null = null;
  owed: { readonly message: Message; state: "to publish" | "published" | "lost" } | null = null;
  batch: { readonly rows: readonly OutboxRow[]; state: "read" | "published" | "marked" | "lost" } | null = null;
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

  enqueue(message: Message): void {
    this.queue.push(message);
    this.log.push({ message, state: "waiting" });
  }

  settle(message: Message, state: Delivery["state"]): void {
    const entry = this.log.find((d) => d.message === message && d.state !== "acknowledged");
    if (entry) entry.state = state;
  }

  claim(instance: number): Message | null {
    const keyed = isKeyed(this.variant);
    const index = this.queue.findIndex((m) => !keyed || !this.busy.includes(m.order));
    if (index < 0) return null;
    const [message] = this.queue.splice(index, 1);
    this.busy[instance] = message!.order;
    this.held[instance] = message!;
    this.doing[instance] = "receiving";
    this.settle(message!, "delivered");
    return message!;
  }

  release(instance: number): void {
    const message = this.held[instance];
    if (message) this.settle(message, "acknowledged");
    this.busy[instance] = null;
    this.held[instance] = null;
    this.doing[instance] = "";
  }

  marks(): Record<string, string> {
    return usesOutbox(this.variant) ? { relay: this.relayMark() } : {};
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
