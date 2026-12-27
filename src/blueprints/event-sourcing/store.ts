import { Seat, upcast, type Raw, type Refunder, type SeatEvent, type SeatState, type Status } from "./model";

export interface Stored {
  readonly position: number;
  readonly stream: string;
  readonly version: number;
  readonly raw: Raw;
}

export class WrongVersion extends Error {
  readonly actual: number;

  constructor(expected: number, actual: number) {
    super(`expected ${expected}, at ${actual}`);
    this.actual = actual;
  }
}

export class EventStore {
  private readonly base: EventStore | null;
  private readonly own: Stored[] = [];
  private readonly streams = new Map<string, Stored[]>();

  constructor(base: EventStore | null = null) {
    this.base = base;
  }

  get position(): number {
    return (this.base?.position ?? 0) + this.own.length;
  }

  version(stream: string): number {
    return (this.base?.version(stream) ?? 0) + (this.streams.get(stream)?.length ?? 0);
  }

  read(stream: string, after = 0): Stored[] {
    return [...(this.base?.read(stream) ?? []), ...(this.streams.get(stream) ?? [])].slice(after);
  }

  range(from: number, to: number): Stored[] {
    const covered = this.base?.position ?? 0;
    return [...(from < covered ? this.base!.range(from, Math.min(to, covered)) : []), ...this.own.slice(Math.max(0, from - covered), Math.max(0, to - covered))];
  }

  append(stream: string, expected: number | null, raw: Raw): Stored {
    const version = this.version(stream);
    if (expected !== null && expected !== version) throw new WrongVersion(expected, version);
    const stored: Stored = { position: this.position + 1, stream, version: version + 1, raw };
    this.own.push(stored);
    const list = this.streams.get(stream);
    if (list) list.push(stored);
    else this.streams.set(stream, [stored]);
    return stored;
  }
}

export interface Row {
  readonly status: Status;
  readonly order: number | null;
  readonly version: number;
}

const key = (seat: string, date: string): string => `${seat} ${date}`;

export class SeatTable {
  private readonly base: SeatTable | null;
  private readonly rows = new Map<string, Row>();

  constructor(base: SeatTable | null = null) {
    this.base = base;
  }

  get(seat: string, date: string): Row {
    return this.rows.get(key(seat, date)) ?? this.base?.get(seat, date) ?? { status: "free", order: null, version: 0 };
  }

  update(seat: string, date: string, status: Status, order: number | null, expected: number | null): void {
    const { version } = this.get(seat, date);
    if (expected !== null && expected !== version) throw new WrongVersion(expected, version);
    this.rows.set(key(seat, date), { status, order, version: version + 1 });
  }

  apply(seat: string, e: SeatEvent): void {
    if (e.type === "SeatHeld") this.update(seat, e.date, "held", null, null);
    else if (e.type === "SeatSold") this.update(seat, e.date, "sold", e.order, null);
    else this.update(seat, e.date, "free", null, null);
  }
}

export function seatFromRow(id: string, date: string, row: Row): Seat {
  const state: SeatState = { sold: row.status === "sold" && row.order !== null ? [[date, row.order]] : [], held: row.status === "held" ? [date] : [] };
  return Seat.from(id, state);
}

export class SeatMap {
  private readonly nights: Map<string, ReadonlySet<string>>;
  private readonly changed = new Map<string, Set<string>>();

  constructor(base: SeatMap | null = null) {
    this.nights = new Map(base?.nights);
  }

  apply(seat: string, e: SeatEvent): void {
    if (e.type !== "SeatSold" && e.type !== "SeatRefunded") return;
    let seats = this.changed.get(e.date);
    if (!seats) {
      seats = new Set(this.nights.get(e.date));
      this.changed.set(e.date, seats);
      this.nights.set(e.date, seats);
    }
    if (e.type === "SeatSold") seats.add(seat);
    else seats.delete(seat);
  }

  isSold(seat: string, date: string): boolean {
    return this.nights.get(date)?.has(seat) ?? false;
  }

  count(date: string): number {
    return this.nights.get(date)?.size ?? 0;
  }
}

export interface Refund {
  readonly seat: string;
  readonly date: string;
  readonly by: Refunder;
}

export class Refunds {
  private readonly rows: Map<string, Refund>;
  last: Refund | null;

  constructor(base: Refunds | null = null) {
    this.rows = new Map(base?.rows);
    this.last = base?.last ?? null;
  }

  apply(seat: string, e: SeatEvent): void {
    if (e.type !== "SeatRefunded") return;
    this.last = { seat, date: e.date, by: e.by };
    this.rows.set(`${e.order} ${seat}`, this.last);
  }

  get count(): number {
    return this.rows.size;
  }
}

export class Fold {
  readonly seat: Seat;
  readonly from: number;
  readonly who: string;
  private readonly events: Stored[];
  private done = 0;

  constructor(who: string, seat: Seat, from: number, events: readonly Stored[]) {
    this.who = who;
    this.seat = seat;
    this.from = from;
    this.events = [...events];
  }

  get at(): number {
    return this.from + this.done;
  }

  get left(): number {
    return this.events.length - this.done;
  }

  get read(): number {
    return this.events.length;
  }

  step(n: number): void {
    for (const s of this.events.slice(this.done, this.done + n)) this.seat.apply(upcast(s.raw));
    this.done = Math.min(this.events.length, this.done + n);
  }

  extend(stored: Stored): void {
    this.events.push(stored);
    this.step(1);
  }
}
