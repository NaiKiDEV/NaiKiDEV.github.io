import type { Tone } from "../kit/types";

export type VariantId = "one-model" | "split" | "same-tx" | "read-store" | "sourced";

export const VARIANTS: readonly VariantId[] = ["one-model", "split", "same-tx", "read-store", "sourced"];

export const hasReadModel = (v: VariantId): boolean => v === "same-tx" || v === "read-store" || v === "sourced";
export const isAsync = (v: VariantId): boolean => v === "read-store" || v === "sourced";

export const POLL_MS = 1500;
export const REPLAY_BATCH = 4;

export const PER_ROW = 8;
export const SEATS: readonly string[] = ["A", "B", "C", "D", "E"].flatMap((row) => Array.from({ length: PER_ROW }, (_, i) => `${row}${i + 1}`));
export const TOTAL = SEATS.length;
export const PRICES = [60, 45, 35] as const;
const BAND: Readonly<Record<string, number>> = { A: 60, B: 45, C: 45, D: 35, E: 35 };
const FIRST_PICK = SEATS.indexOf("B7");
const NEXT_ORDER = 1041;

export const SEAT_FIELDS = 3;
export const ORDER_FIELDS = 6;
export const MAP_FIELDS = 3;

export const priceOf = (seat: string): number => BAND[seat.charAt(0)]!;
export const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

export class SeatTaken extends Error {}
class VersionConflict extends Error {}

interface OrderRow {
  readonly id: number;
  readonly seat: string;
  readonly price: number;
  readonly clerk: number;
}

export interface SeatRow {
  readonly id: string;
  readonly order: number | null;
  readonly version: number;
}

export interface SeatSold {
  readonly position: number;
  readonly order: number;
  readonly seat: string;
}

interface OutboxRow {
  readonly event: SeatSold;
  done: boolean;
}

export class Order {
  readonly id: number;
  readonly seat: string;

  constructor(id: number, seat: string) {
    this.id = id;
    this.seat = seat;
  }

  static place(id: number, seat: SeatRow): Order {
    if (seat.order !== null) throw new SeatTaken(seat.id);
    return new Order(id, seat.id);
  }
}

export class SeatMap {
  private readonly sold: Set<string>;
  position: number;

  constructor(sold: Iterable<string> = [], position = 0) {
    this.sold = new Set(sold);
    this.position = position;
  }

  markSold(seat: string): void {
    this.sold.add(seat);
  }

  has(seat: string): boolean {
    return this.sold.has(seat);
  }

  get count(): number {
    return this.sold.size;
  }

  free(price: number): number {
    return SEATS.filter((s) => priceOf(s) === price && !this.sold.has(s)).length;
  }

  copy(): SeatMap {
    return new SeatMap(this.sold, this.position);
  }
}

interface Transaction {
  readonly loaded: SeatRow;
  order: Order | null;
  state: "loaded" | "open" | "saved" | "refused";
  sent: boolean;
  position: number | null;
}

export interface Request {
  readonly text: string;
  reply: string;
  tone: "ok" | "fail" | "read" | "muted";
}

interface Lookup {
  readonly wants: number | null;
  at: number;
  answer: SeatMap | null;
  waiting: boolean;
}

interface Loaded {
  readonly seats: ReadonlySet<string>;
  readonly sold: SeatMap;
  readonly tone: "read" | "write";
}

export interface Moment {
  readonly t: number;
  readonly position: number;
}

export interface Reading extends Moment {
  readonly asked: number;
  readonly stale: boolean;
}

export class World {
  readonly variant: VariantId;
  readonly orders: OrderRow[] = [];
  readonly seats = new Map<string, SeatRow>();
  readonly outbox: OutboxRow[] = [];
  readonly log: SeatSold[] = [];
  read: SeatMap;
  next: SeatMap | null = null;
  refill: SeatMap | null = null;
  table = 1;
  screen: SeatMap | null;
  readonly requests: Request[] = [];
  tx: Transaction | null = null;
  sale: { readonly order: number; readonly seat: string } | null = null;
  loaded: Loaded | null = null;
  built: SeatMap | null = null;
  lookup: Lookup | null = null;
  now = 0;
  readonly written: Moment[] = [];
  readonly applied: Moment[] = [];
  readonly readings: Reading[] = [];
  readonly replayed: Moment[] = [];
  switched: number | null = null;
  private position = 0;
  private issued = 0;

  constructor(variant: VariantId) {
    this.variant = variant;
    for (const id of SEATS) this.seats.set(id, { id, order: null, version: 0 });
    const sold = SEATS.filter((_, i) => (i + 1) % 3 === 2);
    sold.forEach((seat, i) => this.commit(new Order(NEXT_ORDER - sold.length + i, seat), 0, (i % 3) + 1));
    this.outbox.splice(0);
    this.issued = NEXT_ORDER;
    this.read = new SeatMap(sold, this.position);
    this.screen = this.read.copy();
    this.written.push({ t: 0, position: this.position });
    this.applied.push({ t: 0, position: this.position });
  }

  place(seat: SeatRow): Order {
    const order = Order.place(this.issued, seat);
    this.issued += 1;
    return order;
  }

  get head(): number {
    return this.position;
  }

  get behind(): number {
    return this.position - this.read.position;
  }

  load(seat: string): SeatRow {
    if (this.variant !== "sourced") return this.seats.get(seat)!;
    const stream = this.log.filter((e) => e.seat === seat);
    return { id: seat, order: stream[stream.length - 1]?.order ?? null, version: stream.length };
  }

  commit(order: Order, expected: number, clerk: number): void {
    const current = this.load(order.seat);
    if (current.version !== expected) throw new VersionConflict(order.seat);
    this.position += 1;
    const event: SeatSold = { position: this.position, order: order.id, seat: order.seat };
    if (this.variant === "sourced") {
      this.log.push(event);
      return;
    }
    this.orders.push({ id: order.id, seat: order.seat, price: priceOf(order.seat), clerk });
    this.seats.set(order.seat, { id: order.seat, order: order.id, version: current.version + 1 });
    if (this.variant === "read-store") this.outbox.push({ event, done: false });
  }

  writeSide(): SeatMap {
    return new SeatMap(
      SEATS.filter((s) => this.load(s).order !== null),
      this.position,
    );
  }

  take(seats: ReadonlySet<string>, tone: Loaded["tone"]): void {
    this.loaded = { seats, sold: this.writeSide(), tone };
  }

  unprojected(): SeatSold[] {
    if (this.variant === "read-store") return this.outbox.filter((r) => !r.done).map((r) => r.event);
    return this.log.filter((e) => e.position > this.read.position);
  }

  pick(): string {
    for (let i = 0; i < SEATS.length; i++) {
      const seat = SEATS[(FIRST_PICK + i) % SEATS.length]!;
      if (!this.screen?.has(seat)) return seat;
    }
    throw new Error("The hall is sold out");
  }

  ask(text: string): Request {
    const request: Request = { text, reply: "", tone: "muted" };
    this.requests.push(request);
    return request;
  }

  misses(map: SeatMap | null): boolean {
    return Boolean(this.sale && map && !map.has(this.sale.seat));
  }

  marks(): Record<string, string> {
    const out: Record<string, string> = { db: this.variant === "sourced" ? plural(this.log.length, "event") : `${this.writeSide().count} of ${TOTAL} sold` };
    if (hasReadModel(this.variant)) out.readdb = `${this.read.count} of ${TOTAL} sold`;
    if (isAsync(this.variant)) out.projector = this.behind === 0 ? "caught up" : `${plural(this.behind, "sale")} behind`;
    return out;
  }

  tones(): Record<string, Tone | undefined> {
    return { db: this.sale ? "write" : undefined, readdb: this.sale && !this.misses(this.read) ? "write" : undefined, projector: this.behind > 0 ? "event" : undefined };
  }
}
