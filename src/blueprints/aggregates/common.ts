import type { RunContext, Tone } from "../kit/types";
import type { SeatId } from "./domain";

export type Buyer = "buyer-a" | "buyer-b";


export interface Flow {
  reset(): void;
  
  now(): number;
  advance(minutes: number): void;
  buy(ctx: RunContext, who: Buyer, seats: readonly SeatId[]): Promise<number | null>;
  addSeat(ctx: RunContext, who: Buyer, order: number, seat: SeatId): Promise<boolean>;
  expire(ctx: RunContext): Promise<void>;
  marks(): Record<string, string>;
}

const clientArrow = (who: Buyer): string => (who === "buyer-a" ? "c-a-api" : "c-b-api");

export async function request(ctx: RunContext, who: Buyer, label: string): Promise<void> {
  await ctx.hop(clientArrow(who), label, { ms: 260 });
}

export async function respond(ctx: RunContext, who: Buyer, status: string, mark: string, tone: Tone): Promise<void> {
  await ctx.hop(clientArrow(who), status, { back: true, ms: 260, tone });
  ctx.mark(who, mark, tone);
}


export function holders(entries: Iterable<[string, number | null]>): string {
  const held = [...entries].filter((e): e is [string, number] => e[1] !== null);
  if (held.length === 0) return "0 seats held";
  if (held.length <= 2) return held.map(([s, o]) => `${s}: ${o}`).join(", ");
  return `${held.length} seats held`;
}

export const FAST = 120;
export const DB = 170;
