import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useFocus } from "../kit/flags";
import { dotSize, lattice, measureInk, toEncoded, toLinear, touchCoverage, traceDot, type Grid, type Shape } from "./halftone.ts";
import { coverageForTone, drawWith, insideEdgeGrid, type Mistake } from "./mistakes.ts";
import { ACCENT, FIGURE, INK, fitCanvas, flatTone, percent, useMistake, useWidth } from "./ui.ts";
import "../figures.css";
import "./halftone.css";

interface ToneFigureProps {
  compact?: boolean;
}

type Point = readonly [asked: number, drawn: number];

const CELL = 10;
const SWEEP = 41;
const SWEEP_SCALE = 3;
const SWEEP_DELAY = 60;
const SHAPES: readonly Shape[] = ["circle", "diamond", "square"];
const ARROWS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
const PREFERRED: Partial<Record<Mistake, (shape: Shape) => Shape>> = {
  unrotated: (shape) => (shape === "circle" ? "square" : shape),
  "linear-blend": (shape) => (shape === "square" ? "circle" : shape),
};

function stepIndex(key: string, index: number, count: number): number | null {
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  const step = ARROWS[key];
  return step === undefined ? null : (index + step + count) % count;
}

function sweep(shape: Shape, angle: number, mistake: Mistake | null): Point[] {
  const size = 120;
  const canvas = document.createElement("canvas");
  canvas.width = size * SWEEP_SCALE;
  canvas.height = size * SWEEP_SCALE;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return [];
  ctx.setTransform(SWEEP_SCALE, 0, 0, SWEEP_SCALE, 0, 0);
  const grid: Grid = { width: size, height: size, cell: CELL, angle, shape };
  return Array.from({ length: SWEEP }, (_, k) => {
    const asked = k / (SWEEP - 1);
    const coverage = coverageForTone(toEncoded(asked), mistake);
    ctx.clearRect(0, 0, size, size);
    drawWith(ctx, grid, () => coverage, mistake);
    return [asked, measureInk(ctx)] as const;
  });
}

function highlightReach(ctx: CanvasRenderingContext2D, grid: Grid, size: number): void {
  ctx.fillStyle = ACCENT;
  ctx.beginPath();
  for (const dot of lattice(grid)) {
    if (!insideEdgeGrid(grid, dot)) traceDot(ctx, grid, dot, size);
  }
  ctx.fill();
}

const X = (asked: number) => 16 + asked * 100;
const Y = (drawn: number) => 106 - drawn * 100;
const line = (points: readonly Point[]) =>
  points.map(([a, d], k) => `${k === 0 ? "M" : "L"}${X(a).toFixed(2)} ${Y(d).toFixed(2)}`).join("");

interface PlotProps {
  curve: readonly Point[];
  knee: number;
  current: Point;
  focus: string | null;
}

function Plot({ curve, knee, current, focus }: PlotProps) {
  const split = focus === "sqrt" || focus === "overlap";
  const below = curve.filter(([a]) => a <= knee + 1e-9);
  const above = curve.filter(([a]) => a >= knee - 0.03);
  return (
    <svg className={`ht-plot${split ? " is-split" : ""}`} viewBox="0 0 120 120" role="img" aria-label="Drawn coverage against asked coverage">
      <rect className="ht-frame" x="16" y="6" width="100" height="100" />
      <path className="ht-guide" d="M66 6V106M16 56H116" />
      <path className="ht-ideal" d="M16 106L116 6" />
      {knee < 1 && <path className={`ht-knee${focus === "knee" ? " is-focus" : ""}`} d={`M${X(knee)} 6V106`} />}
      {split ? (
        <>
          <path className={`ht-curve${focus === "sqrt" ? " is-focus" : " is-dim"}`} d={line(below)} />
          <path className={`ht-curve${focus === "overlap" ? " is-focus" : " is-dim"}`} d={line(above)} />
        </>
      ) : (
        <path className="ht-curve" d={line(curve)} />
      )}
      <circle className="ht-now" cx={X(current[0])} cy={Y(current[1])} r="2.4" />
      <text className="ht-axis" x="66" y="117" textAnchor="middle">
        asked
      </text>
      <text className="ht-axis" x="9" y="56" textAnchor="middle" transform="rotate(-90 9 56)">
        drawn
      </text>
    </svg>
  );
}

export default function ToneFigure({ compact = false }: ToneFigureProps) {
  const [tone, setTone] = useState(0.62);
  const [shape, setShape] = useState<Shape>("circle");
  const [degrees, setDegrees] = useState(30);
  const [drawn, setDrawn] = useState(0);
  const [curve, setCurve] = useState<Point[]>([]);
  const mistake = useMistake();
  const focus = useFocus(FIGURE);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chosen = useRef<Shape | null>(null);
  const width = useWidth(canvasRef);
  const angle = (degrees * Math.PI) / 180;
  const asked = toLinear(tone);

  useEffect(() => {
    const prefer = mistake ? PREFERRED[mistake] : undefined;
    if (prefer) {
      setShape((current) => {
        const next = prefer(current);
        if (next !== current && chosen.current === null) chosen.current = current;
        return next;
      });
      return;
    }
    const restore = chosen.current;
    chosen.current = null;
    if (restore) setShape(restore);
  }, [mistake]);

  useEffect(() => {
    const timer = window.setTimeout(() => setCurve(sweep(shape, angle, mistake)), SWEEP_DELAY);
    return () => window.clearTimeout(timer);
  }, [shape, angle, mistake]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || width === 0) return;
    const ctx = fitCanvas(canvas, width, width);
    const grid: Grid = { width, height: width, cell: CELL, angle, shape };
    const coverage = coverageForTone(tone, mistake);
    ctx.fillStyle = INK;
    drawWith(ctx, grid, () => coverage, mistake);
    setDrawn(measureInk(ctx));
    if (focus === "reach" && mistake === null) {
      highlightReach(ctx, grid, dotSize(coverage, CELL, shape));
    }
  }, [width, tone, shape, angle, mistake, focus]);

  const pick = (option: Shape) => {
    chosen.current = null;
    setShape(option);
  };

  const onShapeKey = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = stepIndex(event.key, index, SHAPES.length);
    if (next === null) return;
    event.preventDefault();
    pick(SHAPES[next]);
    event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]')[next]?.focus();
  };

  return (
    <figure className={`fig ht${compact ? " is-compact" : ""}`}>
      <div className="ht-stage">
        <div className="ht-pair">
          <div className="ht-tile">
            <div className="ht-swatch" style={{ background: flatTone(asked) }} />
            <p className="ht-read">
              <span>asked</span> {percent(asked)}
            </p>
          </div>
          <div className="ht-tile">
            <canvas ref={canvasRef} className={`ht-canvas${focus === "reach" ? " is-focus" : ""}`} role="img" aria-label="Halftone" />
            <p className="ht-read">
              <span>drawn</span> <output>{percent(drawn)}</output>
            </p>
          </div>
        </div>
        <Plot curve={curve} knee={touchCoverage(shape)} current={[asked, drawn]} focus={focus} />
      </div>

      <div className="ht-controls">
        <label className="ht-range">
          <span>tone</span>
          <input type="range" min="0" max="1" step="0.005" value={tone} onChange={(e) => setTone(Number(e.target.value))} />
        </label>
        <label className="ht-range">
          <span>angle</span>
          <input type="range" min="0" max="90" step="1" value={degrees} onChange={(e) => setDegrees(Number(e.target.value))} />
          <span className="ht-value">{degrees}°</span>
        </label>
        <div className="ht-chips" role="radiogroup" aria-label="Shape">
          {SHAPES.map((option, index) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={option === shape}
              tabIndex={option === shape ? 0 : -1}
              className="fig-chip"
              onClick={() => pick(option)}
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
