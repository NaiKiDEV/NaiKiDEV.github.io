import { ORDER } from "../kit/example.ts";

export type OrdersAnswer = "answer" | "none" | "fail" | "wait";
export type PaymentsAnswer = "answer" | "fail";
export type Indicator = "skeleton" | "spinner";
export type Payment = "Paid" | "Pending";

export interface Scenario {
  readonly id: string;
  readonly orders: OrdersAnswer;
  readonly payments: PaymentsAnswer;
  readonly condition: string;
}

export interface OrderRow {
  readonly id: number;
  readonly seats: readonly string[];
  readonly cents: number;
}

export type Loaded =
  | { readonly state: "loading" }
  | { readonly state: "error" }
  | { readonly state: "empty" }
  | { readonly state: "partial"; readonly orders: readonly OrderRow[] }
  | { readonly state: "full"; readonly orders: readonly OrderRow[]; readonly payments: Readonly<Record<number, Payment>> };

export type ScreenState = Loaded["state"];

export const STATE_NAMES: Readonly<Record<ScreenState, string>> = {
  loading: "Loading",
  empty: "Empty",
  error: "Error",
  partial: "Partial",
  full: "Full",
};

export const SCENARIOS: readonly Scenario[] = [
  { id: "loading", orders: "wait", payments: "answer", condition: "Orders: no answer yet" },
  { id: "empty", orders: "none", payments: "answer", condition: "Orders: none sold" },
  { id: "error", orders: "fail", payments: "answer", condition: "Orders: request failed" },
  { id: "partial", orders: "answer", payments: "fail", condition: "Payment status: request failed" },
  { id: "full", orders: "answer", payments: "answer", condition: "Orders and payment status: answered" },
];

export const INDICATORS: readonly { id: Indicator; label: string }[] = [
  { id: "skeleton", label: "Skeleton" },
  { id: "spinner", label: "Spinner" },
];

const ORDERS: readonly OrderRow[] = [
  { id: 1038, seats: ["A3", "A4", "A5"], cents: 13500 },
  { id: 1039, seats: ["C4", "C5"], cents: 9000 },
  { id: 1040, seats: ["D6", "D7"], cents: 9000 },
  { id: ORDER.id, seats: ORDER.seats.map((s) => s.seat), cents: 9000 },
];

const PAYMENTS: Readonly<Record<number, Payment>> = {
  1038: "Paid",
  1039: "Paid",
  1040: "Paid",
  [ORDER.id]: "Pending",
};

const LATENCY = 900;

function after<T>(answer: () => T): Promise<T> {
  return new Promise((done, failed) => {
    setTimeout(() => {
      try {
        done(answer());
      } catch (error) {
        failed(error);
      }
    }, LATENCY);
  });
}

function fetchOrders(answer: OrdersAnswer): Promise<readonly OrderRow[]> {
  if (answer === "wait") return new Promise(() => undefined);
  return after(() => {
    if (answer === "fail") throw new Error("orders");
    return answer === "none" ? [] : ORDERS;
  });
}

function fetchPayments(answer: PaymentsAnswer): Promise<Readonly<Record<number, Payment>>> {
  return after(() => {
    if (answer === "fail") throw new Error("payments");
    return PAYMENTS;
  });
}

export async function load(scenario: Scenario): Promise<Loaded> {
  const [orders, payments] = await Promise.allSettled([fetchOrders(scenario.orders), fetchPayments(scenario.payments)]);
  if (orders.status === "rejected") return { state: "error" };
  if (orders.value.length === 0) return { state: "empty" };
  if (payments.status === "rejected") return { state: "partial", orders: orders.value };
  return { state: "full", orders: orders.value, payments: payments.value };
}

const money = new Intl.NumberFormat("en-GB", { style: "currency", currency: "EUR" });
const list = new Intl.ListFormat("en-GB", { type: "conjunction" });

function row(order: OrderRow, tag: string, kind: string): string {
  return `<li class="ds-row"><div><p class="ds-label">Order ${order.id}</p><p class="ds-text ds-small ds-muted">${list.format(order.seats)}</p></div><div class="ps-end"><span class="ds-num">${money.format(order.cents / 100)}</span><span class="ds-tag ps-tag" data-pay="${kind}">${tag}</span></div></li>`;
}

function skeleton(): string {
  const one = `<li class="ds-row"><div class="ps-skel-text"><span class="ps-skel ps-skel-a"></span><span class="ps-skel ps-skel-b"></span></div><span class="ps-skel ps-skel-c"></span></li>`;
  return `<ul class="ds-rows" aria-label="Loading orders">${one.repeat(ORDERS.length)}</ul>`;
}

function spinner(): string {
  return `<div class="ps-center"><span class="ps-spinner" aria-hidden="true"></span><p class="ds-text ds-small ds-muted">Loading orders</p></div>`;
}

export function body(loaded: Loaded, indicator: Indicator): string {
  switch (loaded.state) {
    case "loading":
      return indicator === "skeleton" ? skeleton() : spinner();
    case "empty":
      return `<div class="ps-center"><p class="ds-label">No orders yet</p><p class="ds-text ds-small ds-muted">Orders for this performance are listed here once a ticket is sold.</p><button type="button" class="ds-button" data-variant="secondary" tabindex="-1">Open seat map</button></div>`;
    case "error":
      return `<div class="ps-center"><p class="ds-label">Orders couldn't be loaded</p><p class="ds-text ds-small ds-muted">The order service returned an error.</p><button type="button" class="ds-button ps-retry" data-variant="secondary" data-retry>Try again</button></div>`;
    case "partial":
      return `<p class="ps-warn"><span>Payment status couldn't be loaded.</span><button type="button" class="ps-link" data-retry>Try again</button></p><ul class="ds-rows">${loaded.orders.map((o) => row(o, "Unknown", "unknown")).join("")}</ul>`;
    case "full":
      return `<ul class="ds-rows">${loaded.orders.map((o) => row(o, loaded.payments[o.id] ?? "Unknown", (loaded.payments[o.id] ?? "unknown").toLowerCase())).join("")}</ul>`;
  }
}
