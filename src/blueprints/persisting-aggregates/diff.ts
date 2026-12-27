import type { FeeRow, TicketRow } from "./db";

export interface Diff<T> {
  readonly added: readonly T[];
  readonly changed: readonly T[];
  readonly removed: readonly T[];
}

function diff<T>(before: readonly T[], now: readonly T[], key: (row: T) => number, same: (a: T, b: T) => boolean): Diff<T> {
  const old = new Map(before.map((row) => [key(row), row]));
  const kept = new Set(now.map(key));
  return {
    added: now.filter((row) => !old.has(key(row))),
    changed: now.filter((row) => old.has(key(row)) && !same(old.get(key(row))!, row)),
    removed: before.filter((row) => !kept.has(key(row))),
  };
}

const samePrice = (a: TicketRow | FeeRow, b: TicketRow | FeeRow): boolean => a.price_amount === b.price_amount && a.price_currency === b.price_currency;
const sameFee = (a: FeeRow, b: FeeRow): boolean => a.name === b.name && samePrice(a, b);

export const diffTickets = (before: readonly TicketRow[], now: readonly TicketRow[]): Diff<TicketRow> => diff(before, now, (t) => t.number, (a, b) => a.seat === b.seat && samePrice(a, b));

export const diffFees = (before: readonly FeeRow[], now: readonly FeeRow[]): Diff<FeeRow> => diff(before, now, (f) => f.position, sameFee);

export const sameList = (before: readonly FeeRow[], now: readonly FeeRow[]): boolean => before.length === now.length && now.every((f, i) => sameFee(f, before[i]!));
