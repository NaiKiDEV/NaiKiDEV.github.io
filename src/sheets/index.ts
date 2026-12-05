import type { TopicId } from "../data/topics";

export interface SheetEntry {
  id: string;
  title: string;
  summary: string;
  lede: string;
  topics: readonly TopicId[];
}

export const SHEETS: readonly SheetEntry[] = [
  {
    id: "http-status",
    title: "Status codes for JSON APIs",
    summary: "The status codes I use, what to send with each, and the problem details body for the bad ones.",
    lede: "The ones I actually use, what I send with them, and the error body that goes with the bad ones.",
    topics: ["http", "errors"],
  },
  {
    id: "cache-control",
    title: "Cache-Control",
    summary: "What a response does over its life under one header, the directives that shape it, and the headers I send for common cases.",
    lede: "How long a response stays usable, who may keep it, and the headers I send for the usual cases.",
    topics: ["caching", "http"],
  },
  {
    id: "cancellation",
    title: "Cancelling async work",
    summary: "Switch, drop, queue and parallel on the same three clicks, the AbortSignal API, and a load function that takes a signal and a timeout.",
    lede: "What happens to a run when the next trigger arrives early, and the AbortSignal calls I reach for to make it happen.",
    topics: ["async"],
  },
  {
    id: "state-homes",
    title: "Where state lives",
    summary: "Every place a frontend can keep state, laid out by how long it lives and who owns it, with a short way to pick one.",
    lede: "Every place a frontend can keep state, by how long it lives and who owns it.",
    topics: ["state"],
  },
  {
    id: "retries",
    title: "Retries and idempotency",
    summary: "Why retries need jitter, which requests are safe to send twice, and how an Idempotency-Key makes a lost response harmless.",
    lede: "When I retry a request, how I space the attempts, and what makes sending one twice harmless.",
    topics: ["http", "errors"],
  },
];
