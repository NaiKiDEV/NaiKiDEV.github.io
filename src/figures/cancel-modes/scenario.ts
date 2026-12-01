import { createEffects, type Effects, type Mode, type Subscription } from "./effects.ts";
import { createBrokenEffects, type Bug } from "./broken.ts";
import type { Driver, Env, Scenario, Stamped, Tape } from "../kit/tape/simulate.ts";
import type { SpanHandle } from "../kit/tape/recorder.ts";

export const FIGURE = "cancel-modes";
export const LANES = ["switch", "drop", "queue", "parallel"] as const satisfies readonly Mode[];
export const BUGS = ["unguarded", "debounce", "by-name", "parallel-default", "jam", "queue-leak"] as const satisfies readonly Bug[];
export const DEBOUNCE = 150;
export const INPUT_LANE = "input";

export type Lane = (typeof LANES)[number];

export interface Shown {
  readonly query: string;
  readonly count: number;
  readonly stale: boolean;
}

interface Payload {
  readonly query: string;
  readonly seq: number;
}

interface Events {
  search: Payload;
}

type Results = Partial<Record<Lane, Payload & { count: number }>>;

interface Trigger {
  readonly span: SpanHandle;
  readonly lane: Lane;
  wrote: boolean;
  stale: boolean;
}

const FAIL_RATE = 0.14;
const MIN_LATENCY = 240;
const LATENCY_RANGE = 1150;

export const shownKey = (lane: Lane) => `shown:${lane}`;

function resultCount(env: Env, query: string): number {
  return Math.max(1, 12 - query.length * 2) + Math.floor(env.random(`count:${query}`) * 3);
}

function fakeSearch(env: Env) {
  return async (query: string, seq: number): Promise<number> => {
    const latency = MIN_LATENCY + Math.round(env.random(`latency:${seq}:${query}`) * LATENCY_RANGE);
    await env.clock.sleep(latency);
    if (env.random(`fail:${seq}:${query}`) < FAIL_RATE) throw new Error(`search failed for "${query}"`);
    return resultCount(env, query);
  };
}

export function cancelModes(bug: Bug | null): Scenario<string> {
  return (env: Env): Driver<string> => {
    const { rec, clock } = env;
    const search = fakeSearch(env);
    const triggers = new Map<string, Trigger>();
    const lastSeq = new Map<Lane, number>();
    const latest = new Map<Lane, Trigger>();
    let seq = 0;

    const keyOf = (lane: Lane, id: number) => `${lane}:${id}`;

    const store = (patch: Results) => {
      for (const lane of LANES) {
        const result = patch[lane];
        if (!result) continue;
        const stale = result.seq < (lastSeq.get(lane) ?? 0);
        lastSeq.set(lane, Math.max(result.seq, lastSeq.get(lane) ?? 0));
        const trigger = triggers.get(keyOf(lane, result.seq));
        if (trigger) {
          trigger.wrote = true;
          trigger.stale = stale;
        }
        rec.set(shownKey(lane), { query: result.query, count: result.count, stale } satisfies Shown);
      }
    };

    const config = { write: store, clock, onError: () => {} };
    const effects: Effects<Events, Results> = bug
      ? createBrokenEffects<Events, Results>(bug, config)
      : createEffects<Events, Results>(config);

    const subscriptions = new Map<Lane, Subscription>();
    for (const lane of LANES) {
      const options = lane === "switch" ? { debounce: DEBOUNCE } : { mode: lane, debounce: DEBOUNCE };
      const subscription = effects.on(
        "search",
        async ({ query, seq: id }, { signal, write }) => {
          const trigger = triggers.get(keyOf(lane, id));
          trigger?.span.begin();
          if (signal.aborted) trigger?.span.cut();
          signal.addEventListener("abort", () => trigger?.span.cut(), { once: true });
          try {
            const count = await search(query, id);
            write({ [lane]: { query, seq: id, count } });
          } catch (error) {
            trigger?.span.end(signal.aborted ? "aborted" : "failed");
            throw error;
          }
          if (!trigger) return;
          const outcome = trigger.wrote ? (trigger.stale ? "stale" : "ok") : "aborted";
          trigger.span.end(outcome);
        },
        options,
      );
      subscriptions.set(lane, subscription);
    }

    const clear = (id: number) => {
      for (const lane of LANES) {
        subscriptions.get(lane)?.cancel();
        for (const trigger of triggers.values()) {
          if (trigger.lane === lane && trigger.span.read().end === null) trigger.span.cut();
        }
        lastSeq.set(lane, id);
        rec.set(shownKey(lane), null);
      }
    };

    const waitsInQueue = (lane: Lane) => lane === "queue" && bug !== "by-name";

    const settle = (trigger: Trigger) => {
      const span = trigger.span.read();
      if (span.start !== null || span.end !== null || waitsInQueue(trigger.lane)) return;
      if (span.cut !== null) trigger.span.end("aborted", span.cut);
      else trigger.span.end("dropped");
    };

    const type = (query: string, id: number) => {
      const created: Trigger[] = [];
      for (const lane of LANES) {
        const previous = latest.get(lane)?.span.read();
        if (previous && previous.start === null && previous.end === null && clock.now() < previous.at + DEBOUNCE) {
          latest.get(lane)?.span.end("dropped");
        }
        const trigger: Trigger = { span: rec.span(lane, query), lane, wrote: false, stale: false };
        triggers.set(keyOf(lane, id), trigger);
        latest.set(lane, trigger);
        created.push(trigger);
      }
      effects.emit("search", { query, seq: id });
      clock.setTimeout(() => created.forEach(settle), DEBOUNCE);
    };

    return {
      input(query) {
        seq += 1;
        rec.mark(INPUT_LANE, query, query === "" ? "clear" : "type");
        if (query === "") clear(seq);
        else type(query, seq);
      },
      finish() {
        for (const trigger of triggers.values()) {
          const span = trigger.span.read();
          if (span.start === null && span.end === null && span.cut !== null) trigger.span.end("aborted", span.cut);
        }
      },
    };
  };
}

export const SEED = 596;

const SCRIPT: readonly [number, string][] = [
  [200, "s"],
  [520, "se"],
  [600, "sea"],
  [980, "sear"],
  [1380, "searc"],
  [1700, "search"],
  [2050, "search "],
  [2120, ""],
  [3000, "a"],
  [3320, "ab"],
  [3640, "abo"],
  [3720, "abor"],
  [4150, "abort"],
];

export const SCRIPTED: Tape<string> = {
  seed: SEED,
  inputs: SCRIPT.map(([at, value]): Stamped<string> => ({ at, value })),
};
