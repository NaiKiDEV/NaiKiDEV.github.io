import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useReducedMotion } from "../../../figures/kit/tape/useTape.ts";
import { Condition } from "../../kit/Conditions.tsx";
import { createPlayback, usePlaybackState } from "../../kit/playback.ts";
import { reveal, sheet, useCanvas, type Surface } from "../../kit/useCanvas.ts";
import { useSeen } from "../../kit/useSeen.ts";
import { RUN_MS } from "../model/constants.ts";
import type { OptionId } from "../model/run.ts";
import { OPTIONS } from "../options.ts";
import { NETWORKS, PATHS } from "./choices.ts";
import { depthWithin, hasProxy } from "./lane.ts";
import { drawLane, drawRails, type Field } from "./lane-view.ts";
import { ACCENT, OPTION_COLOR } from "./palette.ts";
import { pickStart, spanFor } from "./pick.ts";
import { setCondition, useBench } from "./store.ts";
import { useNarrow } from "./useNarrow.ts";
import { drawGround, drawScene, drawTravellers, legsOf, type Scene } from "./zoom-view.ts";
import "../../kit/tradeoff-kit.css";
import "./bench.css";
import "./zoom.css";

const GUTTER = 52;
const PLAY_MS = 6_000;
const SERVER = 73.5;
const PROXY = 124.5;
const CLIENT = 164.5;
const BOTTOM = 198;
const INSET = 4;

const REQUEST: Readonly<Record<OptionId, string>> = { short: "GET", long: "GET", sse: "GET, stream", ws: "GET, upgrade" };

const seconds = (ms: number) => (ms / 1000).toFixed(ms % 1000 === 0 ? 0 : 1);

interface Sheets {
  readonly key: string;
  readonly base: HTMLCanvasElement;
  readonly run: HTMLCanvasElement;
}

export default function Zoom({ id }: { readonly id: OptionId }) {
  const root = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const strip = useRef<HTMLCanvasElement>(null);
  const sheets = useRef<Sheets | null>(null);
  const whole = useRef<{ key: string; image: HTMLCanvasElement } | null>(null);
  const grabbed = useRef<number | null>(null);
  const { conditions, run, lanes, shown } = useBench();
  const narrow = useNarrow();
  const reduced = useReducedMotion();
  const span = spanFor(shown.rate, narrow);
  const spanRef = useRef(span);
  spanRef.current = span;
  const [playback] = useState(() => createPlayback(() => spanRef.current, () => spanRef.current / PLAY_MS));
  const phase = usePlaybackState(playback);
  const [moved, setMoved] = useState<{ key: string; start: number } | null>(null);
  const color = OPTION_COLOR[id];
  const name = OPTIONS.find((o) => o.id === id)?.name ?? "";

  const full = useMemo<Scene | null>(() => (run && lanes ? { trace: run.traces[id], plan: run.plan, lane: lanes[id], request: REQUEST[id] } : null), [run, lanes, id]);
  const legs = useMemo(() => (full ? legsOf(full) : []), [full]);
  const picked = useMemo(() => (full ? pickStart(full.trace, full.lane, full.plan, span) : 0), [full, span]);
  const key = `${run?.key}:${span}`;
  const start = moved?.key === key ? moved.start : picked;
  const scene = useMemo<Scene | null>(() => full && { ...full, lane: { ...full.lane, depth: depthWithin(full.lane, start, start + span) } }, [full, start, span]);
  const proxied = hasProxy(shown.path);

  useEffect(() => {
    playback.finish();
  }, [playback, key]);

  useSeen(
    root,
    0.6,
    () => {
      if (!reduced) playback.start();
    },
    playback.inView,
  );

  const field = (width: number): Field => ({
    x0: GUTTER,
    width: width - GUTTER - INSET,
    from: start,
    to: start + span,
    server: SERVER,
    proxy: proxied ? PROXY : null,
    client: CLIENT,
    pile: SERVER - 13,
    land: BOTTOM - CLIENT - 8,
    color,
  });

  const paint = (surface: Surface) => {
    const { ctx, width, height, ratio } = surface;
    const f = field(width);
    ctx.clearRect(0, 0, width, height);
    if (!scene) return;
    const now = `${key}:${start}:${width}:${ratio}:${document.fonts.status}`;
    if (sheets.current?.key !== now) {
      sheets.current = {
        key: now,
        base: sheet(surface, ({ ctx: base }) => drawGround(base, f, scene, BOTTOM)),
        run: sheet(surface, ({ ctx: image }) => drawScene(image, f, scene, BOTTOM)),
      };
    }
    ctx.drawImage(sheets.current.base, 0, 0, width, height);
    const share = playback.t / span;
    const x = f.x0 + share * f.width;
    reveal(surface, sheets.current.run, playback.ended ? width : x);
    if (playback.ended) return;
    drawTravellers(ctx, f, scene, legs, start + playback.t);
    ctx.fillStyle = ACCENT;
    ctx.fillRect(x - 0.5, 0, 1, BOTTOM);
  };

  const paintStrip = (surface: Surface) => {
    const { ctx, width, height, ratio } = surface;
    ctx.clearRect(0, 0, width, height);
    if (!full) return;
    const f: Field = { x0: GUTTER, width: width - GUTTER - INSET, from: 0, to: RUN_MS, server: 20.5, proxy: null, client: 34.5, pile: 17, land: 7, color };
    const now = `${run?.key}:${width}:${ratio}`;
    if (whole.current?.key !== now) {
      whole.current = {
        key: now,
        image: sheet(surface, ({ ctx: image }) => {
          drawRails(image, f);
          drawLane(image, f, full.lane);
        }),
      };
    }
    const left = f.x0 + (start / RUN_MS) * f.width;
    const w = Math.max(6, (span / RUN_MS) * f.width);
    ctx.globalAlpha = 0.5;
    ctx.drawImage(whole.current.image, 0, 0, width, height);
    ctx.globalAlpha = 1;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, 0, w, height);
    ctx.clip();
    ctx.clearRect(left, 0, w, height);
    ctx.fillStyle = "rgb(255 178 62 / 0.08)";
    ctx.fillRect(left, 0, w, height);
    ctx.drawImage(whole.current.image, 0, 0, width, height);
    ctx.restore();
    ctx.strokeStyle = ACCENT;
    ctx.lineWidth = 1.25;
    ctx.strokeRect(left, 0.75, w, height - 1.5);
  };

  const redraw = useCanvas(canvas, paint);
  useCanvas(strip, paintStrip);
  useEffect(() => playback.onFrame(() => redraw.current()), [playback, redraw]);

  const moveTo = (next: number) => {
    playback.finish();
    setMoved({ key, start: Math.max(0, Math.min(RUN_MS - span, Math.round(next / 100) * 100)) });
  };

  const timeAt = (clientX: number): number => {
    const rect = strip.current?.getBoundingClientRect();
    return rect ? ((clientX - rect.left - GUTTER) / (rect.width - GUTTER - INSET)) * RUN_MS : 0;
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const t = timeAt(event.clientX);
    const inside = t >= start && t <= start + span;
    grabbed.current = inside ? t - start : span / 2;
    event.currentTarget.setPointerCapture(event.pointerId);
    if (!inside) moveTo(t - span / 2);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (grabbed.current !== null) moveTo(timeAt(event.clientX) - grabbed.current);
  };

  const onPointerUp = () => {
    grabbed.current = null;
  };

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const by: Record<string, number> = { ArrowRight: span / 6, ArrowLeft: -span / 6, PageUp: span, PageDown: -span };
    const next = event.key === "Home" ? 0 : event.key === "End" ? RUN_MS - span : by[event.key] === undefined ? null : start + by[event.key];
    if (next === null) return;
    event.preventDefault();
    moveTo(next);
  };

  const inside = (t: number | null) => t !== null && t >= start && t <= start + span;
  const range = `${seconds(start)} to ${seconds(start + span)} seconds`;
  const label = scene
    ? `${name}, ${range}: ${scene.trace.wires.filter((w) => inside(w.start)).length} requests started, ${scene.trace.delivered.filter(inside).length} changes landed, ${scene.lane.crosses.filter((c) => inside(c.at)).length} dropped`
    : name;

  return (
    <div className="lu-zoom" ref={root}>
      <div className="lu-zoom-top">
        <Condition label="Network" choices={NETWORKS} value={conditions.network} onChange={(v) => setCondition("network", v)} />
        <Condition label="In between" choices={PATHS} value={conditions.path} onChange={(v) => setCondition("path", v)} />
        <button type="button" className="tk-button" onClick={playback.toggle}>
          {phase === "playing" ? "Pause" : phase === "ended" ? "Replay" : "Play"}
        </button>
      </div>
      <canvas className="lu-zoom-view" ref={canvas} role="img" aria-label={label} />
      <div
        className="lu-strip"
        role="slider"
        tabIndex={0}
        aria-label={`${name}, part of the run shown`}
        aria-valuemin={0}
        aria-valuemax={(RUN_MS - span) / 1000}
        aria-valuenow={Math.round(start / 1000)}
        aria-valuetext={range}
        onKeyDown={onKey}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <canvas ref={strip} aria-hidden="true" />
      </div>
    </div>
  );
}
