import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { QueryClient, QueryClientProvider, focusManager, onlineManager } from "@tanstack/react-query";
import { Choices, type Choice } from "../../kit/Choices";
import { Axis } from "./Axis";
import { Lane } from "./Lane";
import { Log } from "./Log";
import { Part } from "./Part";
import { createFetchers, QUERIES, type QueryDef } from "./queries";
import { Recorder, WINDOW_MS } from "./recorder";
import { gridTimes } from "./timeline";
import {
  onGcTime,
  onInvalidate,
  onLeave,
  onMount,
  onStaleTime,
  onTrigger,
  onTriggerEmpty,
  onUnmount,
  type Trigger,
} from "./decide";
import "../ramp/ramp.css";
import "./bench.css";

const EVAL_MS = 80;
const GRID_MS = 5_000;
const LOG_ROWS = 4;
const AHEAD_MS = 6_000;

type StaleKey = "0" | "2" | "5" | "15" | "inf";
type GcKey = "3" | "8" | "20";

const STALE: Readonly<Record<StaleKey, number>> = { "0": 0, "2": 2_000, "5": 5_000, "15": 15_000, inf: Infinity };
const GC: Readonly<Record<GcKey, number>> = { "3": 3_000, "8": 8_000, "20": 20_000 };

const STALE_CHOICES: readonly Choice<StaleKey>[] = [
  { id: "0", label: "0" },
  { id: "2", label: "2 s" },
  { id: "5", label: "5 s" },
  { id: "15", label: "15 s" },
  { id: "inf", label: "Infinity" },
];
const GC_CHOICES: readonly Choice<GcKey>[] = [
  { id: "3", label: "3 s" },
  { id: "8", label: "8 s" },
  { id: "20", label: "20 s" },
];
const WINDOW_CHOICES: readonly Choice<"focused" | "blurred">[] = [
  { id: "focused", label: "focused" },
  { id: "blurred", label: "blurred" },
];
const NETWORK_CHOICES: readonly Choice<"online" | "offline">[] = [
  { id: "online", label: "online" },
  { id: "offline", label: "offline" },
];

type PartKey = `${QueryDef["id"]}:${0 | 1}`;

export default function Bench() {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: false } } }));
  return (
    <QueryClientProvider client={client}>
      <Desk client={client} />
    </QueryClientProvider>
  );
}

function Desk({ client }: { readonly client: QueryClient }) {
  const [fetchers] = useState(createFetchers);
  const [staleKey, setStaleKey] = useState<StaleKey>("5");
  const [gcKey, setGcKey] = useState<GcKey>("8");
  const staleRef = useRef(STALE["5"]);
  const [recorder] = useState(() => new Recorder(client, () => staleRef.current));
  useSyncExternalStore(recorder.subscribe, recorder.getVersion, recorder.getVersion);
  const [mounted, setMounted] = useState<Readonly<Partial<Record<PartKey, boolean>>>>({});
  const [focused, setFocused] = useState(true);
  const [online, setOnline] = useState(true);
  const timers = useRef(new Set<number>());
  const root = useRef<HTMLDivElement>(null);

  const later = useCallback((fn: () => void) => {
    const id = window.setTimeout(() => {
      timers.current.delete(id);
      fn();
    }, EVAL_MS);
    timers.current.add(id);
  }, []);

  const toggle = useCallback(
    (def: QueryDef, index: 0 | 1, was: boolean) => {
      const t = Date.now();
      const pre = recorder.snap(def.id);
      setMounted((m) => ({ ...m, [`${def.id}:${index}`]: !was }));
      later(() => {
        const post = recorder.snap(def.id);
        recorder.log(def.id, was ? onUnmount(post) : onMount(pre, post, recorder.fetchedSince(def.id, t), staleRef.current, t));
      });
    },
    [recorder, later],
  );

  const trigger = useCallback(
    (kind: Trigger, on: boolean) => {
      if (!on) {
        recorder.mark(kind === "focus" ? "blur" : "offline", null);
        recorder.log(null, onLeave(kind));
        return;
      }
      const t = Date.now();
      recorder.mark(kind, null);
      const pre = recorder.snaps();
      later(() => {
        const decided = QUERIES.filter((def) => pre[def.id].exists).map((def) => ({
          id: def.id,
          decision: onTrigger(kind, pre[def.id], recorder.snap(def.id), recorder.fetchedSince(def.id, t)),
        }));
        if (decided.length === 0) recorder.log(null, onTriggerEmpty(kind));
        const ordered = [...decided.filter((d) => !d.decision.fetched), ...decided.filter((d) => d.decision.fetched)];
        for (const d of ordered) recorder.log(d.id, d.decision);
      });
    },
    [recorder, later],
  );

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const stop = recorder.start(reduced ? 1_000 : 100);
    const first = QUERIES[0];
    if (first) toggle(first, 0, false);
    const pending = timers.current;
    return () => {
      stop();
      for (const id of pending) window.clearTimeout(id);
    };
  }, [recorder, toggle]);

  useEffect(() => {
    if (!root.current) return;
    let inView = true;
    const update = () => recorder.show(inView && !document.hidden);
    const observer = new IntersectionObserver((entries) => {
      inView = entries.some((entry) => entry.isIntersecting);
      update();
    });
    observer.observe(root.current);
    document.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, [recorder]);

  useEffect(() => {
    let wasFocused = focusManager.isFocused();
    let wasOnline = onlineManager.isOnline();
    setFocused(wasFocused);
    setOnline(wasOnline);
    const offFocus = focusManager.subscribe((isFocused) => {
      setFocused(isFocused);
      if (isFocused || wasFocused) trigger("focus", isFocused);
      wasFocused = isFocused;
    });
    const offOnline = onlineManager.subscribe((isOnline) => {
      setOnline(isOnline);
      if (isOnline !== wasOnline) trigger("online", isOnline);
      wasOnline = isOnline;
    });
    return () => {
      offFocus();
      offOnline();
      focusManager.setFocused(undefined);
      onlineManager.setOnline(navigator.onLine);
    };
  }, [trigger]);

  const changeStale = (key: StaleKey) => {
    if (key === staleKey) return;
    const t = Date.now();
    staleRef.current = STALE[key];
    setStaleKey(key);
    later(() => recorder.log(null, onStaleTime(STALE[key], QUERIES.some((def) => recorder.fetchedSince(def.id, t)))));
  };

  const changeGc = (key: GcKey) => {
    if (key === gcKey) return;
    setGcKey(key);
    later(() => {
      const cached = QUERIES.map((def) => ({ def, snap: recorder.snap(def.id) })).filter((c) => c.snap.exists);
      if (cached.length === 0) recorder.log(null, onGcTime(GC[key], GC[key]));
      for (const c of cached) recorder.log(c.def.id, onGcTime(GC[key], c.snap.gcTime));
    });
  };

  const invalidate = (def: QueryDef) => {
    const t = Date.now();
    const pre = recorder.snap(def.id);
    void client.invalidateQueries({ queryKey: def.key, exact: true });
    later(() => recorder.log(def.id, onInvalidate(pre, recorder.snap(def.id), recorder.fetchedSince(def.id, t))));
  };

  const samples = recorder.samples;
  const now = samples[samples.length - 1]?.t ?? recorder.t0;
  const start = Math.max(recorder.t0, now - WINDOW_MS + AHEAD_MS);
  const grid = gridTimes(recorder.t0, start, WINDOW_MS, GRID_MS);
  const staleTime = STALE[staleKey];
  const gcTime = GC[gcKey];

  return (
    <div className="tq" ref={root}>
      <div className="tq-controls">
        <Choices name="staleTime" choices={STALE_CHOICES} value={staleKey} onChange={changeStale} />
        <Choices name="gcTime" choices={GC_CHOICES} value={gcKey} onChange={changeGc} />
        <Choices
          name="window"
          choices={WINDOW_CHOICES}
          value={focused ? "focused" : "blurred"}
          onChange={(v) => focusManager.setFocused(v === "focused")}
        />
        <Choices
          name="network"
          choices={NETWORK_CHOICES}
          value={online ? "online" : "offline"}
          onChange={(v) => onlineManager.setOnline(v === "online")}
        />
      </div>

      <div className="tq-scope">
        <ul className="tq-legend" aria-hidden="true">
          <li data-k="fresh">fresh</li>
          <li data-k="stale">stale</li>
          <li data-k="fetching">fetching</li>
          <li data-k="gc">gc timer</li>
        </ul>
        {QUERIES.map((def) => {
          const snap = recorder.snaps()[def.id];
          return (
            <Lane
              key={def.id}
              def={def}
              samples={samples}
              marks={recorder.marks}
              snap={snap}
              seen={recorder.seen.has(def.id)}
              gcDue={recorder.gcDue(def.id, snap)}
              now={now}
              start={start}
              length={WINDOW_MS}
              grid={grid}
            >
              {def.parts.map((name, i) => {
                const index = i === 0 ? 0 : 1;
                const on = mounted[`${def.id}:${index}`] === true;
                return (
                  <Part
                    key={name}
                    name={name}
                    mounted={on}
                    onToggle={() => toggle(def, index, on)}
                    def={def}
                    staleTime={staleTime}
                    gcTime={gcTime}
                    queryFn={fetchers[def.id]}
                  />
                );
              })}
              <button type="button" className="rd-btn tq-invalidate" onClick={() => invalidate(def)}>
                invalidate
              </button>
            </Lane>
          );
        })}
        <Axis t0={recorder.t0} now={now} start={start} length={WINDOW_MS} grid={grid} marks={recorder.marks} />
      </div>

      <Log entries={recorder.entries} t0={recorder.t0} rows={LOG_ROWS} />
    </div>
  );
}
