import { FIRST_ORDER, PER_ROW, ROWS, seatIds } from "./domain";

interface EarlierOrder {
  readonly id: number;
  readonly seats: readonly string[];
  readonly placedAt: number;
}

const EARLIER = 40;
const AISLES = [6, 18];

function kept(row: string, n: number): boolean {
  return (row === "B" && n >= 5 && n <= 10) || (row === "C" && n <= 8);
}

function sell(): EarlierOrder[] {
  const orders: EarlierOrder[] = [];
  const taken = new Set<string>();
  let state = 20261226;
  const next = (below: number): number => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return (state >>> 8) % below;
  };
  while (orders.length < EARLIER) {
    const row = ROWS[Math.min(next(ROWS.length), next(ROWS.length) + 3)]!;
    const size = 2 + next(5);
    const first = 1 + next(PER_ROW - size + 1);
    const crosses = AISLES.some((a) => first <= a && first + size - 1 > a);
    const seats = Array.from({ length: size }, (_, i) => `${row}${first + i}`);
    if (crosses || seats.some((s, i) => taken.has(s) || kept(row, first + i))) continue;
    for (const s of seats) taken.add(s);
    orders.push({ id: FIRST_ORDER - EARLIER + orders.length, seats, placedAt: orders.length - 400 });
  }
  return orders;
}

export const EARLIER_ORDERS: readonly EarlierOrder[] = sell();

export const SOLD: ReadonlyMap<string, number> = new Map(EARLIER_ORDERS.flatMap((o) => o.seats.map((s): [string, number] => [s, o.id])));

export const SEATS: readonly string[] = seatIds();
