import { useCallback, useMemo, type ChangeEvent } from "react";
import { useFigureState } from "../kit/flags";
import {
  Legend,
  PlayButton,
  Plot,
  TimeText,
  Transport,
  describeRuns,
  inputAt,
  useHead,
  useTape,
  type LegendItem,
} from "../kit/tape/index.ts";
import { Chart } from "./Chart.tsx";
import { BUGS, FIGURE, LANES, SCRIPTED, cancelModes } from "./scenario.ts";
import { layoutFor, nameOf, shownAt } from "./view.ts";
import "../figures.css";
import "./cancel-modes.css";

interface Props {
  readonly compact?: boolean;
  readonly flags?: boolean;
}

const WIDE = layoutFor("wide");
const NARROW = layoutFor("narrow");
const DOCKED = layoutFor("docked");

const LEGEND: readonly LegendItem[] = [
  { label: "running", mark: <rect className="lg-live" x={0.5} y={1.5} width={17} height={9} rx={1} /> },
  { label: "waiting", mark: <line className="lg-wait" x1={0} x2={18} y1={6} y2={6} /> },
  { label: "aborted, still going", mark: <line className="lg-strip" x1={1} x2={17} y1={0} y2={0} transform="translate(0 6) skewX(-35)" /> },
  { label: "for the current input", mark: <rect className="lg-good" x={0} y={1} width={18} height={10} /> },
  { label: "stale", mark: <rect className="lg-bad" x={0} y={1} width={18} height={10} /> },
];

export default function CancelModesFigure({ compact = false, flags = false }: Props) {
  const figure = useFigureState(FIGURE);
  const bug = flags ? (BUGS.find((name) => figure.flags[name]) ?? null) : null;
  const scenario = useMemo(() => cancelModes(bug), [bug]);
  const tape = useTape({ scenario, initial: SCRIPTED, tail: 900 });
  const { head, recording } = tape;
  const query = useHead(head, (t) => inputAt(tape.tape, t)?.value ?? "");

  const describe = useCallback(
    (t: number) => {
      const boxes = LANES.map((lane) => {
        const shown = shownAt(recording, lane, t);
        return `${lane} shows ${shown ? `${shown.count} results for ${nameOf(shown.query)}${shown.stale ? ", stale" : ""}` : "nothing"}`;
      });
      return `${describeRuns(recording, t)} ${boxes.join("; ")}.`;
    },
    [recording],
  );

  const onChange = (event: ChangeEvent<HTMLInputElement>) => tape.input(event.target.value);

  return (
    <figure ref={tape.root} className={`fig has-tape cm${compact ? " is-compact" : ""}`} data-bug={bug ?? undefined}>
      {!compact && (
        <div className="cm-search">
          <input type="search" value={query} onChange={onChange} placeholder="Search" aria-label="Search" autoComplete="off" spellCheck={false} />
          {query !== "" && (
            <button type="button" className="cm-clear" aria-label="Clear" title="Clear" onClick={() => tape.input("")}>
              <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
                <path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </button>
          )}
        </div>
      )}
      <Plot
        tape={tape}
        wide={compact ? DOCKED : WIDE}
        narrow={compact ? DOCKED : NARROW}
        top={compact ? DOCKED.tick[1] : WIDE.tick[1]}
        name="Runs and results per mode"
        label="Time"
        describe={describe}
        focus={figure.focus}
        corner={
          compact && (
            <>
              <PlayButton tape={tape} />
              <TimeText head={head} />
            </>
          )
        }
      >
        {(plot) => (
          <Chart
            plot={plot}
            recording={recording}
            tape={tape.tape}
            head={head}
            size={compact ? "docked" : plot.narrow ? "narrow" : "wide"}
            bug={bug}
            focus={figure.focus}
          />
        )}
      </Plot>
      {!compact && (
        <Transport tape={tape}>
          <Legend items={LEGEND} />
        </Transport>
      )}
    </figure>
  );
}
