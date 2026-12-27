import { useCallback, useMemo } from "react";
import { useFigureState } from "../kit/flags";
import {
  Legend,
  PlayButton,
  Plot,
  TimeText,
  Transport,
  describeRuns,
  inputAt,
  seconds,
  useHead,
  useTape,
  type LegendItem,
  type Recording,
} from "../kit/tape/index.ts";
import { CATEGORIES } from "./api.ts";
import { BUGS } from "./broken.ts";
import { RequestsChart } from "./RequestsChart.tsx";
import { layoutFor } from "./requests-view.ts";
import { FIGURE, SCRIPTED, STATE_KEY, TIMEOUT, requests, seenKey, type Readout, type Seen } from "./scenario.ts";
import "../figures.css";
import "./thunk-middleware.css";

interface Props {
  readonly compact?: boolean;
  readonly flags?: boolean;
}

const WIDE = layoutFor("wide");
const NARROW = layoutFor("narrow");
const DOCKED = layoutFor("docked");

const LEGEND: readonly LegendItem[] = [
  { label: "running", mark: <rect className="lg-live" x={0.5} y={1.5} width={17} height={9} rx={1} /> },
  { label: "aborted, still going", mark: <line className="lg-strip" x1={1} x2={17} y1={0} y2={0} transform="translate(0 6) skewX(-35)" /> },
  { label: "discarded", mark: <path className="lg-cross" d="M6 3l6 6M12 3l-6 6" /> },
  { label: "current items", mark: <rect className="lg-good" x={0} y={1} width={18} height={10} /> },
];

function latest<T>(recording: Recording, key: string, t: number): T | undefined {
  return recording.changes.filter((change) => change.key === key && change.at <= t).at(-1)?.value as T | undefined;
}

export default function RequestsFigure({ compact = false, flags = false }: Props) {
  const figure = useFigureState(FIGURE);
  const bug = flags ? (BUGS.find((name) => figure.flags[name]) ?? null) : null;
  const scenario = useMemo(() => requests(bug), [bug]);
  const tape = useTape({ scenario, initial: SCRIPTED, tail: 900 });
  const { head, recording } = tape;
  const selected = useHead(head, (t) => inputAt(tape.tape, t)?.value ?? null);

  const describe = useCallback(
    (t: number) => {
      const state = latest<Readout>(recording, STATE_KEY, t);
      const seen = latest<Seen>(recording, seenKey("list"), t);
      const values = state ? `Status ${state.status}; waiting for ${state.waiting}; items ${state.items}; error ${state.error}.` : "";
      return `${describeRuns(recording, t)} ${values}${seen ? ` Caller: ${seen.long}.` : ""}`;
    },
    [recording],
  );

  return (
    <figure ref={tape.root} className={`fig has-tape thk thk-requests${compact ? " is-compact" : ""}`} data-bug={bug ?? undefined}>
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
      <Plot
        tape={tape}
        wide={compact ? DOCKED : WIDE}
        narrow={compact ? DOCKED : NARROW}
        top={compact ? DOCKED.tick[1] : WIDE.tick[1]}
        name="Requests and state"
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
          <RequestsChart
            plot={plot}
            recording={recording}
            tape={tape.tape}
            head={head}
            size={compact ? "docked" : plot.narrow ? "narrow" : "wide"}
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
