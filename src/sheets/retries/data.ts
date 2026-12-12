export interface Method {
  name: string;
  safe: boolean;
  idempotent: boolean;
  note: string;
}

export type Tone = "ok" | "lost" | "replay" | "refuse";

export interface Message {
  from: "client" | "server";
  text: string;
  tone: Tone;
  note?: string;
}

export interface Exchange {
  title: string;
  messages: readonly Message[];
}

export const CLIENTS = 8;
export const SPAN_MS = 3200;
export const BASE_MS = 200;
export const ATTEMPTS = 4;

export const METHODS: readonly Method[] = [
  { name: "GET", safe: true, idempotent: true, note: "Retry freely." },
  { name: "HEAD", safe: true, idempotent: true, note: "Retry freely." },
  { name: "PUT", safe: false, idempotent: true, note: "The same body gives the same end state, so retry." },
  { name: "DELETE", safe: false, idempotent: true, note: "A repeat may get a 404. Treat that as success." },
  { name: "POST", safe: false, idempotent: false, note: "Only with an Idempotency-Key." },
  { name: "PATCH", safe: false, idempotent: false, note: "Only with a key, or If-Match on the version." },
];

export const RETRY_ON: readonly { what: string; how: string }[] = [
  { what: "No response at all", how: "if idempotent or keyed" },
  { what: "408, 502, 504", how: "if idempotent or keyed" },
  { what: "429, 503", how: "after Retry-After" },
  { what: "500, other 4xx", how: "never" },
];

export const EXCHANGES: readonly Exchange[] = [
  {
    title: "The response gets lost",
    messages: [
      { from: "client", text: "POST /orders  Idempotency-Key: 7f3a", tone: "ok" },
      { from: "server", text: "201 Created", tone: "lost", note: "stored under 7f3a, never arrives" },
      { from: "client", text: "POST /orders  Idempotency-Key: 7f3a", tone: "ok", note: "retry" },
      { from: "server", text: "201 Created", tone: "replay", note: "the stored response, no second order" },
    ],
  },
  {
    title: "Same key, different body",
    messages: [
      { from: "client", text: "POST /orders  Idempotency-Key: 7f3a", tone: "ok", note: "another basket" },
      { from: "server", text: "422 Unprocessable Content", tone: "refuse" },
    ],
  },
  {
    title: "Retry while the first is still running",
    messages: [
      { from: "client", text: "POST /orders  Idempotency-Key: 9c11", tone: "ok", note: "first still in progress" },
      { from: "server", text: "409 Conflict", tone: "refuse" },
    ],
  },
];

export const NOTES: readonly string[] = [
  "The client makes the key once per action, not once per attempt.",
  "The server stores the key with a hash of the body and the response, and forgets it after a day or so.",
  "Cap the attempts and the delay, and stop when the caller's signal aborts.",
];
