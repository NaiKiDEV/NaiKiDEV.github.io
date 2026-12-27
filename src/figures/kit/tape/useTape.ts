import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { createHead, type Head } from "./head.ts";
import type { Recording } from "./recorder.ts";
import { EMPTY_RECORDING, branch, simulate, type Scenario, type Tape } from "./simulate.ts";

export interface TapeOptions<I> {
  readonly scenario: Scenario<I>;
  readonly initial: Tape<I>;
  readonly autoplay?: boolean;
  readonly tail?: number;
  readonly minDuration?: number;
  readonly maxSpan?: number;
}

export interface TapeControls<I> {
  readonly root: RefObject<HTMLElement | null>;
  readonly tape: Tape<I>;
  readonly recording: Recording;
  readonly head: Head;
  readonly end: number;
  readonly duration: number;
  readonly playing: boolean;
  readonly ready: boolean;
  play(): void;
  pause(): void;
  toggle(): void;
  seek(t: number): void;
  input(value: I): void;
}

const MAX_STEP = 100;
const GROWTH = 1.35;
const REDUCED = "(prefers-reduced-motion: reduce)";
const ENTER_RATIO = 0.4;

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

function useOnScreen(root: RefObject<HTMLElement | null>): boolean {
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const node = root.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        const half = entry.rootBounds ? entry.rootBounds.height / 2 : 0;
        const enough = entry.intersectionRatio >= ENTER_RATIO || (half > 0 && entry.intersectionRect.height >= half);
        setSeen((before) => (entry.isIntersecting ? before || enough : false));
      },
      { threshold: [0, 0.1, 0.2, 0.3, ENTER_RATIO, 0.6] },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [root]);

  return seen;
}

function lastInputAt<I>(tape: Tape<I>): number {
  return tape.inputs.reduce((latest, input) => Math.max(latest, input.at), 0);
}

interface Extent {
  readonly scenario: unknown;
  readonly duration: number;
}

export function useTape<I>({
  scenario,
  initial,
  autoplay = true,
  tail = 700,
  minDuration = 4000,
  maxSpan = 15000,
}: TapeOptions<I>): TapeControls<I> {
  const root = useRef<HTMLElement | null>(null);
  const reduced = useReducedMotion();
  const seen = useOnScreen(root);
  const [head] = useState(() => createHead());
  const [tape, setTape] = useState(initial);
  const [recording, setRecording] = useState<Recording>(EMPTY_RECORDING);
  const [extent, setExtent] = useState<Extent>({ scenario: null, duration: minDuration });
  const [ready, setReady] = useState(false);
  const [playing, setPlaying] = useState(false);
  const shown = useRef<Scenario<I> | null>(null);
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;

  const end = Math.max(recording.end, lastInputAt(tape)) + tail;
  const endRef = useRef(end);
  endRef.current = end;

  useEffect(() => {
    let current = true;
    void simulate(scenario, tape).then((next) => {
      if (!current) return;
      const fresh = shown.current !== scenario;
      const first = shown.current === null;
      const stop = Math.max(next.end, lastInputAt(tape)) + tail;
      shown.current = scenario;
      setRecording(next);
      setReady(true);
      setExtent((before) => {
        if (before.scenario !== scenario) return { scenario, duration: Math.max(minDuration, stop) };
        return stop > before.duration ? { scenario, duration: stop * GROWTH } : before;
      });
      if (!fresh) return;
      const still = reducedRef.current || (first && !autoplay);
      endRef.current = stop;
      head.set(still ? stop : 0);
      setPlaying(!still);
    });
    return () => {
      current = false;
    };
  }, [scenario, tape, autoplay, tail, minDuration, head]);

  useEffect(() => {
    if (!playing || !seen) return;
    let handle = 0;
    let last = performance.now();
    head.setMoving(true);
    const step = (now: number) => {
      const next = Math.min(head.read() + Math.min(Math.max(0, now - last), MAX_STEP), endRef.current);
      last = now;
      head.set(next);
      if (next >= endRef.current) setPlaying(false);
      else handle = requestAnimationFrame(step);
    };
    handle = requestAnimationFrame(step);
    return () => {
      head.setMoving(false);
      cancelAnimationFrame(handle);
    };
  }, [playing, seen, head]);

  const play = useCallback(() => {
    if (head.read() >= endRef.current) head.set(0);
    setPlaying(true);
  }, [head]);

  const pause = useCallback(() => setPlaying(false), []);

  const toggle = useCallback(() => {
    if (playing) pause();
    else play();
  }, [playing, play, pause]);

  const seek = useCallback((next: number) => head.set(Math.max(0, Math.min(next, endRef.current))), [head]);

  const input = useCallback(
    (value: I) => {
      const t = head.read();
      const restart = t > maxSpan;
      setTape((prev) => (restart ? { ...prev, inputs: [{ at: 0, value }] } : branch(prev, t, value)));
      if (restart) {
        setExtent({ scenario: null, duration: minDuration });
        head.set(0);
      }
      setPlaying(true);
    },
    [head, maxSpan, minDuration],
  );

  return useMemo(
    () => ({ root, tape, recording, head, end, duration: extent.duration, playing, ready, play, pause, toggle, seek, input }),
    [tape, recording, head, end, extent.duration, playing, ready, play, pause, toggle, seek, input],
  );
}
