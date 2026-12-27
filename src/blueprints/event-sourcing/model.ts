const ROWS = ["A", "B", "C", "D", "E"] as const;
const PER_ROW = 8;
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
export const NIGHTS: readonly string[] = [...PAST, ...UPCOMING];

const BAND: Readonly<Record<string, number>> = { A: 60, B: 45, C: 45, D: 35, E: 35 };
export const priceOf = (seat: string): number => BAND[seat[0]!]!;
export const amount = (n: number): string => n.toFixed(2);

interface Money {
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

export class SeatTaken extends Error {}
class NotSold extends Error {}

export type Status = "free" | "held" | "sold";

export interface SeatState {
  sold: [string, number][];
  held: string[];
}

export class Seat {
  private sold = new Map<string, number>();
  private held = new Set<string>();
  readonly id: string;

  constructor(id: string) {
    this.id = id;
  }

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

  on(date: string): Status {
    return this.sold.has(date) ? "sold" : this.held.has(date) ? "held" : "free";
  }

  sell(date: string, order: number, customer: number): SeatEvent {
    if (this.sold.has(date) || this.held.has(date)) throw new SeatTaken(`${this.id} sold for ${date}`);
    return { type: "SeatSold", date, order, price: { amount: amount(priceOf(this.id)), currency: "EUR" }, customer };
  }

  refund(date: string, by: Refunder): SeatEvent {
    const order = this.sold.get(date);
    if (order === undefined) throw new NotSold(`${this.id} not sold for ${date}`);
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
