import { useEffect, useMemo, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { usePlaybackTime, type Playback } from "../../kit/playback.ts";
import { reveal, sheet, useCanvas, type Surface } from "../../kit/useCanvas.ts";
import { RUN_MS } from "../model/constants.ts";
import type { OptionId } from "../model/run.ts";
import { OPTIONS } from "../options.ts";
import { hasProxy, waitingAt } from "./lane.ts";
import { drawLane, drawPeak, drawRails, drawRiders, type Field } from "./lane-view.ts";
import { ACCENT, OPTION_COLOR } from "./palette.ts";
import type { BenchState } from "./store.ts";
import { useNarrow } from "./useNarrow.ts";

const TICKS_S = [0, 30, 60, 90, 120, 150];
const KEY_STEP_MS: Record<string, number> = { ArrowRight: 5_000, ArrowLeft: -5_000, PageUp: 30_000, PageDown: -30_000 };
const HEAD_H = 26;
const INSET = 4;

interface Shape {
  readonly name: number;
  readonly lane: number;
  readonly server: number;
  readonly proxy: number;
  readonly client: number;
}

const WIDE: Shape = { name: 0, lane: 113, server: 50, proxy: 77, client: 96 };
const NARROW: Shape = { name: 22, lane: 106, server: 44, proxy: 71, client: 90 };

function fields(shape: Shape, width: number, proxied: boolean): readonly (Field & { readonly id: OptionId })[] {
  return OPTIONS.map(({ id }, index) => {
    const top = HEAD_H + index * (shape.name + shape.lane) + shape.name;
    return {
      id,
      x0: INSET,
      width: width - INSET * 2,
      from: 0,
      to: RUN_MS,
      server: top + shape.server + 0.5,
      proxy: proxied ? top + shape.proxy + 0.5 : null,
      client: top + shape.client + 0.5,
      pile: shape.server - 18,
      land: shape.lane - shape.client - 5,
      color: OPTION_COLOR[id],
    };
  });
}

export interface PlotProps {
  readonly state: BenchState;
  readonly playback: Playback;
}

const vars = (prefix: string, shape: Shape) => Object.fromEntries(Object.entries(shape).map(([name, value]) => [`--${prefix}-${name}`, `${value}px`]));

const PLOT_STYLE = { "--head-h": `${HEAD_H}px`, ...vars("wide", WIDE), ...vars("narrow", NARROW) } as CSSProperties;

const pct = (t: number) => `${(t / RUN_MS) * 100}%`;

interface Sheets {
  readonly key: string;
  readonly base: HTMLCanvasElement;
  readonly run: HTMLCanvasElement;
}

function Waiting({ state, playback, id }: PlotProps & { readonly id: OptionId }) {
  const t = usePlaybackTime(playback, 1_000);
  const count = state.run && state.lanes ? waitingAt(state.lanes[id], state.run.plan, t) : 0;
  return (
    <span className="lu-waiting">
      <span>{count}</span> waiting
    </span>
  );
}

function Ruler({ playback }: { readonly playback: Playback }) {
  const t = usePlaybackTime(playback, 1_000);
  const seconds = Math.round(t / 1000);

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = KEY_STEP_MS[event.key];
    const next = event.key === "Home" ? 0 : event.key === "End" ? RUN_MS : step === undefined ? null : playback.t + step;
    if (next === null) return;
    event.preventDefault();
    playback.seek(next);
  };

  return (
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
  );
}

function summary({ run, lanes }: BenchState): string {
  if (!run || !lanes) return "Every change and connection over 150 seconds, one lane per option";
  const parts = OPTIONS.map(({ id, name }) => {
    const landed = lanes[id].arrivals.length;
    return `${name}: ${landed} of ${run.plan.changes.length} changes arrived, ${run.traces[id].wires.length} connections or requests, ${lanes[id].crosses.length} dropped`;
  });
  return `150 seconds, one lane per option. ${parts.join(". ")}`;
}

export function Plot({ state, playback }: PlotProps) {
  const { run, lanes, shown } = state;
  const canvas = useRef<HTMLCanvasElement>(null);
  const sheets = useRef<Sheets | null>(null);
  const dragging = useRef(false);
  const narrow = useNarrow();
  const shape = narrow ? NARROW : WIDE;
  const proxied = hasProxy(shown.path);
  const label = useMemo(() => summary(state), [state]);

  const paint = (surface: Surface) => {
    const { ctx, width, height, ratio } = surface;
    const all = fields(shape, width, proxied);
    const key = `${run?.key}:${width}:${height}:${ratio}:${document.fonts.status}`;
    if (sheets.current?.key !== key) {
      sheets.current = {
        key,
        base: sheet(surface, ({ ctx: base }) => {
          for (const f of all) drawRails(base, f);
        }),
        run: sheet(surface, ({ ctx: full }) => {
          if (lanes) for (const f of all) drawLane(full, f, lanes[f.id]);
        }),
      };
    }
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(sheets.current.base, 0, 0, width, height);
    if (!lanes) return;
    const { t } = playback;
    const x = INSET + (t / RUN_MS) * (width - INSET * 2);
    reveal(surface, sheets.current.run, t >= RUN_MS ? width : x);
    for (const f of all) {
      drawPeak(ctx, f, lanes[f.id], t >= RUN_MS ? width : x);
      drawRiders(ctx, f, lanes[f.id], t);
    }
    ctx.fillStyle = ACCENT;
    ctx.fillRect(x - 0.5, HEAD_H - 8, 1, height - HEAD_H + 8);
    ctx.beginPath();
    ctx.moveTo(x - 4.5, HEAD_H - 14);
    ctx.lineTo(x + 4.5, HEAD_H - 14);
    ctx.lineTo(x, HEAD_H - 7);
    ctx.fill();
  };

  const redraw = useCanvas(canvas, paint);
  useEffect(() => playback.onFrame(() => redraw.current()), [playback, redraw]);

  const seekAt = (clientX: number) => {
    const rect = canvas.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    playback.seek(Math.max(0, Math.min(1, (clientX - rect.left - INSET) / (rect.width - INSET * 2))) * RUN_MS);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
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

  return (
    <div className="lu-plot" style={PLOT_STYLE}>
      <ol className="lu-names">
        {OPTIONS.map(({ id, name }) => (
          <li key={id} data-option={id}>
            <span className="lu-name">{name}</span>
            <Waiting state={state} playback={playback} id={id} />
            <span className="lu-rail is-server">server</span>
            <span className="lu-rail is-proxy" hidden={!proxied}>
              proxy
            </span>
            <span className="lu-rail is-client">client</span>
          </li>
        ))}
      </ol>
      <div className="lu-track" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        <div className="lu-bands" aria-hidden="true" data-floating>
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
        </div>
        <canvas className="lu-canvas" ref={canvas} role="img" aria-label={label} />
      </div>
      <Ruler playback={playback} />
    </div>
  );
}
