import { useCallback, useMemo, useState, type KeyboardEvent } from "react";
import { useFigureState } from "../kit/flags";
import { PlayButton, Plot, TimeText, Transport, describeRuns, useHead, useTape } from "../kit/tape/index.ts";
import { Lanes } from "./Lanes.tsx";
import { LANE, laneHeight } from "./layout.ts";
import {
  DOCKED,
  DOCKED_TAPE,
  FIGURE,
  FLAGS,
  MAIN,
  MAIN_TAPE,
  TIMEOUTS,
  withTimeouts,
  type Flag,
  type Timeouts,
} from "./program.ts";
import { contextTree, keys } from "./scenario.ts";
import { Tree } from "./Tree.tsx";
import { shape } from "./view.ts";
import "../figures.css";
import "./context-tree.css";

interface Props {
  readonly compact?: boolean;
  readonly flags?: boolean;
}

interface ToolsProps {
  readonly node: string;
  readonly live: boolean;
  readonly timeout: number | null;
  readonly onCancel: () => void;
  readonly onTimeout: (ms: number | null) => void;
}

const chip = (ms: number | null) => (ms === null ? "none" : `${ms / 1000}s`);

const ARROWS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

function stepIndex(key: string, index: number, count: number): number | null {
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  const step = ARROWS[key];
  return step === undefined ? null : (index + step + count) % count;
}

function Tools({ node, live, timeout, onCancel, onTimeout }: ToolsProps) {
  const checked = Math.max(0, TIMEOUTS.findIndex((ms) => ms === timeout));

  const onKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = stepIndex(event.key, index, TIMEOUTS.length);
    if (next === null) return;
    event.preventDefault();
    onTimeout(TIMEOUTS[next]);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };

  return (
    <div className="ct-tools">
      <code className="ct-pick">{node}</code>
      <button type="button" className="ct-cancel" onClick={onCancel} disabled={!live}>
        Cancel
      </button>
      <span className="ct-timeouts" role="radiogroup" aria-label={`${node} timeout`}>
        <span className="ct-timeouts-label" aria-hidden="true">
          timeout
        </span>
        {TIMEOUTS.map((ms, index) => (
          <button
            key={chip(ms)}
            type="button"
            role="radio"
            aria-checked={timeout === ms}
            tabIndex={index === checked ? 0 : -1}
            className="ct-chip"
            onClick={() => onTimeout(ms)}
            onKeyDown={(event) => onKey(event, index)}
          >
            {chip(ms)}
          </button>
        ))}
      </span>
    </div>
  );
}

export default function ContextTreeFigure({ compact = false, flags = false }: Props) {
  const figure = useFigureState(FIGURE);
  const flag = flags ? (FLAGS.find((name) => figure.flags[name]) ?? null) : null;
  const [script, setScript] = useState<Flag>(FLAGS[0]);
  const [timeouts, setTimeouts] = useState<Timeouts>({});
  const [selected, setSelected] = useState("request");
  if (flag && flag !== script) setScript(flag);

  const program = useMemo(() => (compact ? DOCKED[script] : withTimeouts(MAIN, timeouts)), [compact, script, timeouts]);
  const scenario = useMemo(() => contextTree(program, flag), [program, flag]);
  const tree = useMemo(() => shape(program), [program]);
  const tape = useTape({ scenario, initial: compact ? DOCKED_TAPE : MAIN_TAPE });
  const { head, recording } = tape;
  const spec = program.nodes.find((node) => node.id === selected);
  const live = useHead(head, (t) => {
    const at = (key: string) => recording.changes.find((change) => change.key === key)?.at ?? Number.POSITIVE_INFINITY;
    return t >= at(keys.born(selected)) && t < at(keys.ended(selected));
  });
  const describe = useCallback((t: number) => describeRuns(recording, t), [recording]);
  const [wide, narrow] = compact ? (["docked", "small"] as const) : (["wide", "narrow"] as const);

  return (
    <figure
      ref={tape.root}
      className={`fig has-tape ct${compact ? " is-compact" : ""}`}
      data-flag={flag ?? undefined}
      data-focus={figure.focus ?? undefined}
    >
      <Tree
        tree={tree}
        recording={recording}
        head={head}
        wide={wide}
        narrow={narrow}
        label="Contexts"
        selected={compact ? null : selected}
        focus={figure.focus}
        onSelect={compact ? undefined : setSelected}
      />
      <Plot
        tape={tape}
        wide={{ height: laneHeight(wide), left: LANE[wide].left }}
        narrow={{ height: laneHeight(narrow), left: LANE[narrow].left }}
        top={LANE[wide].start - 4}
        name="When each context ran"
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
          <Lanes
            plot={plot}
            program={program}
            tree={tree}
            recording={recording}
            head={head}
            size={plot.narrow ? narrow : wide}
            focus={figure.focus}
          />
        )}
      </Plot>
      {!compact && spec && (
        <Transport tape={tape}>
          <Tools
            node={selected}
            live={live}
            timeout={spec.timeout ?? null}
            onCancel={() => tape.input({ kind: "cancel", node: selected })}
            onTimeout={(ms) => setTimeouts((prev) => ({ ...prev, [selected]: ms }))}
          />
        </Transport>
      )}
    </figure>
  );
}
