import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { setFocus, useFigureState } from "../kit/flags";
import { MISTAKES } from "./broken.ts";
import { WIDE, firstChange, layoutFor, routeOf } from "./layout.ts";
import { FIGURE, SAMPLES, SAMPLE_FOR, trace, type Step } from "./pipeline.ts";
import { Railway } from "./Railway.tsx";
import { run, show, type Run } from "./run.ts";
import "../figures.css";
import "./result-type.css";

interface Props {
  readonly compact?: boolean;
  readonly flags?: boolean;
}

const SEEN = 0.35;
const useBeforePaint = typeof window === "undefined" ? useEffect : useLayoutEffect;

export default function ResultFigure({ compact = false, flags = false }: Props) {
  const figure = useFigureState(FIGURE);
  const mistake = flags ? (MISTAKES.find((name) => figure.flags[name]) ?? null) : null;
  const [input, setInput] = useState(SAMPLES[0].input);
  const [width, setWidth] = useState(0);
  const [seen, setSeen] = useState(false);
  const [turn, setTurn] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const before = useRef<{ steps: readonly Step[]; turn: number; mistake: string | null } | null>(null);
  const layout = useMemo(() => layoutFor(width || (compact ? WIDE.compact : WIDE.main), compact), [width, compact]);
  const steps = useMemo(() => trace(input, mistake), [input, mistake]);
  const route = useMemo(() => routeOf(steps, layout), [steps, layout]);
  const right = useMemo(() => (mistake ? routeOf(trace(input, null), layout).legs : []), [input, mistake, layout]);

  useBeforePaint(() => {
    const element = stage.current;
    if (!element) return;
    setWidth(Math.round(element.clientWidth));
    const sizes = new ResizeObserver(() => setWidth(Math.round(element.clientWidth)));
    sizes.observe(element);
    const views = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        views.disconnect();
        setSeen(true);
      },
      { threshold: SEEN },
    );
    views.observe(element);
    return () => {
      sizes.disconnect();
      views.disconnect();
    };
  }, []);

  const choose = (next: string) => {
    setInput(next);
    setTurn((n) => n + 1);
  };

  useEffect(() => {
    if (mistake) choose(SAMPLE_FOR[mistake]);
  }, [mistake]);

  useBeforePaint(() => {
    const svg = stage.current?.querySelector<SVGSVGElement>(".rt-rails");
    if (!svg || width === 0) return;
    if (!seen) {
      show(svg, route, 0);
      return;
    }
    const last = before.current;
    before.current = { steps, turn, mistake };
    const again = !last || last.turn !== turn || last.mistake !== mistake;
    const at = again ? 0 : firstChange(last.steps, steps);
    if (at === null || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      show(svg, route, Infinity);
      return;
    }
    const leg = route.legs.find((each) => each.step >= at);
    const playing: Run = run(svg, route, at === 0 ? 0 : (leg?.from ?? 0));
    return () => playing.stop();
  }, [route, seen, turn, width]);

  return (
    <figure className={`fig rt${compact ? " is-compact" : ""}`} data-mistake={mistake ?? undefined}>
      <div className="rt-inputs">
        <div className="rt-chips" role="group" aria-label="Samples">
          {SAMPLES.map((sample) => (
            <button
              key={sample.label}
              type="button"
              className="fig-chip"
              aria-pressed={sample.input === input}
              onClick={() => choose(sample.input)}
            >
              {sample.label}
            </button>
          ))}
        </div>
        {!compact && (
          <label className="rt-field">
            <span>input</span>
            <input
              type="text"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              spellCheck={false}
              autoComplete="off"
            />
          </label>
        )}
      </div>
      <div ref={stage} className="rt-stage" data-ready={width > 0 || undefined}>
        <Railway
          layout={layout}
          steps={steps}
          right={right}
          route={route}
          input={input}
          focus={figure.focus}
          onPart={(part) => setFocus(FIGURE, part)}
        />
      </div>
      <ol className="visually-hidden" aria-live="polite">
        {steps.map((step) => (
          <li key={step.part}>
            {step.call}: {step.ran ? step.output : "not called"}
          </li>
        ))}
      </ol>
    </figure>
  );
}
