import type { ReactNode } from "react";
import { duration, seconds } from "./decide";
import { phaseOf, type QueryDef, type Snap } from "./queries";
import type { Mark, Sample } from "./recorder";
import { Track } from "./Track";

interface LaneProps {
  readonly def: QueryDef;
  readonly samples: readonly Sample[];
  readonly marks: readonly Mark[];
  readonly snap: Snap;
  readonly seen: boolean;
  readonly gcDue: number | null;
  readonly now: number;
  readonly start: number;
  readonly length: number;
  readonly grid: readonly number[];
  readonly children: ReactNode;
}

export function Lane({ def, samples, marks, snap, seen, gcDue, now, start, length, grid, children }: LaneProps) {
  const phase = phaseOf(snap, seen);
  const titleId = `tq-lane-${def.id}`;

  return (
    <section className="tq-lane" data-phase={phase} aria-labelledby={titleId}>
      <header className="tq-lane-head">
        <h3 id={titleId} className="tq-key">
          {def.label}
        </h3>
        <span className="tq-phase">
          <span className="tq-phase-word">{phase === "absent" ? "not cached" : phase}</span>
          <span className="tq-phase-gc">{phase === "inactive" && gcDue !== null ? seconds(Math.max(gcDue - now, 0)) : ""}</span>
        </span>
      </header>
      <div className="tq-parts">{children}</div>
      <dl className="tq-readout">
        <div>
          <dt>data</dt>
          <dd>{snap.version === null ? "–" : `v${snap.version}`}</dd>
        </div>
        <div>
          <dt>age</dt>
          <dd>{snap.hasData ? seconds(now - snap.updatedAt) : "–"}</dd>
        </div>
        <div>
          <dt>observers</dt>
          <dd>{snap.exists ? snap.observers : "–"}</dd>
        </div>
        <div>
          <dt>gcTime</dt>
          <dd>{snap.exists ? duration(snap.gcTime) : "–"}</dd>
        </div>
      </dl>
      <Track id={def.id} samples={samples} marks={marks} now={now} start={start} length={length} grid={grid} />
    </section>
  );
}
