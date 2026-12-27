import { useId } from "react";
import type { SearchRun } from "./run.ts";
import { CHECKED, EXTRA, MISSED, OUTSIDE, RETURNED } from "./run.ts";
import "./sieve.css";

const ORDER = [RETURNED, EXTRA, CHECKED, MISSED, OUTSIDE] as const;
const NAMES: Record<number, string> = {
  [RETURNED]: "in",
  [EXTRA]: "extra",
  [CHECKED]: "checked",
  [MISSED]: "missed",
  [OUTSIDE]: "out",
};

const format = (value: number): string => value.toLocaleString("en-US");

function counts(run: SearchRun): number[] {
  const totals = [0, 0, 0, 0, 0];
  for (const state of run.states) totals[state] += 1;
  return totals;
}

export function Sieve({ run }: { run: SearchRun }) {
  const id = useId();
  const total = run.states.length;
  const each = counts(run);
  const share = (value: number) => (value / total) * 100;
  let start = 0;

  return (
    <div className="sieve">
      <svg className="sieve-bar" role="img" aria-label={`${format(run.checked)} of ${format(total)} places checked, ${format(run.returned)} returned`}>
        <defs>
          <pattern id={`${id}out`} width="4" height="4" patternUnits="userSpaceOnUse">
            <circle cx="2" cy="2" r="0.6" className="sieve-dot" />
          </pattern>
          <pattern id={`${id}checked`} width="5" height="6" patternUnits="userSpaceOnUse">
            <path d="M0.8 1.3l3.4 3.4M4.2 1.3l-3.4 3.4" className="sieve-cross" />
          </pattern>
        </defs>
        {ORDER.map((state) => {
          const x = start;
          const width = share(each[state]);
          start += width;
          return (
            <rect
              key={state}
              className={`sieve-part is-${NAMES[state]}`}
              y="0"
              height="100%"
              fill={state === OUTSIDE || state === CHECKED ? `url(#${id}${NAMES[state]})` : undefined}
              style={{ x: `${x}%`, width: `${width}%` }}
            />
          );
        })}
      </svg>
      <span className="sieve-reach" data-floating style={{ width: `${share(run.checked)}%` }} aria-hidden="true" />
      <p className="sieve-labels">
        <span>
          Checked <b>{format(run.checked)}</b>
        </span>
        <span>
          Not checked <b>{format(total - run.checked)}</b>
        </span>
      </p>
    </div>
  );
}
