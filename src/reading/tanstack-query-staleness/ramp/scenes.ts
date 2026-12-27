import type { Tone } from "../../kit/source.ts";
import { at } from "../ranges.ts";
import recorded from "./recorded.json" with { type: "json" };
import type { Answer, Flag, Recording } from "./recording.ts";
import type { Span, Track } from "./track.ts";

const R: Recording = recorded;

export interface Piece extends Span {
  readonly shape: "band" | "wedge" | "tick";
  readonly tone: Tone;
  readonly due?: number;
  readonly text?: string;
  readonly refs?: readonly string[];
}

export interface StripRow {
  readonly name: string;
  readonly pieces: readonly Piece[];
}

export interface SceneLane {
  readonly title: string;
  readonly setting: string;
  readonly track: Track;
  readonly plot: number;
  readonly ageMax: number;
  readonly plain?: boolean;
  readonly limits: readonly { readonly ms: number; readonly text: string }[];
  readonly strips: readonly StripRow[];
}

export interface Word {
  readonly t: number;
  readonly text: string;
  readonly tone: Tone;
  readonly refs: readonly string[];
  readonly row?: 1;
}

export interface Scene {
  readonly id: string;
  readonly label: string;
  readonly length: number;
  readonly words: readonly Word[];
  readonly lanes: readonly SceneLane[];
}

const judged = (stale: boolean): Tone => (stale ? "accent" : "ok");
const seconds = (ms: number) => `${ms / 1000} s`;

const watchers = (track: Track, name: string, refs?: readonly string[]): StripRow => ({
  name,
  pieces: track.watching.filter((w) => w.name === name).map((w) => ({ ...w, shape: "band", tone: judged(w.stale), text: w.stale ? "stale" : "fresh", refs })),
});

const answered = (name: string, answers: readonly Answer[]): StripRow => ({
  name,
  pieces: answers.map((a) => ({ ...a, shape: "band", tone: judged(a.value), text: String(a.value), refs: at("query-is-stale-by-time", a.line) })),
});

const flagged = (name: string, flags: readonly Flag[], refs: readonly string[]): StripRow => ({
  name,
  pieces: flags.map((f) => (f.value ? { ...f, shape: "band", tone: "accent", text: "true", refs } : { ...f, shape: "band", tone: "text", text: "false" })),
});

const askedOf = ({ from, to, value }: Flag): Piece => ({
  from,
  to,
  shape: "band",
  tone: judged(value),
  text: String(value),
  refs: from >= 9_000 ? at("query-is-stale", 548) : at("query-is-stale", 544),
});

export const SCENES = {
  subtraction: {
    id: "subtraction",
    label: "Age of ['orders'] over 14 seconds. isStaleByTime(5000) returns true with no data, false until the age reaches 5 seconds, then true, and true again after an invalidation. With 'static' it returns false as soon as there is data.",
    length: 14_000,
    words: [
      { t: 0, text: "mount", tone: "blue", refs: [] },
      { t: 7_600, text: "focus", tone: "blue", refs: [] },
      { t: 11_000, text: "invalidate", tone: "accent", refs: [] },
    ],
    lanes: [
      {
        title: "['orders']",
        setting: "age of the data",
        track: R.subtraction.track,
        plot: 104,
        ageMax: 8_500,
        limits: [{ ms: 5_000, text: "staleTime 5 s" }],
        strips: [answered("isStaleByTime(5000)", R.subtraction.five), answered("isStaleByTime('static')", R.subtraction.never)],
      },
    ],
  },
  observer: {
    id: "observer",
    label: "Two observers of ['orders'] for 12 seconds. OrderList has a staleTime of 2 seconds, OrderBadge of 6, so each turns stale at its own age. query.isStale() is true while either is, and false once both have unmounted.",
    length: 12_000,
    words: [
      { t: 0, text: "both mount", tone: "blue", refs: [] },
      { t: 9_000, text: "both unmount", tone: "text", refs: [] },
    ],
    lanes: [
      {
        title: "['orders']",
        setting: "age of the data",
        track: { ...R.observer.track, limits: [{ from: 0, to: 9_000, ms: 2_000 }, { from: 0, to: 9_000, ms: 6_000 }] },
        plot: 104,
        ageMax: 11_500,
        plain: true,
        limits: [
          { ms: 2_000, text: "OrderList 2 s" },
          { ms: 6_000, text: "OrderBadge 6 s" },
        ],
        strips: [
          watchers(R.observer.track, "OrderList", at("observer-is-stale", 971)),
          watchers(R.observer.track, "OrderBadge", at("observer-is-stale", 971)),
          { name: "query.isStale()", pieces: R.observer.asked.map(askedOf) },
        ],
      },
    ],
  },
  timer: {
    id: "timer",
    label: "OrderList with a staleTime of 4 seconds. When the data lands a timer is set for 4001 milliseconds. It fires, the component renders a third time as stale, and no fetch starts.",
    length: 7_000,
    words: [],
    lanes: [
      {
        title: "['orders']",
        setting: "age of the data",
        track: R.timer.track,
        plot: 84,
        ageMax: 6_500,
        limits: [{ ms: 4_000, text: "staleTime 4 s" }],
        strips: [
          {
            name: "stale timer",
            pieces: R.timer.timers.map((t) => ({ ...t, shape: "wedge", tone: "teal", due: t.from + t.delay, text: `${t.delay} ms`, refs: at("observer-stale-timeout", 526) })),
          },
          {
            name: "OrderList renders",
            pieces: R.timer.renders.map((r, i) => ({
              from: r.t,
              to: r.t,
              shape: "tick",
              tone: judged(r.stale),
              text: r.stale ? "stale" : "fresh",
              refs: i === R.timer.renders.length - 1 ? at("observer-stale-timeout", 528) : undefined,
            })),
          },
        ],
      },
    ],
  },
  triggers: {
    id: "triggers",
    label: "OrderList with a staleTime of 4 seconds. Mounting fetches because there is no data. The first focus finds fresh data and does nothing, the second finds stale data and refetches, a third during that fetch reuses it, and coming back online refetches stale data again.",
    length: 15_000,
    words: [
      { t: 0, text: "mount", tone: "blue", refs: at("observer-on-subscribe", 117, 118) },
      { t: 2_600, text: "focus", tone: "text", refs: at("observer-should-fetch-on", 931) },
      { t: 6_400, text: "focus", tone: "blue", refs: at("query-on-focus", 590) },
      { t: 6_900, text: "focus", tone: "text", refs: at("query-on-focus", 592), row: 1 },
      { t: 9_600, text: "offline", tone: "text", refs: at("client-mount", 114) },
      { t: 12_600, text: "online", tone: "blue", refs: [...at("query-on-focus", 604), ...at("query-on-focus", 606)] },
    ],
    lanes: [
      {
        title: "['orders']",
        setting: "age of the data",
        track: R.triggers.track,
        plot: 96,
        ageMax: 7_500,
        limits: [{ ms: 4_000, text: "staleTime 4 s" }],
        strips: [watchers(R.triggers.track, "OrderList")],
      },
    ],
  },
  invalidate: {
    id: "invalidate",
    label: "invalidateQueries() with two cached queries. ['orders'] has an observer, so it is flagged and refetched at once. ['user', 7] has none, so it stays flagged until Avatar mounts four seconds later and fetches.",
    length: 11_000,
    words: [
      { t: 3_600, text: "invalidateQueries()", tone: "accent", refs: at("client-invalidate", 501) },
      { t: 7_600, text: "Avatar mounts", tone: "blue", refs: at("observer-on-subscribe", 117, 118) },
    ],
    lanes: [
      {
        title: "['orders']",
        setting: "age of the data",
        track: R.invalidate.watched,
        plot: 62,
        ageMax: 8_300,
        limits: [],
        strips: [watchers(R.invalidate.watched, "OrderList"), flagged("isInvalidated", R.invalidate.flags.watched, at("client-invalidate", 507))],
      },
      {
        title: "['user', 7]",
        setting: "age of the data",
        track: R.invalidate.unwatched,
        plot: 62,
        ageMax: 8_300,
        limits: [],
        strips: [watchers(R.invalidate.unwatched, "Avatar"), flagged("isInvalidated", R.invalidate.flags.unwatched, at("client-invalidate", 510))],
      },
    ],
  },
  gc: {
    id: "gc",
    label: "The gc timer of ['orders'] over 13 seconds. The one set after the fetch fires while OrderList is mounted and removes nothing. The next is cleared when OrderBadge mounts. The last one runs out and the query is removed. It still takes 3 seconds although OrderBadge asked for 1.",
    length: 13_000,
    words: [
      { t: 3_900, text: "fires", tone: "text", refs: at("query-optional-remove", 377), row: 1 },
      { t: 5_000, text: "unmount", tone: "violet", refs: at("query-remove-observer", 656) },
      { t: 6_600, text: "mount", tone: "text", refs: [...at("query-add-observer", 623), ...at("removable-update-gc-time", 44)], row: 1 },
      { t: 8_400, text: "unmount", tone: "violet", refs: at("query-remove-observer", 656) },
      { t: 11_400, text: "removed", tone: "error", refs: at("query-optional-remove", 378), row: 1 },
    ],
    lanes: [
      {
        title: "['orders']",
        setting: "age of the data",
        track: { ...R.gc.track, gc: [] },
        plot: 74,
        ageMax: 12_500,
        limits: [],
        strips: [
          { name: "OrderList, gcTime 3 s", pieces: watchers(R.gc.track, "OrderList").pieces },
          { name: "OrderBadge, gcTime 1 s", pieces: watchers(R.gc.track, "OrderBadge").pieces },
          {
            name: "gc timer",
            pieces: R.gc.timers.map((t) => ({ ...t, shape: "wedge", tone: "violet", due: t.from + t.delay, text: seconds(t.delay), refs: at("removable-schedule-gc", 31) })),
          },
        ],
      },
    ],
  },
} as const satisfies Record<string, Scene>;

export type SceneId = keyof typeof SCENES;

export function sceneOf(id: SceneId): Scene {
  return SCENES[id];
}

export function refsOf(scene: Scene): readonly { readonly refs: readonly string[]; readonly tone: Tone; readonly t: number }[] {
  const pieces = scene.lanes.flatMap((lane) => lane.strips.flatMap((strip) => strip.pieces.map((p) => ({ t: p.from, tone: p.tone, refs: p.refs ?? [] }))));
  return [...scene.words, ...pieces]
    .filter((x) => x.refs.length > 0)
    .map(({ t, tone, refs }) => ({ t, tone, refs }))
    .sort((a, b) => a.t - b.t);
}

export const MARKED: ReadonlyMap<string, Tone> = new Map(
  Object.values(SCENES)
    .flatMap((scene) => refsOf(scene))
    .flatMap(({ refs, tone }) => refs.map((ref) => [ref, tone] as const))
    .reverse(),
);
