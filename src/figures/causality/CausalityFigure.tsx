import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { setFocus, useFigureState } from "../kit/flags";
import { Timeline, Transport, useTape, valueAt, type LaneSpec } from "../kit/tape/index.ts";
import { ACTIONS, BUGS, CAPACITY, FIGURE, HISTORY, SCRIPTED, TRACE, causality, type Action, type Node, type Snapshot } from "./scenario.ts";
import { chainView, defaultPin, lastValue, place, type ChainView } from "./layout.ts";
import { Graph, PAD } from "./Graph.tsx";
import type { Bug } from "./broken.ts";
import "../figures.css";
import "./causality.css";

interface Props {
  readonly compact?: boolean;
  readonly flags?: boolean;
}

interface Box {
  readonly width: number;
  readonly offset: number;
  readonly span: number;
}

interface Pin {
  readonly bug: Bug | null;
  readonly seq: number | null | undefined;
}

const EMPTY: Snapshot = { kept: [], size: 0 };
const NO_HISTORY: readonly Node[] = [];
const MAX_SPAN = 15000;
const HEIGHT = 176;
const COMPACT_HEIGHT = 116;
const GAP = 11;
const MAX_ROW = 26;
const MIN_ROW = 9;
const COMPACT_GAP = 9;

const LANES: LaneSpec[] = [
  { id: "command", label: "command" },
  { id: "event", label: "event" },
];

function useTrack(compact: boolean) {
  const host = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<Box>({ width: 0, offset: 0, span: 0 });

  useLayoutEffect(() => {
    const node = host.current;
    const track = node?.closest("figure")?.querySelector(".tape-overlay-track");
    if (!node || !track) return;
    const measure = () => {
      const outer = node.getBoundingClientRect();
      const inner = track.getBoundingClientRect();
      setBox({ width: outer.width, offset: inner.left - outer.left, span: inner.width });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    observer.observe(track);
    return () => observer.disconnect();
  }, [compact]);

  return { host, box };
}

function chainStyle(scope: string, kept: readonly Node[], view: ChainView, active: number | null): string {
  if (view.members.size === 0) return "";
  const ids = (pick: (node: Node) => boolean) =>
    kept
      .filter(pick)
      .map((node) => `[data-id="${node.span}"]`)
      .join(",");
  const members = ids((node) => view.members.has(node.entry.seq));
  const self = ids((node) => node.entry.seq === active);
  const root = `[data-cz="${scope}"] .tape`;
  return [
    `${root} .tape-span{opacity:0.22}`,
    members && `${root} .tape-span:is(${members}){opacity:1}`,
    members && `${root} .tape-span:is(${members}) :is(.tape-run,.tape-cap,.tape-trigger){background:var(--cz-chain)}`,
    members && `${root} .tape-span:is(${members}) .tape-run-label{color:var(--bg)}`,
    self && `${root} .tape-span:is(${self}) .tape-run{box-shadow:0 0 0 1px var(--text)}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function Detail({ node, kept, view }: { node: Node | undefined; kept: readonly Node[]; view: ChainView }) {
  if (view.stuck !== null) return <span className="cz-detail is-wrong">stopped after {view.stuck} steps</span>;
  if (!node) return <span className="cz-detail" />;
  const { entry, truth } = node;
  const wrong = entry.causedBy !== truth;
  const lost = entry.causedBy !== null && !kept.some((other) => other.entry.id === entry.causedBy);
  return (
    <span className="cz-detail">
      <code>{entry.name}</code>
      <span>{entry.id}</span>
      <span className={wrong ? "is-wrong" : undefined}>{entry.causedBy === null ? "root" : `from ${entry.causedBy}`}</span>
      {wrong && <span>should be {truth ?? "root"}</span>}
      {!wrong && lost && <span className="cz-muted">parent dropped</span>}
    </span>
  );
}

function Counts({ snapshot, wrong }: { snapshot: Snapshot; wrong: number }) {
  return (
    <span className="cz-counts" onPointerEnter={() => setFocus(FIGURE, "buffer")} onPointerLeave={() => setFocus(FIGURE, null)}>
      <span>
        kept <b>{snapshot.kept.length}</b>/{CAPACITY}
      </span>
      <span className={snapshot.size > CAPACITY ? "is-wrong" : undefined}>
        index <b>{snapshot.size}</b>
      </span>
      {wrong > 0 && (
        <span className="is-wrong">
          wrong <b>{wrong}</b>
        </span>
      )}
    </span>
  );
}

function Actions({ onInput }: { onInput: (action: Action) => void }) {
  return (
    <div className="cz-actions">
      {ACTIONS.map((action) => (
        <button key={action} type="button" className="fig-button cz-action" onClick={() => onInput(action)}>
          {action}
        </button>
      ))}
    </div>
  );
}

export default function CausalityFigure({ compact = false, flags = false }: Props) {
  const figure = useFigureState(FIGURE);
  const bug = flags ? (BUGS.find((name) => figure.flags[name]) ?? null) : null;
  const scenario = useMemo(() => causality(bug), [bug]);
  const tape = useTape({ scenario, initial: SCRIPTED, maxSpan: MAX_SPAN });
  const scope = useId();
  const { host, box } = useTrack(compact);
  const [pin, setPin] = useState<Pin>({ bug, seq: undefined });
  const [hover, setHover] = useState<number | null>(null);

  const snapshot = valueAt<Snapshot>(tape.frame, TRACE) ?? EMPTY;
  const history = useMemo(() => lastValue<readonly Node[]>(tape.recording, HISTORY) ?? NO_HISTORY, [tape.recording]);
  const layout = useMemo(
    () => place(history, Math.max(1, box.span), tape.duration, compact ? COMPACT_GAP : GAP),
    [history, box.span, tape.duration, compact],
  );

  const base = compact ? COMPACT_HEIGHT : HEIGHT;
  const rowH = Math.max(MIN_ROW, Math.min(MAX_ROW, (base - PAD * 2) / layout.rows));
  const height = Math.max(base, Math.ceil(layout.rows * rowH + PAD * 2));

  const chosen = pin.bug === bug ? pin.seq : undefined;
  const pinned = chosen === undefined ? defaultPin(bug, history, CAPACITY) : chosen;
  const keptSeqs = new Set(snapshot.kept.map((node) => node.entry.seq));
  const candidate = hover ?? pinned;
  const active = candidate !== null && keptSeqs.has(candidate) ? candidate : null;
  const view = chainView(bug, snapshot.kept, active);
  const activeNode = snapshot.kept.find((node) => node.entry.seq === active);
  const wrong = snapshot.kept.filter((node) => node.entry.causedBy !== node.truth).length;

  const onPin = (seq: number | null) => setPin({ bug, seq });
  const onInput = (action: Action) => {
    if (tape.t > MAX_SPAN) setPin({ bug, seq: null });
    tape.input(action);
  };

  return (
    <figure className={`fig cz${compact ? " is-compact" : ""}`} data-cz={scope} data-bug={bug ?? undefined} data-focus={figure.focus ?? undefined}>
      <style>{chainStyle(scope, snapshot.kept, view, active)}</style>
      {!compact && <Actions onInput={onInput} />}
      <div className="cz-stage" ref={host} style={{ height }}>
        {box.span > 0 && (
          <Graph
            layout={layout}
            kept={snapshot.kept}
            t={tape.t}
            offset={box.offset}
            span={box.span}
            width={box.width}
            height={height}
            rowH={rowH}
            duration={tape.duration}
            view={view}
            active={active}
            pinned={pinned}
            focus={figure.focus}
            onHover={setHover}
            onPin={onPin}
            onPart={(part) => setFocus(FIGURE, part)}
          />
        )}
      </div>
      <div className="cz-info">
        <Detail node={activeNode} kept={snapshot.kept} view={view} />
        <Counts snapshot={snapshot} wrong={wrong} />
      </div>
      <Timeline
        frame={tape.frame}
        duration={tape.duration}
        end={tape.end}
        lanes={LANES}
        layout={tape.layout}
        label="Time"
        focus={figure.focus}
        compact={compact}
        onFocus={(part) => setFocus(FIGURE, part)}
        onSeek={tape.seek}
        onScrub={tape.pause}
        playing={tape.playing}
      />
      <Transport t={tape.t} end={tape.end} playing={tape.playing} onToggle={tape.toggle}>
        {compact && <Actions onInput={onInput} />}
      </Transport>
    </figure>
  );
}
