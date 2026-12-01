import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Recording } from "./recorder.ts";
import { EMPTY_RECORDING, branch, frameAt, simulate, stack, type Frame, type Layout, type Scenario, type Tape } from "./simulate.ts";

export interface TapeOptions<I> {
  readonly scenario: Scenario<I>;
  readonly initial: Tape<I>;
  readonly autoplay?: boolean;
  readonly tail?: number;
  readonly minDuration?: number;
  readonly maxSpan?: number;
}

export interface TapeControls<I> {
  readonly tape: Tape<I>;
  readonly recording: Recording;
  readonly frame: Frame;
  readonly layout: Layout;
  readonly t: number;
  readonly end: number;
  readonly duration: number;
  readonly playing: boolean;
  readonly ready: boolean;
  readonly reduced: boolean;
  play(): void;
  pause(): void;
  toggle(): void;
  seek(t: number): void;
  input(value: I): void;
}

const MAX_STEP = 100;
const REDUCED = "(prefers-reduced-motion: reduce)";

function subscribeMotion(listener: () => void): () => void {
  const query = window.matchMedia(REDUCED);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeMotion,
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );
}

function lastInputAt<I>(tape: Tape<I>): number {
  return tape.inputs.reduce((latest, input) => Math.max(latest, input.at), 0);
}

export function useTape<I>({
  scenario,
  initial,
  autoplay = true,
  tail = 250,
  minDuration = 4000,
  maxSpan = 15000,
}: TapeOptions<I>): TapeControls<I> {
  const reduced = useReducedMotion();
  const [tape, setTape] = useState(initial);
  const [recording, setRecording] = useState<Recording>(EMPTY_RECORDING);
  const [ready, setReady] = useState(false);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const shown = useRef<Scenario<I> | null>(null);
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;

  const end = Math.max(recording.end, lastInputAt(tape)) + tail;
  const endRef = useRef(end);
  endRef.current = end;
  const duration = Math.max(minDuration, end);

  useEffect(() => {
    let current = true;
    void simulate(scenario, tape).then((next) => {
      if (!current) return;
      const fresh = shown.current !== scenario;
      const first = shown.current === null;
      shown.current = scenario;
      setRecording(next);
      setReady(true);
      if (!fresh) return;
      const still = reducedRef.current || (first && !autoplay);
      setT(still ? Math.max(next.end, lastInputAt(tape)) + tail : 0);
      setPlaying(!still);
    });
    return () => {
      current = false;
    };
  }, [scenario, tape, autoplay, tail]);

  useEffect(() => {
    if (!playing) return;
    let handle = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(now - last, MAX_STEP);
      last = now;
      setT((prev) => Math.min(prev + dt, endRef.current));
      handle = requestAnimationFrame(step);
    };
    handle = requestAnimationFrame(step);
    return () => cancelAnimationFrame(handle);
  }, [playing]);

  useEffect(() => {
    if (playing && ready && t >= end) setPlaying(false);
  }, [playing, ready, t, end]);

  const play = useCallback(() => {
    setT((prev) => (prev >= endRef.current ? 0 : prev));
    setPlaying(true);
  }, []);

  const pause = useCallback(() => setPlaying(false), []);

  const toggle = useCallback(() => {
    if (playing) pause();
    else play();
  }, [playing, play, pause]);

  const seek = useCallback((next: number) => {
    setT(Math.max(0, Math.min(next, endRef.current)));
  }, []);

  const input = useCallback(
    (value: I) => {
      const restart = t > maxSpan;
      setTape((prev) => (restart ? { ...prev, inputs: [{ at: 0, value }] } : branch(prev, t, value)));
      if (restart) setT(0);
      setPlaying(true);
    },
    [t, maxSpan],
  );

  const frame = useMemo(() => frameAt(recording, t), [recording, t]);
  const layout = useMemo(() => stack(recording), [recording]);

  return { tape, recording, frame, layout, t, end, duration, playing, ready, reduced, play, pause, toggle, seek, input };
}
