export const ROWS = ["A", "B", "C", "D", "E"] as const;
export const PER_ROW = 8;
export const SEATS: readonly string[] = ROWS.flatMap((row) => Array.from({ length: PER_ROW }, (_, i) => `${row}${i + 1}`));
export const TOTAL = SEATS.length;
export const SEAT = "B7";
export const SNAPSHOT_EVERY = 100;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (month: number, d: number): string => `${d} ${MONTHS[month - 1]}`;
const range = (month: number, from: number, to: number): string[] => Array.from({ length: to - from + 1 }, (_, i) => day(month, from + i));

export const PAST: readonly string[] = [...range(9, 1, 30), ...range(10, 1, 31), ...range(11, 1, 30), ...range(12, 1, 13)];
export const UPCOMING: readonly string[] = range(12, 14, 31);
export const TONIGHT = UPCOMING[0]!;
const CURRENCY_FROM = PAST.indexOf("1 Nov");

const BAND: Readonly<Record<string, number>> = { A: 60, B: 45, C: 45, D: 35, E: 35 };
export const priceOf = (seat: string): number => BAND[seat[0]!]!;
export const amount = (n: number): string => n.toFixed(2);

export interface Money {
  amount: string;
  currency: string;
}

export type Refunder = "box office" | "support";

export type Raw =
  | { type: "SeatHeld"; schema: 1; date: string }
  | { type: "HoldExpired"; schema: 1; date: string }
  | { type: "SeatSold"; schema: 1; date: string; order: number; price: number }
  | { type: "SeatSold"; schema: 2; date: string; order: number; price: Money; customer: number }
  | { type: "SeatRefunded"; schema: 1; date: string; order: number; by: Refunder };

export type SeatEvent =
  | { type: "SeatHeld"; date: string }
  | { type: "HoldExpired"; date: string }
  | { type: "SeatSold"; date: string; order: number; price: Money; customer: number | null }
  | { type: "SeatRefunded"; date: string; order: number; by: Refunder };

export function upcast(raw: Raw): SeatEvent {
  switch (raw.type) {
    case "SeatSold":
      if (raw.schema === 1) return { type: "SeatSold", date: raw.date, order: raw.order, price: { amount: amount(raw.price), currency: "EUR" }, customer: null };
      return { type: "SeatSold", date: raw.date, order: raw.order, price: raw.price, customer: raw.customer };
    case "SeatRefunded":
      return { type: "SeatRefunded", date: raw.date, order: raw.order, by: raw.by };
    default:
      return { type: raw.type, date: raw.date };
  }
}

export function migrate(raw: Raw): Raw {
  if (raw.type === "SeatSold" && raw.schema === 1) {
    return { type: "SeatSold", schema: 2, date: raw.date, order: raw.order, price: { amount: amount(raw.price), currency: "EUR" }, customer: 0 };
  }
  return raw;
}

export const isOld = (raw: Raw): boolean => raw.type === "SeatSold" && raw.schema === 1;

export class SeatTaken extends Error {
  constructor(
    readonly seat: string,
    readonly date: string,
  ) {
    super(`${seat} sold for ${date}`);
  }
}

export class NotSold extends Error {
  constructor(
    readonly seat: string,
    readonly date: string,
  ) {
    super(`${seat} not sold for ${date}`);
  }
}

export interface SeatState {
  sold: [string, number][];
  held: string[];
}

export class Seat {
  private sold = new Map<string, number>();
  private held = new Set<string>();

  constructor(readonly id: string) {}

  static from(id: string, state: SeatState): Seat {
    const seat = new Seat(id);
    seat.sold = new Map(state.sold);
    seat.held = new Set(state.held);
    return seat;
  }

  state(): SeatState {
    return { sold: [...this.sold], held: [...this.held] };
  }

  apply(e: SeatEvent): void {
    switch (e.type) {
      case "SeatHeld":
        this.held.add(e.date);
        break;
      case "HoldExpired":
        this.held.delete(e.date);
        break;
      case "SeatSold":
        this.held.delete(e.date);
        this.sold.set(e.date, e.order);
        break;
      case "SeatRefunded":
        this.sold.delete(e.date);
        break;
    }
  }

  soldFor(date: string): number | undefined {
    return this.sold.get(date);
  }

  sell(date: string, order: number, customer: number): SeatEvent {
    if (this.sold.has(date) || this.held.has(date)) throw new SeatTaken(this.id, date);
    return { type: "SeatSold", date, order, price: { amount: amount(priceOf(this.id)), currency: "EUR" }, customer };
  }

  refund(date: string, by: Refunder): SeatEvent {
    const order = this.sold.get(date);
    if (order === undefined) throw new NotSold(this.id, date);
    return { type: "SeatRefunded", date, order, by };
  }
}

export function toRaw(e: SeatEvent): Raw {
  switch (e.type) {
    case "SeatSold":
      return { type: "SeatSold", schema: 2, date: e.date, order: e.order, price: e.price, customer: e.customer ?? 0 };
    case "SeatRefunded":
      return { type: "SeatRefunded", schema: 1, date: e.date, order: e.order, by: e.by };
    default:
      return { type: e.type, schema: 1, date: e.date };
  }
}

export interface Stored {
  position: number;
  stream: string;
  version: number;
  raw: Raw;
}

export class WrongVersion extends Error {
  constructor(
    readonly expected: number,
    readonly actual: number,
  ) {
    super(`expected ${expected}, stream at ${actual}`);
  }
}

export class EventStore {
  readonly all: Stored[] = [];
  private streams = new Map<string, Stored[]>();

  version(stream: string): number {
    return this.streams.get(stream)?.length ?? 0;
  }

  read(stream: string, after = 0): Stored[] {
    return (this.streams.get(stream) ?? []).slice(after);
  }

  readAll(after = 0): Stored[] {
    return this.all.slice(after);
  }

  get position(): number {
    return this.all.length;
  }

  append(stream: string, expected: number | null, raws: readonly Raw[]): Stored[] {
    const list = this.streams.get(stream) ?? [];
    if (expected !== null && expected !== list.length) throw new WrongVersion(expected, list.length);
    const out: Stored[] = [];
    for (const raw of raws) {
      const s: Stored = { position: this.all.length + 1, stream, version: list.length + 1, raw };
      list.push(s);
      this.all.push(s);
      out.push(s);
    }
    this.streams.set(stream, list);
    return out;
  }
}

export interface Snapshot {
  version: number;
  state: SeatState;
}

export type Status = "free" | "held" | "sold";

export interface Row {
  status: Status;
  order: number | null;
  version: number;
}

export class RowConflict extends Error {
  constructor(
    readonly expected: number,
    readonly actual: number,
  ) {
    super(`row at version ${actual}`);
  }
}

const key = (seat: string, date: string): string => `${seat} ${date}`;

export class SeatTable {
  private rows = new Map<string, Row>();

  get(seat: string, date: string): Row {
    return this.rows.get(key(seat, date)) ?? { status: "free", order: null, version: 0 };
  }

  update(seat: string, date: string, next: Omit<Row, "version">, expected: number | null): Row {
    const current = this.get(seat, date);
    if (expected !== null && expected !== current.version) throw new RowConflict(expected, current.version);
    const row = { ...next, version: current.version + 1 };
    this.rows.set(key(seat, date), row);
    return row;
  }

  applyEvent(seat: string, e: SeatEvent): void {
    const row = this.get(seat, e.date);
    switch (e.type) {
      case "SeatHeld":
        this.update(seat, e.date, { status: "held", order: null }, null);
        break;
      case "HoldExpired":
        this.update(seat, e.date, { status: "free", order: null }, null);
        break;
      case "SeatSold":
        this.update(seat, e.date, { status: "sold", order: e.order }, null);
        break;
      case "SeatRefunded":
        if (row.status === "sold") this.update(seat, e.date, { status: "free", order: null }, null);
        break;
    }
  }
}

export function seatFromRow(id: string, date: string, row: Row): Seat {
  const state: SeatState = { sold: row.status === "sold" && row.order !== null ? [[date, row.order]] : [], held: row.status === "held" ? [date] : [] };
  return Seat.from(id, state);
}

export class SeatMap {
  private sold = new Map<string, Set<string>>();

  apply(seat: string, e: SeatEvent): void {
    if (e.type !== "SeatSold" && e.type !== "SeatRefunded") return;
    const set = this.sold.get(e.date) ?? new Set<string>();
    if (e.type === "SeatSold") set.add(seat);
    else set.delete(seat);
    this.sold.set(e.date, set);
  }

  isSold(seat: string, date: string): boolean {
    return this.sold.get(date)?.has(seat) ?? false;
  }

  count(date: string): number {
    return this.sold.get(date)?.size ?? 0;
  }

  dates(): string[] {
    return [...this.sold.keys()];
  }
}

function prng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Seeded {
  events: { stream: string; raw: Raw }[];
  lastOrder: number;
  lastCustomer: number;
}

function generate(): Seeded {
  const rand = prng(1041);
  const events: { stream: string; raw: Raw }[] = [];
  let orders = 0;
  let customers = 0;
  const dates = [...PAST, ...UPCOMING.slice(0, 7)];
  dates.forEach((date, d) => {
    const old = d < CURRENCY_FROM;
    const upcoming = d >= PAST.length;
    const busy = upcoming ? 0.75 - (d - PAST.length) * 0.08 : 0.9;
    const sales: string[] = [];
    for (const seat of SEATS) {
      const popular = seat[0] === "B" || seat[0] === "C";
      const tries = Math.floor(rand() * (popular ? 3 : 2));
      for (let i = 0; i < tries; i++) {
        events.push({ stream: seat, raw: { type: "SeatHeld", schema: 1, date } });
        events.push({ stream: seat, raw: { type: "HoldExpired", schema: 1, date } });
      }
      const sells = seat === SEAT && upcoming ? date === UPCOMING[2] : rand() < busy;
      if (sells) sales.push(seat);
    }
    while (sales.length) {
      const size = Math.min(sales.length, 2 + Math.floor(rand() * 5));
      orders += 1;
      customers += 1;
      for (const seat of sales.splice(0, size)) {
        events.push({ stream: seat, raw: { type: "SeatHeld", schema: 1, date } });
        events.push({
          stream: seat,
          raw: old
            ? { type: "SeatSold", schema: 1, date, order: orders, price: priceOf(seat) }
            : { type: "SeatSold", schema: 2, date, order: orders, price: { amount: amount(priceOf(seat)), currency: "EUR" }, customer: customers },
        });
        if (!upcoming && rand() < 0.04) {
          events.push({ stream: seat, raw: { type: "SeatRefunded", schema: 1, date, order: orders, by: "box office" } });
        }
      }
    }
  });
  const offset = 1040 - orders;
  for (const e of events) {
    if (e.raw.type === "SeatSold" || e.raw.type === "SeatRefunded") e.raw = { ...e.raw, order: e.raw.order + offset };
  }
  return { events, lastOrder: 1040, lastCustomer: customers };
}

export const SEED = generate();
