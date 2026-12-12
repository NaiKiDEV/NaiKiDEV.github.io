import type { Tone } from "../../kit/source";
import { at } from "../ranges";
import type { Snap } from "./queries";

export interface Decision {
  readonly text: string;
  readonly tone: Tone;
  readonly refs: readonly string[];
  readonly fetched?: boolean;
}

export const TONE = {
  fresh: "ok",
  stale: "accent",
  fetching: "blue",
  inactive: "violet",
  removed: "error",
  plain: "text",
} as const satisfies Record<string, Tone>;

export function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

export function duration(ms: number): string {
  return ms === Infinity ? "Infinity" : `${ms / 1000} s`;
}

function fetching(post: Snap, active: string, paused: string): string {
  return post.fetch === "paused" ? paused : active;
}

export function onMount(pre: Snap, post: Snap, fetched: boolean, staleTime: number, now: number): Decision {
  const revived = pre.exists && pre.observers === 0 ? at("query-add-observer", 622, 623) : [];
  const decide = at("observer-on-subscribe", 117);
  if (fetched && !pre.hasData) {
    return {
      text: fetching(post, "no data yet, fetching", "no data yet, paused offline"),
      tone: TONE.fetching,
      refs: [...revived, ...decide, ...at("observer-on-subscribe", 118)],
      fetched,
    };
  }
  if (fetched) {
    return {
      text: fetching(post, "stale on mount, refetching", "stale on mount, paused offline"),
      tone: TONE.fetching,
      refs: [...revived, ...decide, ...at("observer-on-subscribe", 118), ...at("observer-should-fetch-on", 931)],
      fetched,
    };
  }
  if (pre.fetch !== "idle") {
    return {
      text: pre.fetch === "paused" ? "joins the paused fetch" : "joins the fetch in flight",
      tone: TONE.fetching,
      refs: [...revived, ...decide, ...at("observer-on-subscribe", 118)],
    };
  }
  const left = staleTime === Infinity ? Infinity : pre.updatedAt + staleTime - now;
  return {
    text: left === Infinity ? "fresh forever, no fetch" : `fresh for ${seconds(Math.max(left, 0))} more, no fetch`,
    tone: TONE.fresh,
    refs: [...revived, ...decide, ...at("observer-on-subscribe", 120), ...at("observer-should-fetch-on", 931)],
  };
}

export function onUnmount(post: Snap): Decision {
  if (post.exists && post.observers === 0) {
    return {
      text: `no observers left, gc in ${duration(post.gcTime)}`,
      tone: TONE.inactive,
      refs: [...at("query-remove-observer", 641), ...at("query-remove-observer", 656), ...at("removable-schedule-gc", 30, 33)],
    };
  }
  return {
    text: post.observers === 1 ? "one observer still mounted" : `${post.observers} observers still mounted`,
    tone: TONE.plain,
    refs: at("query-remove-observer", 641),
  };
}

export type Trigger = "focus" | "online";

const TRIGGER = {
  focus: { client: [108, 110], query: [590, 592], word: "focus" },
  online: { client: [114, 116], query: [604, 606], word: "reconnect" },
} as const;

export function onTrigger(trigger: Trigger, pre: Snap, post: Snap, fetched: boolean): Decision {
  const lines = TRIGGER[trigger];
  const client = at("client-mount", lines.client[0], lines.client[1]);
  const ask = at("query-on-focus", lines.query[0]);
  if (pre.observers === 0) {
    return { text: "no observers, nobody to ask", tone: TONE.inactive, refs: [...client, ...ask] };
  }
  if (fetched) {
    return {
      text: fetching(post, `stale on ${lines.word}, refetching`, `stale on ${lines.word}, paused offline`),
      tone: TONE.fetching,
      refs: [...client, ...at("query-on-focus", lines.query[0], lines.query[1]), ...at("observer-should-fetch-on", 931)],
      fetched,
    };
  }
  if (pre.fetch !== "idle") {
    return { text: "already fetching, kept", tone: TONE.fetching, refs: [...ask, ...at("query-on-focus", lines.query[1])] };
  }
  return {
    text: `fresh, ${lines.word} changes nothing`,
    tone: TONE.fresh,
    refs: [...client, ...ask, ...at("observer-should-fetch-on", 931)],
  };
}

export function onTriggerEmpty(trigger: Trigger): Decision {
  const lines = TRIGGER[trigger];
  return { text: `${lines.word}, nothing cached`, tone: TONE.plain, refs: at("client-mount", lines.client[0], lines.client[1]) };
}

export function onLeave(trigger: Trigger): Decision {
  return trigger === "focus"
    ? { text: "window blurred, nothing runs", tone: TONE.plain, refs: at("client-mount", 108) }
    : { text: "offline, nothing runs", tone: TONE.plain, refs: at("client-mount", 114) };
}

export function onInvalidate(pre: Snap, post: Snap, fetched: boolean): Decision {
  if (!pre.exists) {
    return { text: "nothing cached to invalidate", tone: TONE.plain, refs: at("client-invalidate", 500) };
  }
  if (fetched) {
    return {
      text: fetching(post, "invalidated, refetching", "invalidated, paused offline"),
      tone: TONE.fetching,
      refs: [...at("client-invalidate", 500, 501), ...at("client-invalidate", 507, 511)],
      fetched,
    };
  }
  return {
    text: "invalidated, inactive so not refetched",
    tone: TONE.stale,
    refs: [...at("client-invalidate", 501), ...at("client-invalidate", 510), ...at("query-is-stale-by-time", 577, 579)],
  };
}

export function onWentStale(): Decision {
  return {
    text: "went stale, nothing fetched",
    tone: TONE.stale,
    refs: [...at("observer-stale-timeout", 526, 529), ...at("query-is-stale-by-time", 581), ...at("utils-time-until-stale", 158)],
  };
}

export function onRemoved(): Decision {
  return {
    text: "removed from the cache",
    tone: TONE.removed,
    refs: [...at("removable-schedule-gc", 31, 33), ...at("query-optional-remove", 377, 378)],
  };
}

export function onStaleTime(staleTime: number, anyFetched: boolean): Decision {
  return {
    text: anyFetched ? `staleTime ${duration(staleTime)}` : `staleTime ${duration(staleTime)}, nothing refetched`,
    tone: TONE.plain,
    refs: [...at("observer-stale-timeout", 511, 520), ...at("utils-time-until-stale", 158)],
  };
}

export function onGcTime(chosen: number, kept: number): Decision {
  if (kept > chosen) {
    return { text: `gcTime stays ${duration(kept)}`, tone: TONE.inactive, refs: at("removable-update-gc-time", 44, 47) };
  }
  if (kept < chosen) {
    return { text: `gcTime still ${duration(kept)}, no observer passed it on`, tone: TONE.inactive, refs: at("removable-update-gc-time", 44, 47) };
  }
  return { text: `gcTime ${duration(chosen)}`, tone: TONE.plain, refs: at("removable-update-gc-time", 44, 47) };
}
