import { memo, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { RUN_MS } from "../model/constants.ts";
import type { Outcome, Trace } from "../model/log.ts";
import type { Plan } from "../model/plan.ts";
import type { Run } from "../model/run.ts";
import { OPTIONS } from "../options.ts";

const LANE_H = 52;
const FAN_TOP = 3;
const FAN_END = 33;
const WIRE_Y = 42;
const SERVER_H = 20;
const TICKS_S = [0, 30, 60, 90, 120, 150];
const KEY_STEP_MS: Record<string, number> = { ArrowRight: 5_000, ArrowLeft: -5_000, PageUp: 30_000, PageDown: -30_000 };

const r = (n: number) => Math.round(n * 10) / 10;

function cap(outcome: Outcome | null, x: number): { kind: "data" | "soft" | "drop" | null; d: string } {
  if (outcome === null) return { kind: null, d: "" };
  if (outcome === "data") return { kind: "data", d: `M${r(x - 1.5)} ${WIRE_Y - 1.5}h3v3h-3z` };
  if (outcome === "empty" || outcome === "closed") return { kind: "soft", d: `M${r(x)} ${WIRE_Y - 3}v6` };
  return { kind: "drop", d: `M${r(x - 2.5)} ${WIRE_Y - 2.5}l5 5m0 -5l-5 5` };
}

interface LaneProps {
  readonly trace: Trace;
  readonly plan: Plan;
  readonly width: number;
}

const Lane = memo(function Lane({ trace, plan, width }: LaneProps) {
  const x = (t: number) => (t / RUN_MS) * width;
  const paths = { fans: "", missed: "", requests: "", streams: "", data: "", soft: "", drop: "" };
  for (const { at, change } of plan.changes) {
    const delivered = trace.delivered[change.id];
    if (delivered === null) paths.missed += `M${r(x(at))} ${FAN_TOP}v9`;
    else paths.fans += `M${r(x(at))} ${FAN_TOP}L${r(x(delivered))} ${FAN_END}`;
  }
  for (const wire of trace.wires) {
    const start = x(wire.start);
    const end = Math.max(x(wire.end ?? RUN_MS), start + 0.6);
    const line = `M${r(start)} ${WIRE_Y}H${r(end)}`;
    if (wire.kind === "stream") paths.streams += line;
    else paths.requests += line;
    const mark = cap(wire.outcome, end);
    if (mark.kind) paths[mark.kind] += mark.d;
  }
  return (
    <svg className="lu-svg" width={width} height={LANE_H} viewBox={`0 0 ${width} ${LANE_H}`} aria-hidden="true">
      <line className="lu-base" x1="0" x2={width} y1={WIRE_Y} y2={WIRE_Y} />
      <path className="lu-fans" d={paths.fans} />
      <path className="lu-requests" d={paths.requests} />
      <path className="lu-streams" d={paths.streams} />
      <path className="lu-cap-data" d={paths.data} />
      <path className="lu-cap-soft" d={paths.soft} />
      <path className="lu-missed" d={paths.missed} />
      <path className="lu-cap-drop" d={paths.drop} />
    </svg>
  );
});

const ServerLane = memo(function ServerLane({ plan, width }: { readonly plan: Plan; readonly width: number }) {
  const d = plan.changes.map(({ at }) => `M${r((at / RUN_MS) * width)} 5v11`).join("");
  return (
    <svg className="lu-svg" width={width} height={SERVER_H} viewBox={`0 0 ${width} ${SERVER_H}`} aria-hidden="true">
      <path className="lu-changes" d={d} />
    </svg>
  );
});

export interface PlotProps {
  readonly run: Run | null;
  readonly t: number;
  readonly onSeek: (t: number) => void;
}

const pct = (t: number) => `${(t / RUN_MS) * 100}%`;

export function Plot({ run, t, onSeek }: PlotProps) {
  const track = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const dragging = useRef(false);

  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWidth(Math.round(el.getBoundingClientRect().width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const seekAt = (clientX: number) => {
    const rect = track.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    onSeek(Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) * RUN_MS);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const rect = track.current?.getBoundingClientRect();
    if (event.button !== 0 || !rect || event.clientX < rect.left - 4 || event.clientX > rect.right + 4) return;
    dragging.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    seekAt(event.clientX);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (dragging.current) seekAt(event.clientX);
  };

  const onPointerUp = () => {
    dragging.current = false;
  };

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = KEY_STEP_MS[event.key];
    const next = event.key === "Home" ? 0 : event.key === "End" ? RUN_MS : step === undefined ? null : t + step;
    if (next === null) return;
    event.preventDefault();
    onSeek(next);
  };

  const style = { "--p": t / RUN_MS } as CSSProperties;
  const seconds = Math.round(t / 1000);

  return (
    <div
      className="lu-plot"
      style={style}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <div className="lu-row is-server">
        <span className="lu-name">changes</span>
        <div className="lu-track" ref={track}>
          {run && width > 0 && <ServerLane plan={run.plan} width={width} />}
        </div>
      </div>
      {OPTIONS.map((option) => (
        <div className="lu-row" data-option={option.id} key={option.id}>
          <span className="lu-name">{option.name}</span>
          <div className="lu-track">
            <div className="lu-reveal">{run && width > 0 && <Lane trace={run.traces[option.id]} plan={run.plan} width={width} />}</div>
          </div>
        </div>
      ))}
      <div className="lu-over" aria-hidden="true">
        <div className="lu-over-track">
          {run?.plan.outages.map((outage) => (
            <span className="lu-band is-offline" key={outage.start} style={{ left: pct(outage.start), width: pct(outage.end - outage.start) }}>
              <span>offline</span>
            </span>
          ))}
          {run?.plan.hidden && (
            <span className="lu-band is-hidden" style={{ left: pct(run.plan.hidden.start), width: pct(run.plan.hidden.end - run.plan.hidden.start) }}>
              <span>tab hidden</span>
            </span>
          )}
          <span className="lu-head" style={{ left: pct(t) }} />
        </div>
      </div>
      <div className="lu-row is-axis">
        <span className="lu-name" />
        <div
          className="lu-ruler"
          role="slider"
          tabIndex={0}
          aria-label="Time"
          aria-valuemin={0}
          aria-valuemax={RUN_MS / 1000}
          aria-valuenow={seconds}
          aria-valuetext={`${seconds} seconds`}
          onKeyDown={onKey}
        >
          {TICKS_S.map((s) => (
            <span className="lu-tick" key={s} style={{ left: pct(s * 1000) }}>
              {s === 0 ? "0" : `${s} s`}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
