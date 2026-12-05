import { useEffect, useRef, useState } from "react";
import { Condition, type Choice } from "../../kit/Conditions.tsx";
import { usePlayback } from "../../kit/usePlayback.ts";
import { RUN_MS } from "../model/constants.ts";
import type { Conditions, Network, Path, Rate, Tab } from "../model/plan.ts";
import { runAll, type Run } from "../model/run.ts";
import { Plot } from "./Plot.tsx";
import { Readout } from "./Readout.tsx";
import "../../kit/tradeoff-kit.css";
import "./bench.css";

const SPEED = 10;
const FIRST_SEED = 7;

const RATES: readonly Choice<Rate>[] = [
  { id: "quiet", label: "every 20 s" },
  { id: "steady", label: "every 2 s" },
  { id: "busy", label: "5 a second" },
];

const NETWORKS: readonly Choice<Network>[] = [
  { id: "steady", label: "steady" },
  { id: "drops", label: "drops out" },
];

const PATHS: readonly Choice<Path>[] = [
  { id: "direct", label: "nothing" },
  { id: "idle", label: "idle cut at 20 s" },
  { id: "buffer", label: "buffering proxy" },
];

const TABS: readonly Choice<Tab>[] = [
  { id: "front", label: "in front" },
  { id: "background", label: "hidden for a minute" },
];

const START: Conditions = { rate: "steady", network: "steady", path: "direct", tab: "front" };

const clockText = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const nextSeed = (seed: number) => (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0) % 9000 + 1000;

export default function Bench() {
  const root = useRef<HTMLDivElement>(null);
  const [conditions, setConditions] = useState<Conditions>(START);
  const [seed, setSeed] = useState(FIRST_SEED);
  const [run, setRun] = useState<Run | null>(null);
  const [armed, setArmed] = useState(false);
  const playback = usePlayback(RUN_MS, SPEED, run?.key ?? null, armed);

  useEffect(() => {
    let current = true;
    void runAll(conditions, seed).then((next) => {
      if (current) setRun(next);
    });
    return () => {
      current = false;
    };
  }, [conditions, seed]);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setArmed(true);
          observer.disconnect();
        }
      },
      { threshold: 0.35 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const set = <K extends keyof Conditions>(key: K) => (value: Conditions[K]) => setConditions((prev) => ({ ...prev, [key]: value }));

  const label = playback.playing ? "Pause" : playback.ended ? "Replay" : "Play";

  return (
    <div className="lu-bench" ref={root}>
      <div className="lu-controls">
        <div className="lu-conditions">
          <Condition label="A change" choices={RATES} value={conditions.rate} onChange={set("rate")} />
          <Condition label="Network" choices={NETWORKS} value={conditions.network} onChange={set("network")} />
          <Condition label="In between" choices={PATHS} value={conditions.path} onChange={set("path")} />
          <Condition label="Tab" choices={TABS} value={conditions.tab} onChange={set("tab")} />
        </div>
        <div className="lu-transport">
          <button type="button" className="tk-button" onClick={playback.toggle}>
            {label}
          </button>
          <span className="lu-clock">
            <span>{clockText(playback.t)}</span>
            <span className="lu-clock-end">{clockText(RUN_MS)}</span>
          </span>
          <button type="button" className="tk-button" onClick={() => setSeed(nextSeed)}>
            New seed
          </button>
          <span className="lu-seed">{seed}</span>
        </div>
      </div>
      <Plot run={run} t={playback.t} onSeek={playback.seek} />
      <ul className="lu-key">
        <li>
          <svg width="14" height="12" aria-hidden="true">
            <path className="lu-key-ink" d="M1 1L13 11" />
          </svg>
          a change on its way
        </li>
        <li>
          <svg width="8" height="8" aria-hidden="true">
            <path className="lu-key-fill" d="M2 2h4v4h-4z" />
          </svg>
          response with changes
        </li>
        <li>
          <svg width="4" height="10" aria-hidden="true">
            <path className="lu-key-ink" d="M2 2v6" />
          </svg>
          empty response
        </li>
        <li>
          <svg width="8" height="8" aria-hidden="true">
            <path className="lu-key-error" d="M1.5 1.5l5 5m0 -5l-5 5" />
          </svg>
          dropped
        </li>
        <li>
          <svg width="4" height="12" aria-hidden="true">
            <path className="lu-key-error" d="M2 1v10" />
          </svg>
          never arrived
        </li>
      </ul>
      <Readout run={run} t={playback.t} />
    </div>
  );
}
