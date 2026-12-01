import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { canRunScene } from "../../../scene/quality";
import type { BenchRuntime } from "./engine";
import type { BenchSpec } from "./types";
import "./bench.css";

const START_MARGIN = "160px 0px";
const ORBIT_KEYS = "Arrow keys turn the view.";

type Mode = "idle" | "live" | "fallback";

export interface BenchProps<P> {
  spec: BenchSpec<P>;
  props: P;
  fallback: ReactNode;
  label: string;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}

export function Bench<P>({ spec, props, fallback, label, className, style, children }: BenchProps<P>) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const runtimeRef = useRef<BenchRuntime<P> | null>(null);
  const propsRef = useRef(props);
  const [mode, setMode] = useState<Mode>("idle");
  const hintId = useId();
  const hint = spec.keys ?? ((spec.view.orbit ?? true) ? ORBIT_KEYS : null);

  useEffect(() => {
    propsRef.current = props;
    runtimeRef.current?.sync(props);
  }, [props]);

  useEffect(() => {
    const stage = stageRef.current;
    const canvas = canvasRef.current;
    if (!stage || !canvas) return;
    if (!canRunScene()) {
      setMode("fallback");
      return;
    }

    let visible = false;
    let starting = false;
    let cancelled = false;
    const activate = (): void => runtimeRef.current?.setActive(visible && !document.hidden);
    const lose = (): void => {
      runtimeRef.current = null;
      observer.disconnect();
      setMode("fallback");
    };

    async function start(): Promise<void> {
      starting = true;
      try {
        const { startBench } = await import("./engine");
        if (cancelled || !canvas) return;
        const runtime = startBench(canvas, spec, lose);
        runtimeRef.current = runtime;
        runtime.sync(propsRef.current);
        setMode("live");
        activate();
      } catch (error: unknown) {
        console.error("A 3D figure could not start; showing the flat version instead.", error);
        lose();
      }
    }

    const observer = new IntersectionObserver(
      (entries) => {
        visible = entries.some((entry) => entry.isIntersecting);
        if (visible && !starting) void start();
        activate();
      },
      { rootMargin: START_MARGIN },
    );
    observer.observe(stage);
    document.addEventListener("visibilitychange", activate);

    return () => {
      cancelled = true;
      observer.disconnect();
      document.removeEventListener("visibilitychange", activate);
      runtimeRef.current?.dispose();
      runtimeRef.current = null;
    };
  }, [spec]);

  return (
    <div ref={stageRef} className={["bench-stage", `is-${mode}`, className].filter(Boolean).join(" ")} style={style}>
      {mode === "fallback" ? (
        <div className="bench-fallback">{fallback}</div>
      ) : (
        <canvas
          ref={canvasRef}
          className="bench-canvas"
          tabIndex={hint === null ? undefined : 0}
          role={hint === null ? "img" : "application"}
          aria-roledescription={hint === null ? undefined : "interactive figure"}
          aria-label={label}
          aria-describedby={hint === null ? undefined : hintId}
        />
      )}
      {mode !== "fallback" && hint !== null && (
        <span id={hintId} className="visually-hidden">
          {hint}
        </span>
      )}
      {mode !== "fallback" && children}
    </div>
  );
}
