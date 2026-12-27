import { SIGN_AFTER, type Layout } from "./layout.ts";
import type { Check, Patch, Verdict } from "./log.ts";
import type { Shot } from "./shot.ts";

interface CompareProps {
  readonly check: Check;
  readonly verdict: Verdict | "old";
  readonly layout: Layout;
  readonly y: number;
  readonly from?: number;
  readonly until?: number;
}

function Sign({ x, y, same }: { x: number; y: number; same: boolean }) {
  const d = `M${x - 4.5} ${y - 2.5}h9M${x - 4.5} ${y + 2.5}h9${same ? "" : `M${x - 3} ${y + 6.5}l6 -13`}`;
  return <path className="rs-sign" d={d} />;
}

function Value({ shot, x, y }: { shot: Shot; x: number; y: number }) {
  const { ref, fields } = shot;
  return (
    <text className="rs-shot" x={x} y={y + 4} textAnchor="middle">
      {ref !== null && <tspan className="rs-ref">{`#${ref} `}</tspan>}
      {ref !== null && <tspan className="rs-rest">{"{"}</tspan>}
      {fields.map((field, k) => (
        <tspan key={k} className={ref === null ? "rs-ref" : field.used ? "rs-rest" : "rs-rest is-unused"}>
          {k > 0 ? `, ${field.text}` : field.text}
        </tspan>
      ))}
      {ref !== null && <tspan className="rs-rest">{"}"}</tspan>}
    </text>
  );
}

export function Compare({ check, verdict, layout, y, from, until }: CompareProps) {
  const { beforeX, nowX, signX, boxW, boxH } = layout;
  const top = y - boxH / 2;
  const later = (after: number) => (from === undefined ? undefined : from + after);
  return (
    <g className={`rs-check is-${verdict}`} data-t={from} data-until={until}>
      <rect className={check.before ? "rs-slot" : "rs-slot is-empty"} x={beforeX + 0.5} y={top + 0.5} width={boxW - 1} height={boxH - 1} rx="2" />
      <rect className="rs-slot is-now" x={nowX + 0.5} y={top + 0.5} width={boxW - 1} height={boxH - 1} rx="2" />
      {check.before && (
        <g data-slide={from === undefined ? undefined : nowX - beforeX} data-at={from}>
          <Value shot={check.before} x={beforeX + boxW / 2} y={y} />
        </g>
      )}
      <g data-t={later(SIGN_AFTER / 2)}>
        <Value shot={check.now} x={nowX + boxW / 2} y={y} />
      </g>
      {check.before && (
        <g data-t={later(SIGN_AFTER)}>
          <Sign x={signX} y={y} same={check.same} />
        </g>
      )}
    </g>
  );
}

export function PatchLine({ patch, layout, y }: { patch: Patch; layout: Layout; y: number }) {
  const { beforeX, nowX, signX, boxW } = layout;
  return (
    <g className={`rs-patch${patch.same ? " is-same" : ""}`} data-t={0}>
      <text x={beforeX + boxW - 6} y={y + 4} textAnchor="end">
        <tspan className="rs-key">{`${patch.field} `}</tspan>
        {patch.before}
      </text>
      <Sign x={signX} y={y} same={patch.same} />
      <text x={nowX + 6} y={y + 4}>
        {patch.after}
      </text>
    </g>
  );
}
