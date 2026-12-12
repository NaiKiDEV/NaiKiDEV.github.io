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
    summary: "The status codes I use in JSON APIs, the header that goes with each, and the problem details body for 4xx and 5xx responses.",
    lede: "The status codes I use, the headers sent with them, and the error body for 4xx and 5xx responses.",
    topics: ["http", "errors"],
  },
  {
    id: "cache-control",
    title: "Cache-Control",
    summary: "How one Cache-Control header plays out over a response's life, what each directive does, and the headers I send for common cases.",
    lede: "How long a response stays usable, who may keep it, and the headers I send for the usual cases.",
    topics: ["caching", "http"],
  },
  {
    id: "cancellation",
    title: "Cancelling async work",
    summary: "Four ways to handle overlapping runs (switch, drop, queue and parallel), the AbortSignal API, and a load function that takes a signal and a timeout.",
    lede: "What happens to a running task when the next trigger arrives before it finishes, and the AbortSignal calls that implement each choice.",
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
    lede: "Which failed requests I retry, how the attempts are spaced, and what makes sending a request twice harmless.",
    topics: ["http", "errors"],
  },
  {
    id: "ddd-building-blocks",
    title: "DDD building blocks",
    summary: "The tactical building blocks of domain-driven design, from entity and value object to application service: what each is, how to recognise it, the rules it follows, the usual mistake and how to tell similar ones apart.",
    lede: "The building blocks Eric Evans defined for modelling business logic in code: what each is, how to recognise it, the rules it follows and the mistake people make with it.",
    topics: ["domain", "structure"],
  },
  {
    id: "delivery-guarantees",
    title: "Message delivery guarantees",
    summary: "At-most-once, at-least-once and effectively-once delivery, where lost and repeated messages come from, the techniques that make processing happen once, and how ordering holds per key.",
    lede: "What each delivery guarantee promises, where lost and repeated messages come from, and what makes processing happen once.",
    topics: ["async", "domain"],
  },
  {
    id: "isolation-levels",
    title: "Transaction isolation levels",
    summary: "The isolation levels against the anomalies each allows, how PostgreSQL, MySQL, SQL Server and Oracle implement them, and what to use when a level is not enough.",
    lede: "The anomalies each isolation level allows, what each level does in PostgreSQL, MySQL, SQL Server and Oracle, and what to use when a level is not enough.",
    topics: ["state", "domain"],
  },
  {
    id: "design-system-checklist",
    title: "Design system checklist",
    summary: "The parts of a design system, its component library and its design kit, and where practice varies between systems.",
    lede: "The parts of a design system and its two implementations. The list is the same at any scale; scale changes how much process each part needs.",
    topics: ["design-systems", "structure"],
  },
];
