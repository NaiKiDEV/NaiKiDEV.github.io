import { useMemo } from "react";
import { setFocus, useFigureState } from "../kit/flags";
import { Timeline, Transport, inputAt, useTape, valueAt, type LaneSpec } from "../kit/tape/index.ts";
import { CATEGORIES } from "./api.ts";
import { BUGS } from "./broken.ts";
import { CALLERS, FIGURE, INPUT_LANE, SCRIPTED, STATE_KEY, TIMEOUT, requests, seenKey, type Readout, type Seen } from "./scenario.ts";
import "../figures.css";
import "./thunk-middleware.css";

interface Props {
  readonly compact?: boolean;
  readonly flags?: boolean;
}

const LANE_PARTS: Readonly<Record<string, string>> = { condition: "header" };
const MAIN_ROWS = { list: 3, header: 1 } as const;
const DOCKED_ROWS = { list: 2, header: 2 } as const;

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

function SeenText({ seen, compact }: { seen: Seen | undefined; compact: boolean }) {
  if (!seen) return <span className="thk-seen is-muted">{compact ? "" : "no call yet"}</span>;
  return <span className={`thk-seen is-${seen.tone}`}>{compact ? seen.short : seen.long}</span>;
}

function StatePanel({ state }: { state: Readout | undefined }) {
  const rows: readonly [string, string, string][] = [
    ["status", state?.status ?? "idle", `is-${state?.status ?? "idle"}`],
    ["waiting for", state?.waiting ?? "none", ""],
    ["items", state?.items ?? "none", `is-${state?.itemsTone ?? "plain"}`],
    ["error", state?.error ?? "none", state && state.error !== "none" ? "is-error" : ""],
  ];
  return (
    <dl className="thk-state">
      {rows.map(([term, value, tone]) => (
        <div key={term} className="thk-state-row">
          <dt>{term}</dt>
          <dd className={tone}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function RequestsFigure({ compact = false, flags = false }: Props) {
  const figure = useFigureState(FIGURE);
  const bug = flags ? (BUGS.find((name) => figure.flags[name]) ?? null) : null;
  const scenario = useMemo(() => requests(bug), [bug]);
  const tape = useTape({ scenario, initial: SCRIPTED });
  const selected = inputAt(tape.tape, tape.t)?.value ?? null;
  const state = valueAt<Readout>(tape.frame, STATE_KEY);
  const seen = valueAt<Seen>(tape.frame, seenKey("list"));
  const focus = figure.focus === null ? null : (LANE_PARTS[figure.focus] ?? figure.focus);
  const layout = useMemo(() => {
    const rows = compact ? DOCKED_ROWS : MAIN_ROWS;
    return {
      rows: new Map([...tape.layout.rows].map(([id, row]) => [id, Math.min(row, rows.list - 1)])),
      counts: new Map([...tape.layout.counts, ...CALLERS.map((caller) => [caller, rows[caller]] as const)]),
    };
  }, [tape.layout, compact]);

  const lanes: LaneSpec[] = [
    { id: INPUT_LANE, label: "category", marks: true },
    { id: "list", label: "list", detail: <SeenText seen={seen} compact={compact} /> },
    { id: "header", label: "header", detail: compact ? <span /> : undefined },
  ];

  return (
    <figure className={`fig thk thk-requests${compact ? " is-compact" : ""}`} data-bug={bug ?? undefined}>
      {!compact && (
        <div className="thk-picker">
          <div className="thk-tabs" role="group" aria-label="Category">
            {CATEGORIES.map((entry) => (
              <button
                key={entry.name}
                type="button"
                className="thk-tab thk-category"
                aria-pressed={selected === entry.name}
                onClick={() => tape.input(entry.name)}
              >
                <span>{entry.name}</span>
                <span className="thk-tab-note">{entry.fails ? "503" : seconds(entry.latency)}</span>
              </button>
            ))}
          </div>
          <span className="thk-timeout">list timeout {seconds(TIMEOUT)}</span>
        </div>
      )}
      {!compact && <StatePanel state={state} />}
      <Timeline
        frame={tape.frame}
        duration={tape.duration}
        end={tape.end}
        lanes={lanes}
        layout={layout}
        label="Time"
        focus={focus}
        compact={compact}
        onFocus={(part) => setFocus(FIGURE, part === "header" ? "condition" : part)}
        onSeek={tape.seek}
        onScrub={tape.pause}
        playing={tape.playing}
      />
      <Transport t={tape.t} end={tape.end} playing={tape.playing} onToggle={tape.toggle}>
        {compact && (
          <span className="thk-mini">
            <span className={`thk-mini-status is-${state?.status ?? "idle"}`}>{state?.status ?? "idle"}</span>
            <span className={`thk-mini-items is-${state?.itemsTone ?? "plain"}`}>{state?.items ?? "none"}</span>
          </span>
        )}
      </Transport>
    </figure>
  );
}
