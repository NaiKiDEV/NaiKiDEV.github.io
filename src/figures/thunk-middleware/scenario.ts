import type { SpanHandle } from "../kit/tape/recorder.ts";
import type { Driver, Env, Scenario, Stamped, Tape } from "../kit/tape/simulate.ts";
import { fakeApi } from "./api.ts";
import type { Request } from "./async-thunk.ts";
import { setup, type Bug } from "./broken.ts";
import { initialState, type State } from "./catalog.ts";
import type { Middleware } from "./middleware.ts";
import type { Product, ProductApi } from "./products.ts";
import { createThunkStore } from "./thunk.ts";

export const FIGURE = "thunk-requests";
export const INPUT_LANE = "input";
export const CALLERS = ["list", "header"] as const;
export const TIMEOUT = 2000;
export const STATE_KEY = "state";

export type Caller = (typeof CALLERS)[number];
export type Tone = "plain" | "muted" | "error";

export interface Readout {
  readonly status: State["products"]["status"];
  readonly waiting: string;
  readonly items: string;
  readonly itemsTone: Tone;
  readonly error: string;
}

export interface Seen {
  readonly long: string;
  readonly short: string;
  readonly tone: Tone;
}

interface Track {
  readonly span: SpanHandle;
  readonly requestId: string;
  apiDone: boolean;
  outcome: "ok" | "stale" | "dropped" | "aborted" | "failed" | null;
  cut: boolean;
}

export const seenKey = (caller: Caller) => `seen:${caller}`;

const shortId = (id: string | null) => (id ? id.slice(0, 6) : "none");

function readout(state: State): Readout {
  const { status, items, error, requestId, category } = state.products;
  const shown = items[0]?.category ?? null;
  const stale = shown !== null && status === "succeeded" && shown !== state.filter.category;
  return {
    status,
    waiting: requestId ? `${shortId(requestId)} ${category ?? ""}`.trim() : "none",
    items: shown === null ? "none" : `${items.length} ${shown}`,
    itemsTone: stale ? "error" : status === "loading" ? "muted" : "plain",
    error: error ? [error.name, error.code].filter(Boolean).join(" ") : "none",
  };
}

function isRequest(value: Promise<unknown>): value is Request<"products/load", string, Product[]> {
  return "unwrap" in value;
}

function timeoutReason(): DOMException {
  return new DOMException("signal timed out", "TimeoutError");
}

export function requests(bug: Bug | null): Scenario<string> {
  return (env: Env): Driver<string> => {
    const { rec, clock } = env;
    const { load, reducer } = setup(bug);
    const tracks = new Map<string, Track>();
    let caller: Caller = "list";
    let opened: Track | null = null;
    let calls = 0;

    const finishIfDone = (track: Track) => {
      if (track.apiDone && track.outcome !== null) track.span.end(track.outcome);
    };

    const inner = fakeApi((ms) => clock.sleep(ms));
    const api: ProductApi = {
      async products(name, signal) {
        const track = opened;
        opened = null;
        if (track && signal) {
          if (signal.aborted) {
            track.cut = true;
            track.span.cut();
          }
          signal.addEventListener(
            "abort",
            () => {
              track.cut = true;
              track.span.cut();
            },
            { once: true },
          );
        }
        try {
          return await inner.products(name, signal);
        } finally {
          if (track) {
            track.apiDone = true;
            finishIfDone(track);
          }
        }
      },
    };

    const probe: Middleware<State> = ({ getState }) => (next) => (value) => {
      const action = value as { type?: string; meta?: { requestId?: string; arg?: string; aborted?: boolean } };
      const id = action.meta?.requestId;
      if (!id || typeof action.type !== "string") return next(value);
      if (action.type.endsWith("/pending")) {
        const track: Track = {
          span: rec.span(caller, action.meta?.arg ?? "", { running: true }),
          requestId: id,
          apiDone: false,
          outcome: null,
          cut: false,
        };
        tracks.set(id, track);
        opened = track;
        return next(value);
      }
      const track = tracks.get(id);
      const before = getState();
      const result = next(value);
      const after = getState();
      if (!track) return result;
      const applied = after.products !== before.products;
      if (action.type.endsWith("/rejected")) {
        track.outcome = action.meta?.aborted ? "aborted" : "failed";
        if (action.meta?.aborted) track.span.tag("race");
        else track.span.tag("failed");
      } else if (!applied) {
        track.outcome = "dropped";
        track.span.tag("guard");
      } else {
        const shown = after.products.items[0]?.category;
        track.outcome = track.cut || shown !== after.filter.category ? "stale" : "ok";
        if (track.cut) track.span.tag("race");
        else if (track.outcome === "stale") track.span.tag("guard");
      }
      finishIfDone(track);
      return result;
    };

    const store = createThunkStore(reducer, initialState, { api }, probe);
    rec.set(STATE_KEY, readout(store.getState()));
    store.subscribe(() => rec.set(STATE_KEY, readout(store.getState())));

    const outcomeOf = (id: string | null) => (id ? (tracks.get(id)?.outcome ?? null) : null);

    const listen = (category: string) => {
      const controller = new AbortController();
      const timer = clock.setTimeout(() => controller.abort(timeoutReason()), TIMEOUT);
      caller = "list";
      const count = tracks.size;
      const started = store.dispatch(load(category, controller.signal));
      const own = tracks.size > count ? ([...tracks.keys()].at(-1) ?? null) : null;
      calls += 1;
      const call = calls;
      rec.set(seenKey("list"), { long: "waiting", short: "waiting", tone: "muted" } satisfies Seen);
      const see = (seen: Seen) => {
        clock.clearTimeout(timer);
        if (call === calls) rec.set(seenKey("list"), seen);
      };
      if (isRequest(started)) {
        started.unwrap().then(
          (items) => see({ long: `unwrap returned ${items.length} products`, short: "returned", tone: "plain" }),
          (error: { name?: string }) => {
            const name = error.name ?? "Error";
            see({ long: `unwrap threw ${name}`, short: "threw", tone: name === "ConditionError" ? "muted" : "plain" });
          },
        );
      } else {
        started.then(() => {
          const outcome = outcomeOf(own);
          const failed = outcome === "failed" || outcome === "aborted";
          see({ long: "await returned", short: "returned", tone: failed ? "error" : "plain" });
        });
      }
    };

    const header = (category: string) => {
      caller = "header";
      const count = tracks.size;
      void store.dispatch(load(category));
      if (tracks.size === count) rec.mark("header", "skipped", "skip");
      caller = "list";
    };

    return {
      input(category) {
        rec.mark(INPUT_LANE, category, "type");
        store.dispatch({ type: "filter/set", category });
        listen(category);
        header(category);
      },
    };
  };
}

const SCRIPT: readonly [number, string][] = [
  [200, "shoes"],
  [1300, "bags"],
  [1700, "hats"],
  [3300, "boots"],
  [6300, "belts"],
];

export const SCRIPTED: Tape<string> = {
  seed: 1,
  inputs: SCRIPT.map(([at, value]): Stamped<string> => ({ at, value })),
};
