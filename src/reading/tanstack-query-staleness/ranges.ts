import { refPicker } from "../kit/source.ts";

export const RANGES = [
  { id: "utils-time-until-stale", file: "utils.ts", start: 157, end: 159 },
  { id: "query-is-stale-by-time", file: "query.ts", start: 567, end: 582 },
  { id: "observer-is-stale", file: "queryObserver.ts", start: 965, end: 973 },
  { id: "query-is-stale", file: "query.ts", start: 539, end: 549 },
  { id: "observer-stale-timeout", file: "queryObserver.ts", start: 509, end: 531 },
  { id: "observer-on-subscribe", file: "queryObserver.ts", start: 113, end: 125 },
  { id: "observer-should-fetch-on", file: "queryObserver.ts", start: 918, end: 934 },
  { id: "client-mount", file: "queryClient.ts", start: 107, end: 118 },
  { id: "query-on-focus", file: "query.ts", start: 589, end: 610 },
  { id: "client-invalidate", file: "queryClient.ts", start: 495, end: 515 },
  { id: "query-remove-observer", file: "query.ts", start: 636, end: 661 },
  { id: "query-add-observer", file: "query.ts", start: 618, end: 627 },
  { id: "removable-schedule-gc", file: "removable.ts", start: 27, end: 35 },
  { id: "query-optional-remove", file: "query.ts", start: 376, end: 380 },
  { id: "removable-update-gc-time", file: "removable.ts", start: 42, end: 48 },
] as const;

export type ExcerptId = (typeof RANGES)[number]["id"];

export const at = refPicker<ExcerptId>(RANGES.map((r) => ({ ...r, code: "" })));
