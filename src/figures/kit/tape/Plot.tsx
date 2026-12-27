import {
  useEffect,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useHead, useTick, type Head } from "./head.ts";
import { rightOf, seconds, ticksOf, timeAt, xAt, type Scale } from "./scale.ts";
import { SERVER_WIDTH, useSize } from "./useSize.ts";
import "./tape.css";

export interface PlotTape {
  readonly head: Head;
  readonly end: number;
  readonly duration: number;
  readonly playing: boolean;
  pause(): void;
  seek(t: number): void;
}

export interface PlotSize {
  readonly height: number;
  readonly left: number;
  readonly right?: number;
}

export interface PlotView {
  readonly scale: Scale;
  readonly narrow: boolean;
  readonly height: number;
}

export interface PlotProps {
  readonly tape: PlotTape;
  readonly wide: PlotSize;
  readonly narrow: PlotSize;
  readonly label: string;
  readonly name: string;
  readonly describe: (t: number) => string;
  readonly focus?: string | null;
  readonly top?: number;
  readonly interactive?: boolean;
  readonly corner?: ReactNode;
  readonly onTap?: () => boolean;
  readonly children: (view: PlotView) => ReactNode;
}

const FINE_STEP = 100;
const COARSE_STEP = 1000;
const SLOP = 5;
const SPEAK_DELAY = 400;
const EDGE = 6;

export const RULER = 22;

interface Press {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly touch: boolean;
  readonly handled: boolean;
}

function Cursor({ tape, scale, top, height }: { tape: PlotTape; scale: Scale; top: number; height: number }) {
  const line = useRef<SVGGElement>(null);
  const { head, end } = tape;
  const resting = useHead(head, (t) => t >= end);
  useTick(head, (t) => line.current?.setAttribute("transform", `translate(${xAt(scale, t).toFixed(2)} 0)`));
  return (
    <g ref={line} className={`tape-cursor${resting ? " is-resting" : ""}`} aria-hidden="true">
      <line y1={top} y2={height - RULER} />
      <circle cy={height - RULER} r={4.5} />
    </g>
  );
}

function Ruler({ scale, y }: { scale: Scale; y: number }) {
  const right = rightOf(scale);
  return (
    <g className="tape-ruler-marks" aria-hidden="true">
      <line x1={scale.left} x2={right} y1={y} y2={y} />
      {ticksOf(scale).map((at) => {
        const x = xAt(scale, at);
        const anchor = at === 0 ? "start" : x > right - 10 ? "end" : "middle";
        return (
          <g key={at}>
            <line x1={x} x2={x} y1={y} y2={y + 4} />
            <text x={x} y={y + 16} textAnchor={anchor}>
              {at === 0 ? "0" : `${at / 1000}s`}
            </text>
          </g>
        );
      })}
    </g>
  );
}

function Slider({ tape, label }: { tape: PlotTape; label: string }) {
  const { head, end } = tape;
  const now = useHead(head, (t) => Math.round(t / FINE_STEP) * FINE_STEP);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? COARSE_STEP : FINE_STEP;
    const t = head.read();
    const moves: Record<string, number> = {
      ArrowLeft: t - step,
      ArrowDown: t - step,
      ArrowRight: t + step,
      ArrowUp: t + step,
      PageDown: t - COARSE_STEP,
      PageUp: t + COARSE_STEP,
      Home: 0,
      End: end,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    tape.pause();
    tape.seek(moves[event.key]);
  };

  return (
    <div
      className="tape-slider"
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.round(end)}
      aria-valuenow={Math.min(now, Math.round(end))}
      aria-valuetext={seconds(now)}
      onKeyDown={onKeyDown}
    />
  );
}

function useSpoken(head: Head, playing: boolean, describe: (t: number) => string): string {
  const [spoken, setSpoken] = useState("");
  const latest = useRef(describe);
  latest.current = describe;
  const now = useHead(head, (t) => (playing ? -1 : t));

  useEffect(() => {
    if (now < 0) return;
    const timer = window.setTimeout(() => setSpoken(latest.current(now)), SPEAK_DELAY);
    return () => window.clearTimeout(timer);
  }, [now, describe]);

  return spoken;
}

export function Plot(props: PlotProps) {
  const {
    tape,
    wide,
    narrow: slim,
    label,
    name,
    describe,
    focus = null,
    top = 0,
    interactive = false,
    corner,
    onTap,
    children,
  } = props;
  const { head, playing, duration } = tape;
  const area = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);
  const dragging = useRef(false);
  const measured = useSize(area);
  const spoken = useSpoken(head, playing, describe);
  const id = useId();

  const width = measured?.width ?? SERVER_WIDTH;
  const narrow = measured?.narrow ?? false;
  const size = narrow ? slim : wide;
  const scale: Scale = { left: size.left, width: Math.max(1, width - size.left - (size.right ?? EDGE)), duration };

  const seekTo = (clientX: number) => {
    const rect = area.current?.getBoundingClientRect();
    if (rect) tape.seek(timeAt(scale, clientX - rect.left));
  };

  const begin = (event: PointerEvent<HTMLDivElement>) => {
    dragging.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    tape.pause();
    seekTo(event.clientX);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !(event.target instanceof Element) || event.target.closest('button, [role="button"]'))
      return;
    const touch = event.pointerType === "touch";
    const handled = !event.target.closest(".tape-slider") && Boolean(onTap);
    press.current = { id: event.pointerId, x: event.clientX, y: event.clientY, touch, handled };
    if (!touch && !handled) begin(event);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = press.current;
    if (dragging.current) {
      seekTo(event.clientX);
      return;
    }
    if (!start || start.id !== event.pointerId) return;
    const dx = Math.abs(event.clientX - start.x);
    const dy = Math.abs(event.clientY - start.y);
    if (dx <= SLOP && dy <= SLOP) return;
    if (dx > dy || !start.touch) begin(event);
    else press.current = null;
  };

  const release = (event: PointerEvent<HTMLDivElement>) => {
    const start = press.current;
    press.current = null;
    if (!dragging.current && start && event.type === "pointerup") {
      const handled = start.handled && onTap?.();
      if (!handled) {
        tape.pause();
        seekTo(event.clientX);
      }
    }
    dragging.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const sizes = {
    "--wide-h": `${wide.height}px`,
    "--wide-left": `${wide.left}px`,
    "--wide-right": `${wide.right ?? EDGE}px`,
    "--narrow-h": `${slim.height}px`,
    "--narrow-left": `${slim.left}px`,
    "--narrow-right": `${slim.right ?? EDGE}px`,
  } as CSSProperties;

  return (
    <div
      ref={area}
      className="tape tape-sized"
      data-focus={focus ?? undefined}
      style={sizes}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={release}
      onPointerCancel={release}
    >
      <svg
        className="tape-svg"
        width="100%"
        height="100%"
        viewBox={measured === null ? `0 0 ${SERVER_WIDTH} ${size.height}` : undefined}
        role={interactive ? "group" : "img"}
        aria-label={name}
        aria-describedby={id}
      >
        {children({ scale, narrow, height: size.height })}
        <Ruler scale={scale} y={size.height - RULER} />
        <Cursor tape={tape} scale={scale} top={top} height={size.height} />
      </svg>
      <Slider tape={tape} label={label} />
      {corner && (
        <div className="tape-corner" style={{ width: Math.max(0, scale.left - 4) }}>
          {corner}
        </div>
      )}
      <p id={id} className="visually-hidden" aria-live="polite">
        {spoken}
      </p>
    </div>
  );
}
