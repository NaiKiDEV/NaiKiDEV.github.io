import { useCallback, useEffect, useRef, useState } from "react";
import { useReducedMotion } from "../../figures/kit/tape/useTape.ts";

export interface Playback {
  readonly t: number;
  readonly playing: boolean;
  readonly ended: boolean;
  readonly reduced: boolean;
  toggle(): void;
  seek(t: number): void;
}

const MAX_STEP_MS = 100;

export function usePlayback(duration: number, speed: number, run: string | null, armed: boolean): Playback {
  const reduced = useReducedMotion();
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const shown = useRef<string | null>(null);

  useEffect(() => {
    if (run === null || !armed || shown.current === run) return;
    shown.current = run;
    setT(reduced ? duration : 0);
    setPlaying(!reduced);
  }, [run, armed, reduced, duration]);

  useEffect(() => {
    if (!playing) return;
    let handle = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(now - last, MAX_STEP_MS);
      last = now;
      setT((prev) => Math.min(prev + dt * speed, duration));
      handle = requestAnimationFrame(step);
    };
    handle = requestAnimationFrame(step);
    return () => cancelAnimationFrame(handle);
  }, [playing, speed, duration]);

  useEffect(() => {
    if (playing && t >= duration) setPlaying(false);
  }, [playing, t, duration]);

  const toggle = useCallback(() => {
    if (playing) {
      setPlaying(false);
      return;
    }
    setT((prev) => (prev >= duration ? 0 : prev));
    setPlaying(true);
  }, [playing, duration]);

  const seek = useCallback(
    (next: number) => {
      setPlaying(false);
      setT(Math.max(0, Math.min(next, duration)));
    },
    [duration],
  );

  return { t, playing, ended: t >= duration, reduced, toggle, seek };
}
