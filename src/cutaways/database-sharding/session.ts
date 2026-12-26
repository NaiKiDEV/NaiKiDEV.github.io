import { BATCH, CUSTOMERS, INITIAL, LARGEST_CUSTOMER, MAX_BATCHES, ORDERS, SPAN, type Order } from "./orders.ts";
import { run, week, type Outcome, type Request } from "./router.ts";
import { Store, type KeyId, type PlacementId } from "./store.ts";

export type RequestId = "small" | "large" | "dates" | "id" | "latest" | "transfer";
export type Step = "write" | "add" | "remove";

export const REQUESTS: readonly RequestId[] = ["small", "large", "dates", "id", "latest", "transfer"];
export const MIN_SHARDS = 4;
export const MAX_SHARDS = 6;
export const LIMIT = 20;

export interface Scenario {
  readonly key: KeyId;
  readonly placement: PlacementId;
  readonly shards: number;
  readonly steps: readonly Step[];
  readonly request: RequestId | null;
}

export interface Snapshot {
  readonly store: Store;
  readonly rows: number;
  readonly written: ReadonlySet<number>;
  readonly moved: ReadonlySet<number>;
  readonly movedCells: readonly number[];
  readonly movedIn: readonly number[];
  readonly largest: readonly number[];
  readonly request: Request | null;
  readonly outcome: Outcome | null;
}

const SMALL_CUSTOMER = CUSTOMERS.indexOf("J. Shah");
const NEW_OWNER = CUSTOMERS.indexOf("M. Ellis");

const initial = ORDERS.slice(0, INITIAL);
const transferred = initial.filter((o) => o.customer === SMALL_CUSTOMER).at(-1)!;

export const REQUEST: Readonly<Record<RequestId, Request>> = {
  small: { kind: "customer", customer: SMALL_CUSTOMER },
  large: { kind: "customer", customer: LARGEST_CUSTOMER },
  dates: { kind: "dates", ...week(SPAN * 0.5) },
  id: { kind: "id", id: initial[Math.floor(INITIAL * 0.3)]!.id },
  latest: { kind: "latest", limit: LIMIT },
  transfer: { kind: "transfer", order: transferred, to: NEW_OWNER },
};

export function batches(steps: readonly Step[]): number {
  return steps.filter((s) => s === "write").length;
}

export function shardCount(scenario: Scenario): number {
  return scenario.steps.reduce((n, s) => (s === "add" ? n + 1 : s === "remove" ? n - 1 : n), scenario.shards);
}

export function allows(scenario: Scenario, step: Step): boolean {
  if (step === "write") return batches(scenario.steps) < MAX_BATCHES;
  const n = shardCount(scenario);
  return step === "add" ? n < MAX_SHARDS : n > MIN_SHARDS;
}

export function replay(scenario: Scenario): Snapshot {
  const store = new Store(scenario.key, scenario.placement, scenario.shards, initial);
  const written = new Set<number>();
  let moved = new Set<number>();
  let movedCells: number[] = [];
  let next = INITIAL;
  for (const step of scenario.steps) {
    if (step === "write") {
      for (const o of ORDERS.slice(next, next + BATCH)) {
        store.write(o);
        written.add(o.id);
      }
      next += BATCH;
      continue;
    }
    const before = [...store.owners];
    moved = step === "add" ? store.addShard() : store.removeShard();
    movedCells =
      scenario.placement === "logical"
        ? store.owners.flatMap((o, i) => (o === before[i] ? [] : [i]))
        : scenario.placement === "range" && step === "add"
          ? [store.owners.indexOf(store.shards.length - 1)]
          : [];
  }
  const request = scenario.request ? REQUEST[scenario.request] : null;
  let outcome: Outcome | null = null;
  if (request) {
    outcome = run(store, request);
    if (request.kind === "transfer") {
      const changed: Order = { ...request.order, customer: request.to };
      const crossed = store.replace(request.order, changed);
      moved = new Set(crossed ? [changed.id] : []);
      movedCells = [];
      outcome = {
        ...outcome,
        route: { ...outcome.route, cells: [...new Set([...outcome.route.cells, store.cellOf(changed)])].sort((a, b) => a - b) },
        asked: [...new Set([...outcome.asked, store.shardOf(changed)])].sort((a, b) => a - b),
        returned: new Set(),
        returnedBy: store.shards.map(() => 0),
        result: [],
      };
    }
  }
  return {
    store,
    rows: next,
    written,
    moved,
    movedCells,
    movedIn: store.shards.map((s) => s.all().filter((o) => moved.has(o.id)).length),
    largest: store.shards.map((s) => s.byCustomer(LARGEST_CUSTOMER).length),
    request,
    outcome,
  };
}
