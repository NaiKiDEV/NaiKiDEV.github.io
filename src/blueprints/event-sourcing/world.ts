import type { Tone } from "../kit/types";
import { NIGHTS, SEAT, SEATS, SNAPSHOT_EVERY, Seat, TONIGHT, UPCOMING, migrate, upcast, type Raw, type SeatEvent, type SeatState, type Status } from "./model";
import { SEED } from "./seed";
import { EventStore, Fold, Refunds, SeatMap, SeatTable } from "./store";

export type VariantId = "audit" | "alongside" | "sourced" | "snapshots";

export const fromRows = (v: VariantId): boolean => v === "audit" || v === "alongside";
export const hasProjection = (v: VariantId): boolean => v !== "audit";

export const fmt = (n: number): string => String(n).replace(/\B(?=(\d{3})+$)/g, ",");
export const plural = (n: number, word: string): string => `${fmt(n)} ${word}${n === 1 ? "" : "s"}`;
export const WORDS: Record<Raw["type"], string> = { SeatHeld: "hold", HoldExpired: "expired", SeatSold: "sale", SeatRefunded: "refund" };

function once<T>(make: () => T): () => T {
  let made: { readonly value: T } | null = null;
  return () => (made ??= { value: make() }).value;
}

const logOf = (raw: (r: Raw) => Raw) => (): EventStore => {
  const log = new EventStore();
  for (const e of SEED.events) log.append(e.stream, null, raw(e.raw));
  return log;
};
const events = once(logOf((r) => r));
const history = once(logOf(migrate));

function applied<T extends { apply(seat: string, e: SeatEvent): void }>(target: T): T {
  for (const e of SEED.events) target.apply(e.stream, upcast(e.raw));
  return target;
}
const table = once(() => applied(new SeatTable()));
const seatMap = once(() => applied(new SeatMap()));
const refundList = once(() => applied(new Refunds()));

export interface Snapshot {
  readonly version: number;
  readonly state: SeatState;
}

const snapshot = once((): Snapshot => {
  const stream = events().read(SEAT);
  const version = Math.floor(stream.length / SNAPSHOT_EVERY) * SNAPSHOT_EVERY;
  const seat = new Seat(SEAT);
  for (const s of stream.slice(0, version)) seat.apply(upcast(s.raw));
  return { version, state: seat.state() };
});

export interface Request {
  readonly key: string;
  readonly who: string;
  read: string;
  version: number | null;
  append: string;
  tone: "write" | "fail" | "ok" | "read" | "";
}

interface Attempt {
  readonly who: string;
  readonly version: number;
  readonly event: SeatEvent;
  readonly refused: boolean;
}

interface Scan {
  at: number;
  sales: number;
  converted: number;
  shown: { readonly raw: Raw; readonly event: SeatEvent } | null;
}

export interface Projection {
  readonly name: "Seat map" | "Refunds";
  at: number;
}

export class World {
  readonly variant: VariantId;
  readonly rows: SeatTable | null;
  readonly log: EventStore;
  snap: Snapshot | null;
  map: SeatMap;
  readonly refunds: Refunds;
  readonly before: number;
  readonly start: number;
  readonly mapped: Projection = { name: "Seat map", at: 0 };
  readonly refunded: Projection = { name: "Refunds", at: 0 };
  next: { readonly map: SeatMap; at: number } | null = null;
  readonly requests: Request[] = [];
  readonly folds: Fold[] = [];
  shown: Fold | null = null;
  readonly attempts: (Attempt | null)[] = [null, null];
  scan: Scan | null = null;
  rowRead = false;
  date = TONIGHT;
  changed: string | null = null;
  byHand: string | null = null;
  nextOrder = SEED.lastOrder + 1;
  nextCustomer = SEED.lastCustomer + 1;

  constructor(variant: VariantId) {
    this.variant = variant;
    this.log = new EventStore(variant === "audit" ? history() : events());
    this.rows = fromRows(variant) ? new SeatTable(table()) : null;
    this.snap = variant === "snapshots" ? snapshot() : null;
    this.map = new SeatMap(seatMap());
    this.refunds = new Refunds(refundList());
    this.before = this.log.version(SEAT);
    this.mapped.at = this.log.position;
    this.refunded.at = this.log.position;
    this.start = this.log.position;
  }

  fold(who: string): Fold {
    const from = this.snap?.version ?? 0;
    const fold = new Fold(who, this.snap ? Seat.from(SEAT, this.snap.state) : new Seat(SEAT), from, this.log.read(SEAT, from));
    this.folds.push(fold);
    return fold;
  }

  soldNight(): string {
    return UPCOMING.find((date) => this.map.isSold(SEAT, date))!;
  }

  drifted(): boolean {
    return this.byHand !== null && this.map.isSold(SEAT, this.byHand);
  }

  private reached(version: number): ReadonlySet<string> {
    return new Set(this.log.read(SEAT).slice(0, version).map((s) => s.raw.date));
  }

  nights(): string {
    const { rows, shown } = this;
    if (rows) return NIGHTS.map((date) => this.letter(date, rows.get(SEAT, date).status)).join("");
    if (!shown) return ".".repeat(NIGHTS.length);
    const reached = this.reached(shown.at);
    return NIGHTS.map((date) => (reached.has(date) ? this.letter(date, shown.seat.on(date)) : ".")).join("");
  }

  private letter(date: string, status: Status): string {
    if (date === this.changed) return status === "sold" ? "N" : "F";
    return status.charAt(0);
  }

  saved(): string {
    const { snap } = this;
    if (!snap) return "";
    const reached = this.reached(snap.version);
    const seat = Seat.from(SEAT, snap.state);
    return NIGHTS.map((date) => (reached.has(date) ? seat.on(date).charAt(0) : ".")).join("");
  }

  soldPerNight(map: SeatMap): number[] {
    return NIGHTS.map((date) => map.count(date));
  }

  hall(): string {
    return SEATS.map((seat) => (this.map.isSold(seat, this.date) ? "1" : "0")).join("");
  }

  marks(): Record<string, string> {
    const v = this.variant;
    const out: Record<string, string> = { db: v === "audit" ? plural(this.log.position, "row") : plural(this.log.position, "event") };
    if (this.rows) out.state = `B7 ${this.date} ${this.rows.get(SEAT, this.date).status}`;
    else out.seat = this.shown ? `B7 at version ${this.shown.at}` : "not loaded";
    if (this.snap) out.snap = "B7";
    if (hasProjection(v)) out.readdb = `B7 ${this.date} ${this.map.isSold(SEAT, this.date) ? "sold" : "free"}`;
    return out;
  }

  tones(): Record<string, Tone | undefined> {
    const tone = (changed: boolean): Tone | undefined => (changed ? "write" : undefined);
    return { db: tone(this.log.version(SEAT) > this.before), state: tone(this.changed !== null), seat: tone((this.shown?.at ?? 0) > this.before), readdb: tone(this.mapped.at > this.start) };
  }
}
