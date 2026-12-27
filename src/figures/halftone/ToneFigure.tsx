import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useFocus } from "../kit/flags";
import { dotSize, toLinear, type Shape } from "./halftone.ts";
import type { Mistake } from "./mistakes.ts";
import { CELL, changed, frameFor, presetFor, type Settings } from "./tone.ts";
import { createToneView, type ToneView } from "./tone-view.ts";
import { onceSeen } from "./tween.ts";
import { FIGURE, percent, points, prefersStill, useMistake } from "./ui.ts";
import "../figures.css";
import "./halftone.css";

interface ToneFigureProps {
  compact?: boolean;
}

interface State {
  readonly settings: Settings;
  readonly mistake: Mistake | null;
}

const START: State = { settings: { tone: 0.62, shape: "circle", degrees: 30 }, mistake: null };
const SHAPES: readonly Shape[] = ["circle", "diamond", "square"];
const ARROWS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
const WRONG = 0.03;
const SEEN = 0.35;

function stepIndex(key: string, index: number, count: number): number | null {
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  const step = ARROWS[key];
  return step === undefined ? null : (index + step + count) % count;
}

export default function ToneFigure({ compact = false }: ToneFigureProps) {
  const [{ settings, mistake }, setState] = useState(START);
  const [drawn, setDrawn] = useState(0);
  const flagged = useMistake();
  const focus = useFocus(FIGURE);
  const figureRef = useRef<HTMLElement>(null);
  const stageRef = useRef<HTMLCanvasElement>(null);
  const plotRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<ToneView | null>(null);
  const kept = useRef<Partial<Settings>>({});
  const asked = toLinear(settings.tone);
  const off = drawn - asked;
  const size = dotSize(asked, CELL, settings.shape) * frameFor(settings, mistake, 0).ratio;

  useEffect(() => {
    const figure = figureRef.current;
    const stage = stageRef.current;
    const plot = plotRef.current;
    if (!figure || !stage || !plot) return;
    const view = createToneView({ stage, plot, still: prefersStill, onDrawn: setDrawn });
    viewRef.current = view;
    const observer = new ResizeObserver(() => view.resize());
    observer.observe(stage);
    observer.observe(plot);
    const forget = onceSeen(figure, SEEN, () => view.reveal());
    return () => {
      forget();
      observer.disconnect();
      view.dispose();
      viewRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (flagged === mistake) return;
    const own = { ...settings, ...kept.current };
    const next = flagged ? presetFor(flagged, own) : own;
    kept.current = changed(own, next);
    setState({ settings: next, mistake: flagged });
  }, [flagged]);

  useEffect(() => {
    viewRef.current?.update({ settings, mistake, focus });
  }, [settings, mistake, focus]);

  const choose = (change: Partial<Settings>) => {
    const { tone, shape, degrees } = kept.current;
    kept.current = {
      ...(tone === undefined || change.tone !== undefined ? {} : { tone }),
      ...(shape === undefined || change.shape !== undefined ? {} : { shape }),
      ...(degrees === undefined || change.degrees !== undefined ? {} : { degrees }),
    };
    setState((current) => ({ ...current, settings: { ...current.settings, ...change } }));
  };

  const onShapeKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = stepIndex(event.key, index, SHAPES.length);
    if (next === null) return;
    event.preventDefault();
    choose({ shape: SHAPES[next] });
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };

  return (
    <figure ref={figureRef} className={`fig ht${compact ? " is-compact" : ""}`}>
      <canvas
        ref={stageRef}
        className="ht-stage"
        role="img"
        aria-label={`A flat tone of ${percent(asked)} beside its halftone, with one ${settings.shape} dot enlarged`}
      />
      <dl className="ht-reads">
        <div>
          <dt>asked</dt>
          <dd>{percent(asked)}</dd>
        </div>
        <div>
          <dt>drawn</dt>
          <dd>
            <output>{percent(drawn)}</output>
          </dd>
        </div>
        <div className={`is-gap${Math.abs(off) > WRONG ? " is-off" : ""}`}>
          <dt>off by</dt>
          <dd>{points(off)}</dd>
        </div>
        <div className="is-size">
          <dt>s</dt>
          <dd>{size.toFixed(2)} px</dd>
        </div>
      </dl>
      <canvas ref={plotRef} className="ht-plot" role="img" aria-label="Drawn coverage against asked coverage, from 0 to 100%" />

      <div className="ht-controls">
        <label className="ht-range">
          <span>tone</span>
          <input type="range" min="0" max="1" step="0.005" value={settings.tone} onChange={(e) => choose({ tone: Number(e.target.value) })} />
        </label>
        <label className="ht-range">
          <span>angle</span>
          <input type="range" min="0" max="90" step="1" value={settings.degrees} onChange={(e) => choose({ degrees: Number(e.target.value) })} />
          <span className="ht-value">{settings.degrees}°</span>
        </label>
        <div className="ht-chips" role="radiogroup" aria-label="Shape">
          {SHAPES.map((option, index) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={option === settings.shape}
              tabIndex={option === settings.shape ? 0 : -1}
              className="fig-chip"
              onClick={() => choose({ shape: option })}
              onKeyDown={(event) => onShapeKey(event, index)}
            >
              {option}
            </button>
          ))}
        </div>
      </div>
    </figure>
  );
}
