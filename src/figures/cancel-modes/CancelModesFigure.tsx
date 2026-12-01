import { useMemo, type ChangeEvent } from "react";
import { setFocus, useFigureState } from "../kit/flags";
import { Timeline, Transport, inputAt, useTape, valueAt, type LaneSpec } from "../kit/tape/index.ts";
import { BUGS, FIGURE, INPUT_LANE, LANES, SCRIPTED, cancelModes, shownKey, type Lane, type Shown } from "./scenario.ts";
import "../figures.css";
import "./cancel-modes.css";

interface Props {
  readonly compact?: boolean;
  readonly flags?: boolean;
}

interface ResultProps {
  readonly shown: Shown | null | undefined;
  readonly query: string;
  readonly compact: boolean;
}

function Result({ shown, query, compact }: ResultProps) {
  if (!shown) return <span className="cm-result is-empty">empty</span>;
  const state = shown.stale ? " is-stale" : shown.query !== query ? " is-behind" : "";
  return (
    <span className={`cm-result${state}`} title={shown.stale ? "stale" : undefined}>
      <code>“{shown.query}”</code>
      {!compact && <span>{shown.count} results</span>}
      {!compact && shown.stale && <span className="cm-stale">stale</span>}
    </span>
  );
}

export default function CancelModesFigure({ compact = false, flags = false }: Props) {
  const figure = useFigureState(FIGURE);
  const bug = flags ? (BUGS.find((name) => figure.flags[name]) ?? null) : null;
  const scenario = useMemo(() => cancelModes(bug), [bug]);
  const tape = useTape({ scenario, initial: SCRIPTED });
  const query = inputAt(tape.tape, tape.t)?.value ?? "";

  const laneLabel = (lane: Lane) => (lane === "switch" && bug === "parallel-default" ? "default" : lane);

  const lanes: LaneSpec[] = [
    { id: INPUT_LANE, label: "input", marks: true },
    ...LANES.map((lane) => ({
      id: lane,
      label: laneLabel(lane),
      detail: <Result shown={valueAt<Shown | null>(tape.frame, shownKey(lane))} query={query} compact={compact} />,
    })),
  ];

  const onChange = (event: ChangeEvent<HTMLInputElement>) => tape.input(event.target.value);

  return (
    <figure className={`fig cm${compact ? " is-compact" : ""}`} data-bug={bug ?? undefined}>
      {!compact && (
        <div className="cm-search">
          <input
            type="search"
            value={query}
            onChange={onChange}
            placeholder="Search"
            aria-label="Search"
            autoComplete="off"
            spellCheck={false}
          />
          {query !== "" && (
            <button type="button" className="cm-clear" aria-label="Clear" title="Clear" onClick={() => tape.input("")}>
              <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
                <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          )}
        </div>
      )}
      <Timeline
        frame={tape.frame}
        duration={tape.duration}
        end={tape.end}
        lanes={lanes}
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
        {compact && <code className="cm-query">“{query}”</code>}
      </Transport>
    </figure>
  );
}
