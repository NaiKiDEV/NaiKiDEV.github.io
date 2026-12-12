export type ModeId = "switch" | "drop" | "queue" | "parallel";

export interface Run {
  trigger: number;
  start: number;
  end: number;
  outcome: "done" | "aborted";
}

export interface Mode {
  id: ModeId;
  rule: string;
  for: string;
  runs: readonly Run[];
  ignored: readonly number[];
}

export interface Api {
  call: string;
  note: string;
}

export const SPAN = 5;
export const TRIGGERS: readonly number[] = [0, 1, 2];
export const RUN_LENGTH = 1.6;

export const MODES: readonly Mode[] = [
  {
    id: "switch",
    rule: "Abort the running one, start the new one.",
    for: "Search, filters, the page someone just clicked. I use it by default.",
    runs: [
      { trigger: 1, start: 0, end: 1, outcome: "aborted" },
      { trigger: 2, start: 1, end: 2, outcome: "aborted" },
      { trigger: 3, start: 2, end: 3.6, outcome: "done" },
    ],
    ignored: [],
  },
  {
    id: "drop",
    rule: "Ignore new triggers while one is running.",
    for: "Submit buttons, a manual refresh, payments.",
    runs: [
      { trigger: 1, start: 0, end: 1.6, outcome: "done" },
      { trigger: 3, start: 2, end: 3.6, outcome: "done" },
    ],
    ignored: [1],
  },
  {
    id: "queue",
    rule: "Run them one after another, in order.",
    for: "Saving edits in order, sending chat messages.",
    runs: [
      { trigger: 1, start: 0, end: 1.6, outcome: "done" },
      { trigger: 2, start: 1.6, end: 3.2, outcome: "done" },
      { trigger: 3, start: 3.2, end: 4.8, outcome: "done" },
    ],
    ignored: [],
  },
  {
    id: "parallel",
    rule: "Start each one and let them all finish.",
    for: "Runs that don't touch each other, like several uploads.",
    runs: [
      { trigger: 1, start: 0, end: 1.6, outcome: "done" },
      { trigger: 2, start: 1, end: 2.6, outcome: "done" },
      { trigger: 3, start: 2, end: 3.6, outcome: "done" },
    ],
    ignored: [],
  },
];

export const API: readonly Api[] = [
  { call: "new AbortController()", note: "One per run. Hand its signal to everything the run starts." },
  { call: "controller.abort(reason?)", note: "Only the first call counts. Without a reason, the reason is an AbortError." },
  { call: "signal.aborted", note: "Check it after every await, before writing anything." },
  { call: "signal.reason", note: "The value passed to abort. fetch rejects with this exact value." },
  { call: "signal.throwIfAborted()", note: "Throws the reason if aborted. Call it at the top of each step." },
  { call: 'signal.addEventListener("abort", fn, { once: true })', note: "Remove it when the run ends, or it lives as long as the signal." },
  { call: "AbortSignal.timeout(ms)", note: "Aborts with a TimeoutError after ms of active time." },
  { call: "AbortSignal.any([a, b])", note: "Aborts with the reason of whichever input aborts first." },
  { call: "AbortSignal.abort(reason?)", note: "A signal that is already aborted." },
];

export const NOTES: readonly string[] = [
  "Check signal.aborted instead of the error's name, because a custom reason isn't a DOMException.",
  "Chain the next queued run on both outcomes, so a rejected run doesn't block the queue.",
  "Cancelling a queue has to abort the runs still waiting, not only the current one.",
];
