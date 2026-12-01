import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { setFocus, useFigureState } from "../kit/flags";
import { MISTAKES } from "./broken.ts";
import { FIGURE, SAMPLES, SAMPLE_FOR, trace, type Step } from "./pipeline.ts";
import "../figures.css";
import "./result-type.css";

interface Props {
  readonly compact?: boolean;
  readonly flags?: boolean;
}

interface RowProps {
  readonly step: Step;
  readonly index: number;
  readonly last: boolean;
  readonly focus: string | null;
}

function Row({ step, index, last, focus }: RowProps) {
  const branch = step.from === "ok" && step.to === "err";
  const merge = step.from === "err" && step.to === "ok";
  const classes = [
    "rt-step",
    `from-${step.from}`,
    `to-${step.to}`,
    step.ran ? "is-ran" : "is-skipped",
    branch ? "is-branch" : "",
    merge ? "is-merge" : "",
    last ? "is-last" : "",
    focus === step.part ? "is-focus" : "",
  ];

  return (
    <li
      className={classes.filter(Boolean).join(" ")}
      style={{ "--i": index } as CSSProperties}
      onPointerEnter={() => setFocus(FIGURE, step.part)}
      onPointerLeave={() => setFocus(FIGURE, null)}
    >
      <span className="rt-rail" aria-hidden="true">
        <span className="rt-seg rt-ok-in" />
        <span className="rt-seg rt-err-in" />
        {!last && <span className="rt-seg rt-ok-out" />}
        {!last && <span className="rt-seg rt-err-out" />}
        <span className="rt-seg rt-switch" />
        <span className="rt-node" />
      </span>
      <code className="rt-call">{step.call}</code>
      <code className="rt-out" title={step.output}>
        {step.ran ? step.output : "skipped"}
      </code>
    </li>
  );
}

export default function ResultFigure({ compact = false, flags = false }: Props) {
  const figure = useFigureState(FIGURE);
  const mistake = flags ? (MISTAKES.find((name) => figure.flags[name]) ?? null) : null;
  const [input, setInput] = useState(SAMPLES[0].input);
  const steps = useMemo(() => trace(input, mistake), [input, mistake]);

  useEffect(() => {
    if (mistake) setInput(SAMPLE_FOR[mistake]);
  }, [mistake]);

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
              onClick={() => setInput(sample.input)}
            >
              {sample.label}
            </button>
          ))}
        </div>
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
      </div>
      <ol className="rt-steps" key={`${input}|${mistake ?? ""}`} aria-live="polite">
        {steps.map((step, index) => (
          <Row key={step.part} step={step} index={index} last={index === steps.length - 1} focus={figure.focus} />
        ))}
      </ol>
    </figure>
  );
}
