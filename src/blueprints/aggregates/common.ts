import type { RunContext, Tone } from "../kit/types";
import { list, plural, type SeatId } from "./domain";
import type { Bound, Buyer, Room, Work } from "./room";

export interface StoredSeats {
  readonly seats: readonly string[];
  readonly holder: number | null;
  readonly note: string;
}

interface StoredOrder {
  readonly id: number;
  readonly seats: readonly string[];
  readonly status: string;
  readonly version?: number;
}

export interface Stored {
  readonly hall: string;
  readonly bound: Bound;
  readonly touched: readonly StoredSeats[];
  readonly orders: readonly StoredOrder[];
  readonly placed?: number;
}

export interface Flow {
  readonly lag: number;
  reset(): void;
  room(): Room;
  advance(minutes: number): void;
  buy(ctx: RunContext, who: Buyer, seats: readonly SeatId[]): Promise<number | null>;
  addSeat(ctx: RunContext, who: Buyer, order: number, seat: SeatId): Promise<boolean>;
  expire(ctx: RunContext): Promise<void>;
  stored(): Stored;
  marks(): Record<string, string>;
}

const WEB = 340;
export const CALL = 220;
export const DB = 380;

const clientArrow = (who: Buyer): string => (who === "buyer-a" ? "c-a-api" : "c-b-api");
export const letter = (who: Buyer): string => (who === "buyer-a" ? "A" : "B");

export async function request(ctx: RunContext, room: Room, who: Buyer, label: string, seats: readonly string[]): Promise<void> {
  room.ask(who, seats);
  await ctx.hop(clientArrow(who), label, { ms: WEB, carry: list(seats) });
}

export async function respond(ctx: RunContext, room: Room, who: Buyer, status: string, text: string, tone: Tone): Promise<void> {
  await ctx.hop(clientArrow(who), `${status}, ${text}`, { back: true, ms: WEB, tone, carry: status });
  room.answer(who, text, tone);
  ctx.mark(who, status, tone);
}

export function grouped(touched: Iterable<string>, holder: (seat: string) => number | null, note: (seat: string) => string = () => ""): StoredSeats[] {
  const groups: { seats: string[]; holder: number | null; note: string }[] = [];
  for (const seat of touched) {
    const by = holder(seat);
    const text = note(seat);
    const last = groups[groups.length - 1];
    if (last && last.holder === by && last.note === text) last.seats.push(seat);
    else groups.push({ seats: [seat], holder: by, note: text });
  }
  return groups;
}

export const loadCarry = (work: Work, seats: number, version: number): string => work.say(`${plural(seats, "row")}, version ${version}`);
