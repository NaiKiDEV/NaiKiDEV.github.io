import { useEffect, useState, type ReactNode } from "react";

export interface StageName {
  readonly n: number;
  readonly title: string;
}

export interface Speed {
  readonly label: string;
  readonly ms: number;
}

interface Props {
  readonly stages: readonly StageName[];
  readonly stage: number;
  readonly onStage: (n: number) => void;
  readonly speeds: readonly Speed[];
  readonly speed: number;
  readonly onSpeed: (ms: number) => void;
  readonly onReset: () => void;
  readonly children: ReactNode;
}

export function useGrowStage(count: number): [number, (n: number) => void] {
  const [stage, setStage] = useState(1);
  useEffect(() => {
    const follow = (event: Event) => {
      const n = event instanceof CustomEvent ? Number(event.detail) : NaN;
      if (Number.isInteger(n) && n >= 1 && n <= count) setStage(n);
    };
    window.addEventListener("grow:stage", follow);
    return () => window.removeEventListener("grow:stage", follow);
  }, [count]);
  useEffect(() => {
    window.dispatchEvent(new CustomEvent("grow:shown", { detail: stage }));
  }, [stage]);
  return [stage, setStage];
}

export function PreviewFrame({ stages, stage, onStage, speeds, speed, onSpeed, onReset, children }: Props) {
  const current = stages.find((s) => s.n === stage);
  return (
    <div className="gp">
      <div className="gp-top">
        <div className="gp-stages" role="group" aria-label="Stage">
          {stages.map((s) => (
            <button
              key={s.n}
              type="button"
              className="gp-n"
              aria-pressed={s.n === stage}
              aria-label={`${s.n}. ${s.title}`}
              onClick={() => onStage(s.n)}
            >
              {s.n}
            </button>
          ))}
        </div>
        <p className="gp-title" aria-live="polite">
          {current?.title}
        </p>
      </div>
      <div className="gp-screen">{children}</div>
      <div className="gp-foot">
        <div className="gp-speeds" role="group" aria-label="Server">
          <span className="gp-label" aria-hidden="true">
            Server
          </span>
          {speeds.map((s) => (
            <button
              key={s.ms}
              type="button"
              className="gp-speed"
              aria-pressed={s.ms === speed}
              onClick={() => onSpeed(s.ms)}
            >
              {s.label}
            </button>
          ))}
        </div>
        <button type="button" className="gp-reset" onClick={onReset}>
          Reset
        </button>
      </div>
    </div>
  );
}
