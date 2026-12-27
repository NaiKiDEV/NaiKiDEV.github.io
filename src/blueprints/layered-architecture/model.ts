import type { Tone } from "../kit/types";

export type VariantId = "strict" | "relaxed" | "inverted" | "slices";

export const VARIANTS: readonly VariantId[] = ["strict", "relaxed", "inverted", "slices"];
export const PRICE = "45.00";
export const ROWS = ["A", "B", "C", "D", "E"];
export const PER_ROW = 8;
export const TOTAL = ROWS.length * PER_ROW;

const FIRST_ORDER = 1041;

export class SeatTaken extends Error {}

export interface Seat {
  readonly id: string;
  readonly sold: boolean;
}

export class Order {
  readonly id: number;
  readonly seat: string;
  readonly price: string;

  private constructor(id: number, seat: string, price: string) {
    this.id = id;
    this.seat = seat;
    this.price = price;
  }

  static place(id: number, seat: Seat): Order {
    if (seat.sold) throw new SeatTaken(seat.id);
    return new Order(id, seat.id, PRICE);
  }
}

export interface OrderRow {
  readonly id: number;
  readonly seat: string;
  readonly price: string;
}

export class Database {
  readonly orders: OrderRow[] = [];
  readonly read = new Set<string>();
  private readonly ids: readonly string[] = ROWS.flatMap((row) => Array.from({ length: PER_ROW }, (_, i) => `${row}${i + 1}`));

  constructor() {
    const taken = this.ids.filter((_, i) => (i + 1) % 3 === 0);
    taken.forEach((seat, i) => this.orders.push({ id: FIRST_ORDER - taken.length + i, seat, price: PRICE }));
  }

  private sold(id: string): boolean {
    return this.orders.some((o) => o.seat === id);
  }

  all(): Seat[] {
    return this.ids.map((id) => ({ id, sold: this.sold(id) }));
  }

  selectAll(): Seat[] {
    for (const id of this.ids) this.read.add(id);
    return this.all();
  }

  select(id: string): Seat {
    this.read.add(id);
    return { id, sold: this.sold(id) };
  }

  insert(order: Order): void {
    this.orders.push({ id: order.id, seat: order.seat, price: order.price });
  }

  soldCount(): number {
    return this.orders.length;
  }
}

export interface Step {
  readonly key: string;
  text: string;
  result: string;
  state: "idle" | "running" | "done" | "failed";
}

export interface Statement {
  readonly call: string;
  readonly sql: string;
  rows: string;
}

const step = (key: string, text: string): Step => ({ key, text, result: "", state: "idle" });

export function buySteps(v: VariantId): Step[] {
  return v === "slices"
    ? [step("load", "SELECT seat"), step("place", "Order.place"), step("charge", "charge the card"), step("save", "INSERT order")]
    : [step("load", "load the seat"), step("place", "ask Order"), step("charge", "charge the card"), step("save", "save the order")];
}

export function mapSteps(v: VariantId): Step[] {
  return v === "slices" ? [step("load", "SELECT id, sold")] : [step("load", "load all seats"), step("return", "return them")];
}

export const REFUND_STEPS: readonly Step[] = [step("load", "SELECT order"), step("refund", "order.refund"), step("save", "UPDATE order")];

export class World {
  readonly variant: VariantId;
  readonly db = new Database();
  request = "";
  call = "";
  result = "";
  response = "";
  outcome: Tone = "write";
  operation = "buy(seat)";
  steps: Step[];
  readonly mapSteps: Step[];
  asked: Seat | null = null;
  placed: Order | null = null;
  refused = false;
  statements: Statement[] = [];
  charge: { readonly amount: string; answer: string } | null = null;
  sent: readonly Seat[] = [];
  private next = FIRST_ORDER;

  constructor(variant: VariantId) {
    this.variant = variant;
    this.steps = buySteps(variant);
    this.mapSteps = mapSteps(variant);
  }

  newOrder(): number {
    return this.next++;
  }

  free(): Seat {
    return this.db.all().find((s) => !s.sold)!;
  }

  taken(): Seat {
    return this.db.all().find((s) => s.sold)!;
  }

  step(key: string, change: Partial<Omit<Step, "key">>, steps: Step[] = this.steps): void {
    const found = steps.find((s) => s.key === key);
    if (found) Object.assign(found, change);
  }
}
