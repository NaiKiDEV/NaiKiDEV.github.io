import { useId } from "react";
import { canFail, charsIn, exitPoints, middle, pathOf, switchPoints, valueOf, wrap, type Box, type Layout, type Leg, type Route } from "./layout.ts";
import type { Part, Step } from "./pipeline.ts";
import type { ParseError } from "./result.ts";

interface RailwayProps {
  readonly layout: Layout;
  readonly steps: readonly Step[];
  readonly right: readonly Leg[];
  readonly route: Route;
  readonly input: string;
  readonly focus: string | null;
  readonly onPart: (part: Part | null) => void;
}

interface ValueProps {
  readonly step: Step;
  readonly index: number;
  readonly at: number;
  readonly layout: Layout;
}

const LINE = 1.3;
const KINDS: Partial<Record<Part, ParseError["kind"]>> = { parse: "invalid-json", user: "missing-field" };

function Value({ step, index, at, layout }: ValueProps) {
  const { okX, errX, width, narrow, compact, gap, font, boxes } = layout;
  const box = boxes[index];
  if (!box || !step.ran) return null;
  const err = step.to === "err";
  const line = font * LINE;
  const right = err && narrow;
  const x = err ? (narrow ? errX - 10 : errX + 14) : okX + 14;
  const room = err ? (narrow ? errX - okX - 22 : width - errX - 14) : (narrow ? width : errX) - okX - 22;
  const fits = Math.floor((gap - 2) / line);
  const tight = step.kindless && right && fits < 2;
  const spare = err && !narrow ? (compact ? 3 : 4) : Math.max(fits - (step.kindless ? 1 : 0), 1);
  const lines = tight ? [] : wrap(valueOf(step), charsIn(room, font), spare);
  const missing = tight ? `${valueOf(step).split("(")[0]}, error.kind is undefined` : "error.kind is undefined";
  const all = step.kindless ? [...lines, missing] : lines;
  const block = Math.min(all.length, err && !narrow ? 1 : all.length);
  const first = box.y + box.height + (gap - block * line) / 2 + font * 0.92;
  return (
    <text className={`rt-value is-${step.to}`} data-t={at} x={x} y={first} fontSize={font} textAnchor={right ? "end" : "start"}>
      <title>{step.output}</title>
      {all.map((text, k) => (
        <tspan key={k} x={x} y={first + k * line} className={step.kindless && k === all.length - 1 ? "rt-kindless" : undefined}>
          {text}
        </tspan>
      ))}
    </text>
  );
}

function Outcome({ step, at, layout }: Omit<ValueProps, "index">) {
  const [, end] = exitPoints(layout);
  if (!end) return null;
  const { narrow, width, font } = layout;
  const x = end[0] + (narrow ? 14 : 12);
  const y = end[1] + font * 0.35;
  const lines = wrap(step.output, charsIn(width - x, font), narrow || step.to !== "throw" ? 1 : 2);
  const top = y - ((lines.length - 1) * font * LINE) / 2;
  return (
    <text className={`rt-value is-${step.to === "throw" ? "throw" : "out"}`} data-t={at} fontSize={font}>
      <title>{step.output}</title>
      {lines.map((text, k) => (
        <tspan key={k} x={x} y={top + k * font * LINE}>
          {text}
        </tspan>
      ))}
    </text>
  );
}

interface CallProps {
  readonly step: Step;
  readonly box: Box;
  readonly layout: Layout;
  readonly at: number;
  readonly focus: boolean;
  readonly hatch: string;
  readonly onPart: (part: Part | null) => void;
}

function Call({ step, box, layout, at, focus, hatch, onPart }: CallProps) {
  const { okX, errX, compact, gap, narrow } = layout;
  const y = middle(box);
  const label = compact ? 12 : 12.5;
  return (
    <g
      className={`rt-call${step.ran ? "" : " is-skipped"}${focus ? " is-focus" : ""}`}
      onPointerEnter={() => onPart(step.part)}
      onPointerLeave={() => onPart(null)}
    >
      <rect className="rt-reach" x="0" y={box.y} width={layout.width} height={box.height + gap} />
      <rect className="rt-box" x="0.5" y={box.y + 0.5} width={box.width - 1} height={box.height - 1} rx="2" />
      {!step.ran && <rect className="rt-hatch" data-t={at} x="0.5" y={box.y + 0.5} width={box.width - 1} height={box.height - 1} rx="2" fill={`url(#${hatch})`} />}
      <circle className="rt-port" cx={okX} cy={y} r="2.5" />
      <text className="rt-name" x={okX + 14} y={y + label * 0.35} fontSize={label}>
        {step.call}
      </text>
      {!step.ran && (
        <text className="rt-skip" data-t={at} x={narrow ? box.x + box.width + 5 : (box.width + errX) / 2} y={y + 4} textAnchor={narrow ? "start" : "middle"}>
          not called
        </text>
      )}
    </g>
  );
}

function Cross({ x, y }: { x: number; y: number }) {
  return <path className="rt-cross" d={`M${x - 5} ${y - 5}l10 10m0 -10l-10 10`} />;
}

export function Railway({ layout, steps, right, route, input, focus, onPart }: RailwayProps) {
  const hatch = `${useId()}hatch`;
  const { okX, errX, boxes, width, height, compact, narrow, font, start } = layout;
  const last = boxes[3];
  const first = boxes[0];
  const outcome = steps[3];
  const exit = exitPoints(layout);
  const end = exit[exit.length - 1] ?? [0, 0];
  const taken = new Set(route.legs.map((leg) => pathOf(leg.points)));

  return (
    <svg className="rt-rails" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMinYMin meet" aria-hidden="true">
      <defs>
        <pattern id={hatch} width="6" height="6" patternUnits="userSpaceOnUse">
          <path d="M-1 7L7 -1" className="rt-hatch-line" />
        </pattern>
      </defs>
      <path className="rt-track" d={`M${okX} 0V${last?.y ?? 0}`} />
      {boxes.map((_, k) => canFail(k) && <path key={k} className="rt-track" d={pathOf(switchPoints(layout, k))} />)}
      <path className="rt-track" d={`M${errX} ${boxes[1]?.y ?? 0}V${last?.y ?? 0}`} />
      <path className="rt-track" d={pathOf(exit)} />
      {right.map((leg) => {
        const d = pathOf(leg.points);
        return taken.has(d) ? null : <path key={d} className="rt-right" d={d} />;
      })}
      {route.legs.map((leg, k) => (
        <path key={k} className={`rt-leg is-${leg.track}`} data-leg={k} d={pathOf(leg.points)} pathLength={1} />
      ))}
      <circle className="rt-token" data-token r={compact ? 4.5 : 5} cx={end[0]} cy={end[1]} />
      {steps.map((step, k) => {
        const box = boxes[k];
        return (
          box && (
            <Call
              key={step.part}
              step={step}
              box={box}
              layout={layout}
              at={(route.shown[k] ?? 0) - (step.ran ? 0 : 80)}
              focus={focus === step.part}
              hatch={hatch}
              onPart={onPart}
            />
          )
        );
      })}
      {compact && (
        <text className="rt-value is-ok" x={okX + 14} y={start / 2 + font * 0.3} fontSize={font}>
          {wrap(input, charsIn((narrow ? width : errX - 34) - okX - 18, font), 1)[0]}
        </text>
      )}
      <text className="rt-lane is-name" x={errX - 20} y={(first ? middle(first) : 0) - 7} textAnchor="end">
        Err
      </text>
      {!compact && (
        <text className="rt-lane is-name" x={okX + 14} y={11}>
          Ok
        </text>
      )}
      {!narrow &&
        steps.map((step, k) => {
          const box = boxes[k];
          const kind = KINDS[step.part];
          return (
            box &&
            kind &&
            step.ran &&
            !step.kindless && (
              <text key={step.part} className="rt-lane" x={errX + 14} y={middle(box) + 4}>
                {kind}
              </text>
            )
          );
        })}
      {steps.slice(0, 3).map((step, k) => (
        <Value key={step.part} step={step} index={k} at={route.shown[k] ?? 0} layout={layout} />
      ))}
      {outcome && <Outcome step={outcome} at={route.end - 40} layout={layout} />}
      {outcome?.to === "throw" && (
        <g data-t={route.end - 40}>
          <Cross x={end[0]} y={end[1]} />
        </g>
      )}
    </svg>
  );
}
