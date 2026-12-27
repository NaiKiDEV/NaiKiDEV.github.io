import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { setFocus, useFigureState } from "../kit/flags";
import { useReducedMotion } from "../kit/tape/useTape.ts";
import { Board, sentence } from "./Board.tsx";
import { MISTAKES, type Mistake } from "./broken.ts";
import { WIDE, layoutFor, planFor } from "./layout.ts";
import { EMPTY_SNAPSHOT, type Action, type Log, type Snapshot } from "./log.ts";
import { FIGURE, createRig, perform, scriptFor } from "./rig.ts";
import { LINES } from "./Rows.tsx";
import { createClock } from "./run.ts";
import "../figures.css";
import "./react-store.css";

interface Props {
  readonly compact?: boolean;
  readonly flags?: boolean;
}

interface Control {
  readonly action: Action;
  readonly label: string;
  readonly part: string | null;
}

interface StageProps {
  readonly mistake: Mistake | null;
  readonly compact: boolean;
  readonly seen: boolean;
  readonly width: number;
}

const CONTROLS: readonly Control[] = [
  { action: "+1", label: "count + 1", part: "increment" },
  { action: "step", label: "step", part: null },
  { action: "same", label: "same count", part: "skip" },
  { action: "name", label: "rename", part: null },
];

const START = 450;
const GAP = 1000;
const REDUCED_GAP = 30;
const SEEN = 0.35;
const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;
const focusOn = (part: string | null) => setFocus(FIGURE, part);

function useLog(log: Log): Snapshot {
  return useSyncExternalStore(log.subscribe, log.snapshot, () => EMPTY_SNAPSHOT);
}

function Replay({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="rs-replay" onClick={onClick} aria-label="Replay" title="Replay">
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
        <path
          d="M8 3a5 5 0 1 1-4.6 3M3 2.5v3.8h3.8"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

function Stage({ mistake, compact, seen, width }: StageProps) {
  const reduced = useReducedMotion();
  const stage = useRef<HTMLDivElement>(null);
  const timers = useRef<number[]>([]);
  const [touched, setTouched] = useState(false);
  const [rig] = useState(() => createRig(mistake));
  const [clock] = useState(() => createClock(() => stage.current?.querySelector<SVGSVGElement>(".rs-board") ?? null));
  const snapshot = useLog(rig.log);
  const layout = useMemo(() => layoutFor(width || (compact ? WIDE.compact : WIDE.main), compact), [width, compact]);
  const column = snapshot.columns[snapshot.columns.length - 1];
  const plan = useMemo(() => planFor(column ?? EMPTY_SNAPSHOT.columns[0], layout), [column, layout]);
  const id = column?.id ?? 0;
  const played = useRef(0);

  useEffect(() => {
    if (!seen) return;
    const gap = reduced ? REDUCED_GAP : GAP;
    timers.current = scriptFor(mistake).map((action, k) => window.setTimeout(() => perform(rig, action), START + k * gap));
    return () => timers.current.forEach((timer) => window.clearTimeout(timer));
  }, [rig, mistake, seen, reduced]);

  useBeforePaint(() => {
    if (reduced) clock.settle(plan, layout);
    else if (played.current !== id) clock.play(plan, layout);
    else clock.refresh(plan, layout);
    played.current = id;
  }, [clock, plan, layout, id, reduced]);

  useEffect(() => () => clock.stop(), [clock]);

  const act = (action: Action) => {
    timers.current.forEach((timer) => window.clearTimeout(timer));
    setTouched(true);
    perform(rig, action);
  };

  return (
    <>
      <div className="rs-actions">
        {CONTROLS.map(({ action, label, part }) => (
          <button
            key={action}
            type="button"
            className="fig-button"
            data-action={action}
            onClick={() => act(action)}
            onPointerEnter={() => part && focusOn(part)}
            onPointerLeave={() => part && focusOn(null)}
          >
            {label}
          </button>
        ))}
      </div>
      <div ref={stage} className="rs-stage" data-ready={width > 0 || undefined}>
        <Board snapshot={snapshot} layout={layout} plan={plan} mistake={mistake} onPart={focusOn} />
        <ul className="rs-said" aria-label="On screen">
          {LINES.map(({ row, View }) => (
            <View key={row} rig={rig} />
          ))}
        </ul>
        <p className="rs-said" role="status">
          {touched && column ? sentence(column) : ""}
        </p>
      </div>
    </>
  );
}

export default function StoreFigure({ compact = false, flags = false }: Props) {
  const figure = useFigureState(FIGURE);
  const mistake = flags ? (MISTAKES.find((name) => figure.flags[name]) ?? null) : null;
  const root = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(0);
  const [seen, setSeen] = useState(false);
  const [run, setRun] = useState(0);

  useBeforePaint(() => {
    const element = root.current;
    if (!element) return;
    const measure = () => {
      const style = getComputedStyle(element);
      setWidth(Math.round(element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)));
    };
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(element);
    const views = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        views.disconnect();
        setSeen(true);
      },
      { threshold: SEEN },
    );
    views.observe(element);
    return () => {
      sizes.disconnect();
      views.disconnect();
    };
  }, []);

  return (
    <figure ref={root} className={`fig rs${compact ? " is-compact" : ""}`} data-focus={figure.focus ?? undefined}>
      <Stage key={`${mistake ?? ""}|${run}`} mistake={mistake} compact={compact} seen={seen} width={width} />
      <Replay onClick={() => setRun((n) => n + 1)} />
    </figure>
  );
}
