import { PAST, SEAT, SEATS, UPCOMING, amount, priceOf, type Raw } from "./model";

const CURRENCY_FROM = PAST.indexOf("1 Nov");

function prng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Seeded {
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
