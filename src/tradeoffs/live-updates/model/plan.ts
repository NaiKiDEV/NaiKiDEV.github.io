import { hashKey, seeded, type Random } from "../../../figures/kit/tape/random.ts";
import type { Card, Change, Column, Snapshot } from "../client/web.ts";
import {
  CHANGES_UNTIL_MS,
  DROP_MAX_MS,
  DROP_MIN_MS,
  DROP_WINDOWS,
  HIDDEN_FROM_MS,
  HIDDEN_UNTIL_MS,
} from "./constants.ts";

export type Rate = "quiet" | "steady" | "busy";
export type Network = "steady" | "drops";
export type Path = "direct" | "idle" | "buffer";
export type Tab = "front" | "background";

export interface Conditions {
  readonly rate: Rate;
  readonly network: Network;
  readonly path: Path;
  readonly tab: Tab;
}

export interface Span {
  readonly start: number;
  readonly end: number;
}

export interface Timed {
  readonly at: number;
  readonly change: Change;
}

export interface Plan {
  readonly initial: Snapshot;
  readonly changes: readonly Timed[];
  readonly outages: readonly Span[];
  readonly hidden: Span | null;
}

export const MEAN_GAP_MS: Record<Rate, number> = { quiet: 20_000, steady: 2_000, busy: 200 };

const COLUMNS: readonly Column[] = ["todo", "doing", "review", "done"];
const PEOPLE = ["mira", "jonas", "ada", "tomas", "li", "noor"] as const;
const TITLES = [
  "Fix login redirect on Safari",
  "Invoice PDF cuts off long addresses",
  "Rate limit the export endpoint",
  "Move uploads to signed URLs",
  "Empty state for the search page",
  "Retry webhooks with backoff",
  "Drop the old v1 billing routes",
  "Dark mode contrast on tables",
  "Index orders by customer and date",
  "Copy tweaks on the pricing page",
  "Flaky test in checkout flow",
  "Audit log for role changes",
  "Paginate the activity feed",
  "Show sync status in the header",
  "Timezone bug in weekly report",
  "Split the settings page",
  "Upgrade the queue client",
  "Alert when disk passes 80%",
  "Keyboard shortcuts for the board",
  "Cache avatars at the edge",
] as const;

function initialCards(random: Random): readonly Card[] {
  return TITLES.map((title, index) => ({
    id: `c-${index + 1}`,
    title,
    column: COLUMNS[Math.floor(random() * COLUMNS.length)],
  }));
}

function nextChange(random: Random, id: number, cards: readonly Card[]): { change: Change; cards: readonly Card[] } {
  const card = cards[Math.floor(random() * cards.length)];
  const others = COLUMNS.filter((column) => column !== card.column);
  const to = others[Math.floor(random() * others.length)];
  const by = PEOPLE[Math.floor(random() * PEOPLE.length)];
  return {
    change: { id, card: card.id, to, by },
    cards: cards.map((other) => (other.id === card.id ? { ...other, column: to } : other)),
  };
}

function changesFor(random: Random, mean: number, start: readonly Card[]): readonly Timed[] {
  const out: Timed[] = [];
  let cards = start;
  let at = -Math.log(1 - random()) * mean;
  while (at < CHANGES_UNTIL_MS) {
    const next = nextChange(random, out.length + 1, cards);
    cards = next.cards;
    out.push({ at: Math.round(at), change: next.change });
    at += -Math.log(1 - random()) * mean;
  }
  return out;
}

function outagesFor(random: Random): readonly Span[] {
  return DROP_WINDOWS.map(([from, to]) => {
    const length = DROP_MIN_MS + random() * (DROP_MAX_MS - DROP_MIN_MS);
    const start = from + random() * (to - from - length);
    return { start: Math.round(start), end: Math.round(start + length) };
  });
}

export function planFor(seed: number, conditions: Conditions): Plan {
  const cards = initialCards(seeded(hashKey(seed, "cards")));
  const changes = changesFor(seeded(hashKey(seed, `changes:${conditions.rate}`)), MEAN_GAP_MS[conditions.rate], cards);
  return {
    initial: { version: 0, cards },
    changes,
    outages: conditions.network === "drops" ? outagesFor(seeded(hashKey(seed, "drops"))) : [],
    hidden: conditions.tab === "background" ? { start: HIDDEN_FROM_MS, end: HIDDEN_UNTIL_MS } : null,
  };
}

export function applyChange(cards: readonly Card[], change: Change): readonly Card[] {
  return cards.map((card) => (card.id === change.card ? { ...card, column: change.to } : card));
}
