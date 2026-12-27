import { LIMIT, seed, ticketsHeld, type CustomerRow, type Discount, type Customer, type Money, type Order, type PromoCode, type Show, type World } from "./model";

export type Variant = "use-case" | "entity" | "service" | "policy" | "spec";

export const VARIANTS: readonly Variant[] = ["use-case", "entity", "service", "policy", "spec"];

export interface Purchase {
  readonly customer: number;
  readonly show: number;
  readonly seats: readonly string[];
  readonly code: string | null;
}

export type Fact = "stage" | "price" | "discounts" | "member" | "percent" | "until";

export interface StepRow {
  readonly key: string;
  text: string;
  state: "idle" | "done" | "failed";
}

export interface Answer {
  readonly text: string;
  readonly ok: boolean | null;
}

export interface PriceLine {
  readonly seat: string;
  readonly base: Money;
  discount: Discount | null;
}

export interface Listed extends CustomerRow {
  ok: boolean | null;
}

const PURCHASE_STEPS: Readonly<Record<"services" | "entity", readonly string[]>> = {
  services: ["load", "check", "price", "place", "save", "charge"],
  entity: ["load", "order", "save", "charge"],
};

export class Desk {
  readonly variant: Variant;
  readonly w: World = seed();
  readonly purchase: Purchase | null;
  readonly show: Show;
  readonly customer: Customer;
  readonly code: PromoCode | null;
  readonly facts = new Set<Fact>();
  readonly answers = new Map<string, Answer>();
  steps: StepRow[];
  held: number | null = null;
  wanted: number | null = null;
  allowed: boolean | null = null;
  price: PriceLine | null = null;
  order: Order | null = null;
  saved = false;
  query: readonly string[] | null = null;
  list: Listed[] | null = null;
  listed = false;
  checked = false;

  constructor(variant: Variant, purchase: Purchase | null, show = purchase?.show ?? 12) {
    this.variant = variant;
    this.purchase = purchase;
    this.show = this.w.shows.get(show)!;
    this.customer = this.w.customers.get(purchase?.customer ?? 208)!;
    this.code = purchase?.code ? (this.w.codes.get(purchase.code) ?? null) : null;
    this.steps = PURCHASE_STEPS[variant === "entity" ? "entity" : "services"].map((key) => ({ key, text: "", state: "idle" }));
  }

  plan(keys: readonly string[]): void {
    this.steps = keys.map((key) => ({ key, text: "", state: "idle" }));
  }

  did(key: string, text: string, state: StepRow["state"] = "done"): void {
    const step = this.steps.find((s) => s.key === key);
    if (!step) return;
    step.text = text;
    step.state = state;
  }

  count(): number {
    this.held = ticketsHeld(this.w, this.customer.id, this.show.id);
    return this.held;
  }

  after(): number | null {
    return this.held === null || this.wanted === null ? null : this.held + this.wanted;
  }

  over(): boolean {
    return (this.after() ?? 0) > LIMIT;
  }
}
