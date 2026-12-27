import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "../../../figures/kit/tape/useTape.ts";
import { Condition } from "../../kit/Conditions.tsx";
import { createPlayback, usePlaybackState, usePlaybackTime, type Playback } from "../../kit/playback.ts";
import { useSeen } from "../../kit/useSeen.ts";
import { RUN_MS } from "../model/constants.ts";
import { NETWORKS, PATHS, RATES, TABS } from "./choices.ts";
import { Key } from "./Key.tsx";
import { Plot } from "./Plot.tsx";
import { Readout } from "./Readout.tsx";
import { newSeed, setCondition, useBench } from "./store.ts";
import "../../kit/tradeoff-kit.css";
import "./bench.css";

const SPEED = 10;

const clockText = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

function Clock({ playback }: { readonly playback: Playback }) {
  const t = usePlaybackTime(playback, 1_000);
  return (
    <span className="lu-clock">
      <span>{clockText(t)}</span>
      <span className="lu-clock-end">{clockText(RUN_MS)}</span>
    </span>
  );
}

export default function Bench() {
  const root = useRef<HTMLDivElement>(null);
  const state = useBench();
  const { conditions, seed, run } = state;
  const [playback] = useState(() => createPlayback(() => RUN_MS, () => SPEED));
  const [armed, setArmed] = useState(false);
  const phase = usePlaybackState(playback);
  const reduced = useReducedMotion();
  const played = useRef<string | null>(null);

  useSeen(root, 0.35, () => setArmed(true), playback.inView);

  useEffect(() => {
    if (!run || !armed || played.current === run.key) return;
    played.current = run.key;
    if (reduced) playback.finish();
    else playback.start();
  }, [run, armed, reduced, playback]);

  return (
    <div className="lu-bench" ref={root}>
      <div className="lu-controls">
        <div className="lu-conditions">
          <Condition label="A change" choices={RATES} value={conditions.rate} onChange={(v) => setCondition("rate", v)} />
          <Condition label="Network" choices={NETWORKS} value={conditions.network} onChange={(v) => setCondition("network", v)} />
          <Condition label="In between" choices={PATHS} value={conditions.path} onChange={(v) => setCondition("path", v)} />
          <Condition label="Tab" choices={TABS} value={conditions.tab} onChange={(v) => setCondition("tab", v)} />
        </div>
        <div className="lu-transport">
          <button type="button" className="tk-button" onClick={playback.toggle}>
            {phase === "playing" ? "Pause" : phase === "ended" ? "Replay" : "Play"}
          </button>
          <Clock playback={playback} />
          <button type="button" className="tk-button" onClick={newSeed}>
            New seed
          </button>
          <span className="lu-seed">{seed}</span>
        </div>
      </div>
      <Plot state={state} playback={playback} />
      <Key />
      <Readout run={run} playback={playback} />
    </div>
  );
}
