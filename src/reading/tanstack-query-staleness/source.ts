import type { Excerpt, Source } from "../kit/source";
import { RANGES, type ExcerptId } from "./ranges";
import utilsTimeUntilStale from "./excerpts/utils-time-until-stale.txt?raw";
import queryIsStaleByTime from "./excerpts/query-is-stale-by-time.txt?raw";
import observerIsStale from "./excerpts/observer-is-stale.txt?raw";
import queryIsStale from "./excerpts/query-is-stale.txt?raw";
import observerStaleTimeout from "./excerpts/observer-stale-timeout.txt?raw";
import observerOnSubscribe from "./excerpts/observer-on-subscribe.txt?raw";
import observerShouldFetchOn from "./excerpts/observer-should-fetch-on.txt?raw";
import clientMount from "./excerpts/client-mount.txt?raw";
import queryOnFocus from "./excerpts/query-on-focus.txt?raw";
import clientInvalidate from "./excerpts/client-invalidate.txt?raw";
import queryRemoveObserver from "./excerpts/query-remove-observer.txt?raw";
import queryAddObserver from "./excerpts/query-add-observer.txt?raw";
import removableScheduleGc from "./excerpts/removable-schedule-gc.txt?raw";
import queryOptionalRemove from "./excerpts/query-optional-remove.txt?raw";
import removableUpdateGcTime from "./excerpts/removable-update-gc-time.txt?raw";

export const SOURCE: Source = {
  name: "TanStack Query",
  repo: "TanStack/query",
  packageName: "@tanstack/query-core",
  version: "5.108.4",
  tag: "@tanstack/query-core@5.108.4",
  sha: "b76051ab6375cda69c97be5651f04d88c93145ee",
  root: "packages/query-core/src",
  license: "MIT",
  copyright: "Copyright (c) 2021-present Tanner Linsley",
};

const CODE: Readonly<Record<ExcerptId, string>> = {
  "utils-time-until-stale": utilsTimeUntilStale,
  "query-is-stale-by-time": queryIsStaleByTime,
  "observer-is-stale": observerIsStale,
  "query-is-stale": queryIsStale,
  "observer-stale-timeout": observerStaleTimeout,
  "observer-on-subscribe": observerOnSubscribe,
  "observer-should-fetch-on": observerShouldFetchOn,
  "client-mount": clientMount,
  "query-on-focus": queryOnFocus,
  "client-invalidate": clientInvalidate,
  "query-remove-observer": queryRemoveObserver,
  "query-add-observer": queryAddObserver,
  "removable-schedule-gc": removableScheduleGc,
  "query-optional-remove": queryOptionalRemove,
  "removable-update-gc-time": removableUpdateGcTime,
};

export function excerpt(id: ExcerptId): Excerpt {
  const range = RANGES.find((r) => r.id === id);
  if (!range) throw new Error(`Unknown excerpt ${id}`);
  return { ...range, code: CODE[id] };
}
