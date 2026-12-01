import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import type { Frame, Layout, SpanView } from "./simulate.ts";
import type { Mark, Outcome } from "./recorder.ts";
import "./tape.css";

export interface LaneSpec {
  readonly id: string;
  readonly label: ReactNode;
  readonly detail?: ReactNode;
  readonly marks?: boolean;
}

export interface TimelineProps {
  readonly frame: Frame;
  readonly duration: number;
  readonly end: number;
  readonly lanes: readonly LaneSpec[];
  readonly layout?: Layout;
  readonly label: string;
  readonly focus?: string | null;
  readonly compact?: boolean;
  readonly playing?: boolean;
  readonly onFocus?: (part: string | null) => void;
  readonly onSeek: (t: number) => void;
  readonly onScrub?: () => void;
}

const FINE_STEP = 100;
const COARSE_STEP = 1000;
const TOUCH_SLOP = 6;
const SPEAK_DELAY = 400;
const RECENT = 600;

const ENDINGS: Record<Outcome, string> = {
  ok: "finished",
  aborted: "was aborted",
  dropped: "was dropped",
  stale: "finished stale",
  failed: "failed",
};

interface Press {
  readonly id: number;
  readonly x: number;
  readonly y: number;
}

const pct = (value: number, duration: number) => `${(Math.max(0, value) / duration) * 100}%`;

function seconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} s`;
}

const TICK_STEPS = [1000, 2000, 5000, 10000];
const TICK_MIN_PX = 34;

function ticks(duration: number, width: number): number[] {
  const step = TICK_STEPS.find((ms) => (ms / duration) * width >= TICK_MIN_PX) ?? TICK_STEPS[TICK_STEPS.length - 1];
  const out: number[] = [];
  for (let at = 0; at <= duration; at += step) out.push(at);
  return out;
}

function name(span: SpanView): string {
  return span.label === span.lane ? span.label : `${span.lane} ${span.label}`;
}

function describe(frame: Frame): string {
  const running = frame.spans
    .filter((span) => span.phase === "running")
    .map((span) => (span.cut === null ? name(span) : `${name(span)}, cancelled but still running`));
  const ended = frame.spans.filter((span) => span.end !== null && span.outcome !== null);
  const latest = Math.max(...ended.map((span) => span.end ?? 0));
  const recent = ended
    .filter((span) => (span.end ?? 0) >= latest - RECENT)
    .map((span) => `${name(span)} ${span.outcome ? ENDINGS[span.outcome] : "ended"}`);
  return [
    `At ${seconds(frame.t)}.`,
    running.length > 0 ? `Running: ${running.join("; ")}.` : "Nothing running.",
    recent.length > 0 ? `Just ended: ${recent.join("; ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function box(from: number, to: number, duration: number): CSSProperties {
  return { left: pct(from, duration), width: pct(Math.max(0, to - from), duration) };
}

interface SpanBarProps {
  readonly span: SpanView;
  readonly t: number;
  readonly duration: number;
  readonly focus: string | null;
  readonly row: number;
}

function SpanBar({ span, t, duration, focus, row }: SpanBarProps) {
  const stop = span.end ?? t;
  const runFrom = span.start;
  const cutAt = span.cut;
  const solidTo = runFrom === null ? null : cutAt === null ? stop : Math.max(runFrom, Math.min(cutAt, stop));
  const zombieFrom = runFrom === null || cutAt === null ? null : Math.max(cutAt, runFrom);
  const live = span.phase === "running" && cutAt === null;
  const classes = [
    "tape-span",
    `is-${span.phase}`,
    span.outcome ? `is-${span.outcome}` : "",
    live ? "is-live" : "",
    cutAt !== null ? "is-cut" : "",
    focus && span.tags.includes(focus) ? "is-focus" : "",
  ];

  return (
    <div className={classes.filter(Boolean).join(" ")} data-id={span.id} style={{ "--row": row } as CSSProperties}>
      <span className="tape-trigger" style={{ left: pct(span.at, duration) }} />
      {(runFrom ?? stop) > span.at && <span className="tape-wait" style={box(span.at, runFrom ?? stop, duration)} />}
      {runFrom !== null && solidTo !== null && solidTo > runFrom && (
        <span className="tape-run" style={box(runFrom, solidTo, duration)}>
          <span className="tape-run-label">{span.label}</span>
        </span>
      )}
      {zombieFrom !== null && stop > zombieFrom && <span className="tape-zombie" style={box(zombieFrom, stop, duration)} />}
      {cutAt !== null && runFrom !== null && <span className="tape-cut" style={{ left: pct(Math.max(cutAt, runFrom), duration) }} />}
      {span.end !== null && span.outcome !== "dropped" && span.outcome !== "aborted" && (
        <span className="tape-cap" style={{ left: pct(span.end, duration) }} />
      )}
    </div>
  );
}

function MarkTick({ mark, duration }: { mark: Mark; duration: number }) {
  return <span className={`tape-mark is-${mark.kind}`} style={{ left: pct(mark.at, duration) }} title={mark.label} />;
}

export function Timeline({
  frame,
  duration,
  end,
  lanes,
  layout,
  label,
  focus = null,
  compact = false,
  playing = false,
  onFocus,
  onSeek,
  onScrub,
}: TimelineProps) {
  const area = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const press = useRef<Press | null>(null);
  const [width, setWidth] = useState(480);
  const [spoken, setSpoken] = useState("");
  const summary = describe(frame);

  useEffect(() => {
    const node = area.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (playing) return;
    const timer = window.setTimeout(() => setSpoken(summary), SPEAK_DELAY);
    return () => window.clearTimeout(timer);
  }, [playing, summary]);

  const laneFocus = lanes.some((lane) => lane.id === focus);
  const spanFocus = focus !== null && frame.spans.some((span) => span.tags.includes(focus));

  const timeAt = (clientX: number) => {
    const rect = area.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return frame.t;
    return ((clientX - rect.left) / rect.width) * duration;
  };

  const begin = (event: PointerEvent<HTMLDivElement>) => {
    dragging.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    onScrub?.();
    onSeek(timeAt(event.clientX));
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if (!(event.target instanceof Element) || !event.target.closest(".tape-track, .tape-ruler")) return;
    if (event.pointerType === "touch") {
      press.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
      return;
    }
    begin(event);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const pending = press.current;
    if (pending?.id === event.pointerId) {
      const dx = Math.abs(event.clientX - pending.x);
      const dy = Math.abs(event.clientY - pending.y);
      if (dx <= TOUCH_SLOP && dy <= TOUCH_SLOP) return;
      press.current = null;
      if (dx > dy) begin(event);
      return;
    }
    if (dragging.current) onSeek(timeAt(event.clientX));
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    press.current = null;
    dragging.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? COARSE_STEP : FINE_STEP;
    const moves: Record<string, number> = {
      ArrowLeft: frame.t - step,
      ArrowDown: frame.t - step,
      ArrowRight: frame.t + step,
      ArrowUp: frame.t + step,
      PageDown: frame.t - COARSE_STEP,
      PageUp: frame.t + COARSE_STEP,
      Home: 0,
      End: end,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    onScrub?.();
    onSeek(moves[event.key]);
  };

  const classes = [
    "tape",
    compact ? "is-compact" : "",
    laneFocus ? "has-lane-focus" : "",
    spanFocus && !laneFocus ? "has-span-focus" : "",
  ];

  return (
    <div
      className={classes.filter(Boolean).join(" ")}
      data-focus={focus ?? undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      {lanes.map((lane) => {
        const spans = frame.spans.filter((span) => span.lane === lane.id);
        const marks = frame.marks.filter((mark) => mark.lane === lane.id);
        return (
          <div
            key={lane.id}
            className={`tape-lane${lane.marks ? " is-marks" : ""}${focus === lane.id ? " is-focus" : ""}`}
            data-lane={lane.id}
            onPointerEnter={(event) => {
              if (event.pointerType !== "touch") onFocus?.(lane.marks ? null : lane.id);
            }}
            onPointerLeave={(event) => {
              if (event.pointerType !== "touch") onFocus?.(null);
            }}
          >
            <span className="tape-label">{lane.label}</span>
            <div className="tape-track" style={{ "--rows": layout?.counts.get(lane.id) ?? 1 } as CSSProperties}>
              {marks.map((mark) => (
                <MarkTick key={mark.id} mark={mark} duration={duration} />
              ))}
              {spans.map((span) => (
                <SpanBar
                  key={span.id}
                  span={span}
                  t={frame.t}
                  duration={duration}
                  focus={focus}
                  row={layout?.rows.get(span.id) ?? 0}
                />
              ))}
            </div>
            {lane.detail !== undefined && <div className="tape-detail">{lane.detail}</div>}
          </div>
        );
      })}
      <div className="tape-axis">
        <span className="tape-label" />
        <div
          className="tape-ruler"
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={Math.round(end)}
          aria-valuenow={Math.round(frame.t)}
          aria-valuetext={seconds(frame.t)}
          onKeyDown={onKeyDown}
        >
          {ticks(duration, width).map((at) => (
            <span key={at} className="tape-tick" style={{ left: pct(at, duration) }}>
              {at === 0 ? "0" : `${at / 1000}s`}
            </span>
          ))}
          <span className="tape-handle" style={{ left: pct(frame.t, duration) }} />
        </div>
        {compact && <span className="tape-spacer" />}
      </div>
      <div className="tape-overlay" aria-hidden="true">
        <span className="tape-label" />
        <div className="tape-overlay-track" ref={area}>
          <span className="tape-cursor" style={{ left: pct(frame.t, duration) }} />
        </div>
        {compact && <span className="tape-spacer" />}
      </div>
      <p className="visually-hidden" aria-live="polite">
        {spoken}
      </p>
    </div>
  );
}

export { seconds as formatSeconds };
