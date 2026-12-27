import { useCallback, useMemo, useState } from "react";
import { setFocus, useFigureState } from "../kit/flags";
import {
  Legend,
  PlayButton,
  Plot,
  RULER,
  TimeText,
  Transport,
  describeRuns,
  useHead,
  useTape,
  type Head,
  type LegendItem,
  type PlotView,
  type Recording,
} from "../kit/tape/index.ts";
import { ACTIONS, BUGS, FIGURE, HISTORY, CAPACITY, SCRIPTED, TRACE, causality, type Action, type Node, type Snapshot } from "./scenario.ts";
import { chainView, defaultPin, lastValue, litOrder, type ChainView } from "./chain.ts";
import { Buffer } from "./Buffer.tsx";
import { Graph, type GraphProps } from "./Graph.tsx";
import { draw } from "./layout.ts";
import type { Bug } from "./broken.ts";
import "../figures.css";
import "./causality.css";

interface Props {
  readonly compact?: boolean;
  readonly flags?: boolean;
}

interface Pin {
  readonly bug: Bug | null;
  readonly seq: number | null | undefined;
}

const EMPTY: Snapshot = { kept: [], size: 0 };
const NO_HISTORY: readonly Node[] = [];
const MAX_SPAN = 15000;
const BANDS = 4;
const HEIGHT = 270;
const COMPACT_HEIGHT = 177;
const TOP = 1;

const LEGEND: readonly LegendItem[] = [
  { label: "command", mark: <rect className="cz-key-command" x="1" y="2" width="16" height="8" rx="1" /> },
  { label: "event", mark: <circle className="cz-key-event" cx="9" cy="6" r="3.8" /> },
  { label: "from the stack", mark: <path className="cz-key-ambient" d="M1 6h16" /> },
  { label: "passed on", mark: <path className="cz-key-explicit" d="M1 6h16" /> },
];

function snapshotsOf(recording: Recording): readonly Snapshot[] {
  return recording.changes.filter((change) => change.key === TRACE).map((change) => change.value as Snapshot);
}

function useCount(head: Head, history: readonly Node[]): number {
  return useHead(head, (t) => {
    let low = 0;
    let high = history.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (history[middle].entry.at <= t) low = middle + 1;
      else high = middle;
    }
    return low;
  });
}

interface CanvasProps extends Omit<GraphProps, "drawing" | "scale"> {
  readonly plot: PlotView;
  readonly history: readonly Node[];
  readonly recording: Recording;
}

function Canvas({ plot, history, recording, ...rest }: CanvasProps) {
  const { left, width, duration } = plot.scale;
  const { height } = plot;
  const { scale, drawing } = useMemo(() => {
    const fixed = { left, width, duration };
    return { scale: fixed, drawing: draw(history, recording, fixed, { top: TOP, height: height - RULER - TOP - 6, bands: BANDS }) };
  }, [history, recording, height, left, width, duration]);
  return <Graph {...rest} drawing={drawing} scale={scale} />;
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
  const { head, recording } = tape;
  const [pin, setPin] = useState<Pin>({ bug, seq: undefined });
  const [hover, setHover] = useState<number | null>(null);

  const history = useMemo(() => lastValue<readonly Node[]>(recording, HISTORY) ?? NO_HISTORY, [recording]);
  const snapshots = useMemo(() => snapshotsOf(recording), [recording]);
  const count = useCount(head, history);
  const snapshot = snapshots[count - 1] ?? EMPTY;
  const kept = useMemo(() => new Set(snapshot.kept.map((node) => node.entry.seq)), [snapshot]);

  const chosen = pin.bug === bug ? pin.seq : undefined;
  const pinned = chosen === undefined ? defaultPin(bug, history, CAPACITY) : chosen;
  const candidate = hover ?? pinned;
  const active = candidate !== null && kept.has(candidate) ? candidate : null;
  const view = useMemo(() => chainView(bug, snapshot.kept, active), [bug, snapshot, active]);
  const order = useMemo(() => litOrder(view, snapshot.kept, active), [view, snapshot, active]);
  const activeNode = snapshot.kept.find((node) => node.entry.seq === active);
  const wrong = snapshot.kept.filter((node) => node.entry.causedBy !== node.truth).length;

  const describe = useCallback((t: number) => describeRuns(recording, t), [recording]);
  const onPin = (seq: number | null) => setPin({ bug, seq });
  const onTap = () => {
    if (pinned === null || !kept.has(pinned)) return false;
    onPin(null);
    return true;
  };
  const onInput = (action: Action) => {
    if (head.read() > MAX_SPAN) setPin({ bug, seq: null });
    tape.input(action);
  };

  const info = (
    <div className="cz-info">
      <Detail node={activeNode} kept={snapshot.kept} view={view} />
    </div>
  );

  return (
    <figure
      ref={tape.root}
      className={`fig has-tape cz${compact ? " is-compact" : ""}`}
      data-bug={bug ?? undefined}
      data-focus={figure.focus ?? undefined}
    >
      {!compact && (
        <div className="cz-head">
          <Actions onInput={onInput} />
          {info}
        </div>
      )}
      <Plot
        tape={tape}
        wide={{ height: compact ? COMPACT_HEIGHT : HEIGHT, left: 0 }}
        narrow={{ height: compact ? COMPACT_HEIGHT : HEIGHT, left: 0 }}
        name="Messages"
        label="Time"
        describe={describe}
        focus={figure.focus}
        interactive
        onTap={onTap}
      >
        {(plot) => (
          <Canvas
            plot={plot}
            history={history}
            recording={recording}
            head={head}
            count={count}
            kept={kept}
            view={view}
            order={order}
            active={active}
            pinned={pinned}
            onHover={setHover}
            onPin={onPin}
            onPart={(part) => setFocus(FIGURE, part)}
          />
        )}
      </Plot>
      {compact && info}
      <Buffer snapshot={snapshot} view={view} />
      {compact ? (
        <div className="cz-transport">
          <PlayButton tape={tape} />
          <TimeText head={head} />
          {wrong > 0 && <span className="cz-wrong">{wrong} wrong</span>}
          <Actions onInput={onInput} />
        </div>
      ) : (
        <Transport tape={tape}>
          <Legend items={LEGEND} />
        </Transport>
      )}
    </figure>
  );
}
