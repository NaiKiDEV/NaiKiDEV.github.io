import { CUSTOMERS, CUSTOMER_LABELS, dateText } from "./orders.ts";
import type { Snapshot } from "./session.ts";
import { LOGICAL, SUFFIXES, type KeyId, type Store } from "./store.ts";

const KEY_NAME: Record<KeyId, string> = {
  time: "order time",
  customer: "customer",
  split: "customer and suffix",
};

export function count(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+$)/g, ",");
}

function join(items: readonly (string | number)[]): string {
  if (items.length < 2) return String(items[0] ?? "");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

export function shardList(shards: readonly number[]): string {
  return `${shards.length === 1 ? "shard" : "shards"} ${join(shards.map((s) => s + 1))}`;
}

export function mapTitle(store: Store): string {
  const key = KEY_NAME[store.key];
  if (store.placement === "range") return `Ranges of ${key}`;
  if (store.placement === "modulo") return `Hash of ${key}, modulo ${store.shards.length}`;
  return `${LOGICAL} logical shards, by hash of ${key}`;
}

export function boundLabel(store: Store, cell: number): string {
  const at = cell === 0 ? 0 : store.bounds[cell - 1]!;
  if (store.key === "time") return dateText(at);
  return CUSTOMER_LABELS[store.key === "customer" ? at : Math.floor(at / SUFFIXES)]!;
}

export function requestText(s: Snapshot): string {
  const r = s.request;
  if (!r) return s.written.size ? `${count(s.written.size)} new orders, each written to the shard of its key` : "No request";
  switch (r.kind) {
    case "customer":
      return `Orders of ${CUSTOMERS[r.customer]}`;
    case "dates":
      return `Orders placed ${dateText(r.from)} to ${dateText(r.to - 1)}`;
    case "id":
      return `Order ${r.id}`;
    case "latest":
      return `Latest ${r.limit} orders of all customers`;
    case "transfer":
      return `Order ${r.order.id} changes owner from ${CUSTOMERS[r.order.customer]} to ${CUSTOMERS[r.to]}`;
  }
}

function ruleText(store: Store): string {
  const key = KEY_NAME[store.key];
  if (store.placement === "range") return `An order belongs to the shard whose range holds its ${key}`;
  if (store.placement === "modulo") return `The remainder of the hash divided by ${store.shards.length} picks the shard`;
  return `The hash modulo ${LOGICAL} picks a logical shard, and a table gives its shard`;
}

export function routeText(s: Snapshot): string {
  const { store, request, outcome } = s;
  if (!request || !outcome) return ruleText(store);
  const { route, asked } = outcome;
  const all = `so all ${store.shards.length} shards are asked`;
  if (request.kind === "transfer" && store.key !== "time") {
    if (asked.length === 1) return `Both customers' keys are on ${shardList(asked)}, so the row stays there`;
    const to = store.shardOf({ ...request.order, customer: request.to });
    const from = asked.find((a) => a !== to)!;
    return `The customer is in the shard key, so the row moves from shard ${from + 1} to shard ${to + 1}`;
  }
  switch (route.reason) {
    case "key": {
      if (store.placement === "range") return `The customer's range is on ${shardList(asked)}`;
      const cell = route.cells[0]!;
      const hash = count(route.hash!);
      if (store.placement === "modulo") return `Hash ${hash} modulo ${store.shards.length} is ${cell}, held by ${shardList(asked)}`;
      return `Hash ${hash} modulo ${LOGICAL} is ${cell}, and logical shard ${cell} is on ${shardList(asked)}`;
    }
    case "suffixes":
      return `One key for each suffix, held by ${shardList(asked)}`;
    case "ranges":
      return route.cells.length === 1 ? `The dates fall in one range, on ${shardList(asked)}` : `The dates fall in ${route.cells.length} ranges, on ${shardList(asked)}`;
    case "sorted":
      return `Ranges are in time order, so the last one is read first, on ${shardList(asked)}`;
    case "scattered":
      return `Hashing separates neighbouring times, ${all}`;
    case "none":
      return `The request doesn't contain the shard key, ${all}`;
  }
}

export function summaryText(s: Snapshot): string {
  const shards = s.store.shards
    .map((shard, i) => {
      const parts = [`${count(shard.size)} rows`];
      if (shard.written) parts.push(`${shard.written} new`);
      if (s.outcome?.asked.includes(i)) parts.push(`${s.outcome.readBy[i]} read`, `${s.outcome.returnedBy[i]} returned`);
      if (s.movedIn[i]) parts.push(`${s.movedIn[i]} moved in`);
      return `Shard ${i + 1}: ${parts.join(", ")}.`;
    })
    .join(" ");
  return `${mapTitle(s.store)}. ${shards}`;
}
