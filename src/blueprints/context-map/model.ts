export type Policy = "conformist" | "acl" | "ohs";
export type SeatState = "free" | "sold" | "taken" | "blocked";
export type Channel = "COUNTER" | "PHONE" | "WEB";

export const SHOW = "performance 12";
export const PRICE = "45.00";
const LEGACY_PRICE = "45,00";
const SEEDED = ["A1", "A2", "A3", "A4"];
const PREFER = {
  counter: ["B7", "B8", "B9", "B10", "B11", "B12"],
  online: ["C4", "C5", "C6", "C7", "C8"],
  hold: ["C3", "D1", "D2", "D3"],
} as const;
const SEATS: readonly string[] = [...PREFER.counter, ...PREFER.online, ...PREFER.hold];

export type Pick = keyof typeof PREFER;

export const legacySeat = (seat: string): string => `${seat.slice(0, 1)}/${seat.slice(1).padStart(2, "0")}`;

export function seatFrom(code: string): string {
  const [row = "", n = "0"] = code.split("/");
  return `${row}${Number(n)}`;
}

export interface Booking {
  ref: string;
  seat: string;
  status: string;
  price: string;
  channel: Channel;
  change: number;
}

export interface NewBooking {
  seat: string;
  ref: string;
  status: string;
  price: string;
  channel: Channel;
}

export type Push = { ok: true; booking: Booking } | { ok: false; reason: string };

export class CounterSystem {
  readonly bookings: Booking[] = [];
  paid = "PAID";
  holds = false;
  private refs = 20926;
  private changes = 37;

  get head(): number {
    return this.changes;
  }

  statuses(): string[] {
    return [this.paid, "CANC", ...(this.holds ? ["HELD"] : [])];
  }

  occupant(code: string): Booking | undefined {
    return this.bookings.find((b) => b.seat === code && b.status !== "CANC");
  }

  find(ref: string): Booking | undefined {
    return this.bookings.find((b) => b.ref === ref);
  }

  since(change: number): Booking[] {
    return this.bookings.filter((b) => b.change > change).map((b) => ({ ...b }));
  }

  sell(seat: string): Booking {
    this.refs += 1;
    return this.add({ ref: `BK-${this.refs}`, seat: legacySeat(seat), status: this.paid, price: LEGACY_PRICE, channel: "COUNTER" });
  }

  hold(seat: string): Booking {
    this.refs += 1;
    return this.add({ ref: `BK-${this.refs}`, seat: legacySeat(seat), status: "HELD", price: LEGACY_PRICE, channel: "PHONE" });
  }

  push(input: NewBooking): Push {
    const taken = this.occupant(input.seat);
    if (taken) return { ok: false, reason: `${input.seat} is ${taken.status} on ${taken.ref}` };
    if (!this.statuses().includes(input.status)) return { ok: false, reason: `unknown status ${input.status}` };
    return { ok: true, booking: this.add(input) };
  }

  rename(): boolean {
    if (this.paid === "SETTLED") return false;
    this.paid = "SETTLED";
    for (const b of this.bookings) if (b.status === "PAID") b.status = "SETTLED";
    return true;
  }

  addHolds(): boolean {
    if (this.holds) return false;
    this.holds = true;
    return true;
  }

  private add(input: NewBooking): Booking {
    this.changes += 1;
    const booking: Booking = { ...input, change: this.changes };
    this.bookings.push(booking);
    return { ...booking };
  }
}

export interface Order {
  id: number;
  seat: string;
  barcode: string;
}

export interface CounterSale {
  ref: string;
  seat: string;
  price: string;
}

export interface SeatSold {
  type: "SeatSold";
  order: number;
  seat: string;
  price: string;
  channel: "online";
}

export interface TicketSold {
  type: "TicketSold";
  version: 1;
  barcode: string;
  show: string;
  seat: string;
}

export type Published =
  | { type: "SeatTaken"; seat: string }
  | { type: "SeatReleased"; seat: string }
  | { type: "TicketPaid"; seat: string; barcode: string };

type SeatMeaning = "sold" | "released";

export type Inbound = { ok: true; sale: CounterSale; meaning: SeatMeaning } | { ok: false; reason: string };

export class World {
  readonly counter = new CounterSystem();
  cursor: number;
  readonly copies: Booking[] = [];
  readonly orders = new Map<string, Order>();
  readonly counterSales = new Map<string, CounterSale>();
  readonly blocked = new Map<string, string>();
  readonly parked: Booking[] = [];
  readonly ids = new Map<number, string>();
  readonly taken = new Set<string>();
  readonly tickets = new Map<string, string>();
  readonly translations: Record<string, SeatMeaning> = { PAID: "sold", CANC: "released" };
  readonly host: Record<string, readonly Published["type"][]> = { PAID: ["SeatTaken", "TicketPaid"], CANC: ["SeatReleased"] };
  private nextOrder = 1041;

  constructor(readonly policy: Policy) {
    this.cursor = this.counter.head;
    for (const seat of SEEDED) this.counter.sell(seat);
    for (const b of this.counter.since(this.cursor)) {
      if (policy === "conformist") this.copy(b);
      else if (policy === "acl") {
        const r = this.translate(b);
        if (r.ok) this.accept(r);
      } else for (const event of this.hostTranslate(b) ?? []) this.receive(event);
    }
    this.cursor = this.counter.head;
  }

  state(seat: string): SeatState {
    if (this.policy === "conformist") {
      return this.copies.some((b) => b.seat === legacySeat(seat) && b.status === "PAID") ? "sold" : "free";
    }
    if (this.orders.has(seat) || this.counterSales.has(seat)) return "sold";
    if (this.policy === "acl") return this.blocked.has(seat) ? "blocked" : "free";
    return this.taken.has(seat) ? "taken" : "free";
  }

  pick(kind: Pick): string | null {
    const free = (s: string): boolean => !this.counter.occupant(legacySeat(s)) && this.state(s) === "free";
    return PREFER[kind].find(free) ?? SEATS.find(free) ?? null;
  }

  copy(b: Booking): void {
    const i = this.copies.findIndex((c) => c.ref === b.ref);
    if (i >= 0) this.copies[i] = { ...b };
    else this.copies.push({ ...b });
  }

  isOwn(b: Booking): boolean {
    return b.channel === "WEB" && [...this.ids.values()].includes(b.ref);
  }

  translate(b: Booking): Inbound {
    const meaning = this.translations[b.status];
    if (!meaning) return { ok: false, reason: `unknown status ${b.status}` };
    return { ok: true, meaning, sale: { ref: b.ref, seat: seatFrom(b.seat), price: `${b.price.replace(",", ".")} EUR` } };
  }

  accept(r: Extract<Inbound, { ok: true }>): void {
    const { sale } = r;
    if (r.meaning === "released") {
      this.counterSales.delete(sale.seat);
      this.tickets.delete(sale.ref);
      return;
    }
    this.counterSales.set(sale.seat, sale);
    this.tickets.set(sale.ref, sale.seat);
  }

  park(b: Booking): void {
    this.parked.push(b);
    this.blocked.set(seatFrom(b.seat), b.ref);
  }

  hostTranslate(b: Booking): Published[] | null {
    const types = this.host[b.status];
    if (!types) return null;
    const seat = seatFrom(b.seat);
    return types.map((type) => (type === "TicketPaid" ? { type, seat, barcode: b.ref } : { type, seat }));
  }

  receive(event: Published): void {
    if (event.type === "SeatTaken") this.taken.add(event.seat);
    else if (event.type === "SeatReleased") this.taken.delete(event.seat);
    else this.tickets.set(event.barcode, event.seat);
  }

  bookOnline(seat: string): Booking {
    const id = this.nextOrder++;
    const booking: Booking = { ref: `WEB-${id}`, seat: legacySeat(seat), status: "PAID", price: LEGACY_PRICE, channel: "WEB", change: 0 };
    this.copies.push(booking);
    return { ...booking };
  }

  placeOrder(seat: string): { order: Order; event: SeatSold } {
    const id = this.nextOrder++;
    const barcode = this.policy === "acl" ? `T${id}-${seat}` : `WEB-${id}`;
    const order: Order = { id, seat, barcode };
    this.orders.set(seat, order);
    return { order, event: { type: "SeatSold", order: id, seat, price: PRICE, channel: "online" } };
  }

  publish(event: SeatSold): TicketSold {
    const order = this.orders.get(event.seat);
    const ticket: TicketSold = { type: "TicketSold", version: 1, barcode: order?.barcode ?? "", show: SHOW, seat: event.seat };
    this.tickets.set(ticket.barcode, ticket.seat);
    return ticket;
  }

  outbound(order: Order): NewBooking {
    const status = Object.keys(this.translations).find((k) => this.translations[k] === "sold") ?? "PAID";
    return { seat: legacySeat(order.seat), ref: `WEB-${order.id}`, status, price: LEGACY_PRICE, channel: "WEB" };
  }

  hostOutbound(order: Order): NewBooking {
    return { seat: legacySeat(order.seat), ref: `WEB-${order.id}`, status: this.counter.paid, price: LEGACY_PRICE, channel: "WEB" };
  }

  rename(): boolean {
    const first = this.counter.rename();
    if (first && this.policy === "ohs") this.host.SETTLED = this.host.PAID ?? [];
    return first;
  }

  addHolds(): boolean {
    const first = this.counter.addHolds();
    if (first && this.policy === "ohs") this.host.HELD = ["SeatTaken"];
    return first;
  }

  admits(barcode: string): { admit: boolean; status: string } {
    if (this.policy === "conformist") {
      const status = this.counter.find(barcode)?.status ?? "not found";
      return { admit: status === "PAID", status };
    }
    return { admit: this.tickets.has(barcode), status: "" };
  }

  marks(): Record<string, string> {
    const all = [...SEEDED, ...SEATS];
    const count = (state: SeatState): number => all.filter((s) => this.state(s) === state).length;
    if (this.policy === "conformist") return { sales: `${count("sold")} sold` };
    const sold = count("sold");
    const sales =
      this.policy === "acl"
        ? this.blocked.size > 0
          ? `${sold} sold, ${this.blocked.size} blocked`
          : `${sold} sold`
        : `${sold + count("taken")} taken`;
    return { sales, entry: `${this.tickets.size} tickets` };
  }
}
