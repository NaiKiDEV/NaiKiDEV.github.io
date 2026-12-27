import { useSyncExternalStore } from "react";

export interface Playback {
  readonly t: number;
  readonly playing: boolean;
  readonly ended: boolean;
  onFrame(listener: () => void): () => void;
  onState(listener: () => void): () => void;
  start(): void;
  finish(): void;
  toggle(): void;
  seek(t: number): void;
  inView(visible: boolean): void;
}

const MAX_STEP_MS = 100;

export function createPlayback(duration: () => number, speed: () => number): Playback {
  const frames = new Set<() => void>();
  const states = new Set<() => void>();
  let t = 0;
  let playing = false;
  let visible = true;
  let handle = 0;
  let last = 0;

  const paint = () => {
    for (const listener of frames) listener();
  };
  const announce = () => {
    for (const listener of states) listener();
  };

  function step(now: number): void {
    const dt = Math.min(now - last, MAX_STEP_MS);
    last = now;
    t = Math.min(t + dt * speed(), duration());
    if (t >= duration()) {
      playing = false;
      handle = 0;
      paint();
      announce();
      return;
    }
    paint();
    handle = requestAnimationFrame(step);
  }

  function sync(): void {
    const run = playing && visible;
    if (run && handle === 0) {
      last = performance.now();
      handle = requestAnimationFrame(step);
    } else if (!run && handle !== 0) {
      cancelAnimationFrame(handle);
      handle = 0;
    }
  }

  function set(next: number, play: boolean): void {
    t = Math.max(0, Math.min(next, duration()));
    playing = play && t < duration();
    sync();
    paint();
    announce();
  }

  return {
    get t() {
      return t;
    },
    get playing() {
      return playing;
    },
    get ended() {
      return t >= duration();
    },
    onFrame(listener) {
      frames.add(listener);
      return () => frames.delete(listener);
    },
    onState(listener) {
      states.add(listener);
      return () => states.delete(listener);
    },
    start: () => set(0, true),
    finish: () => set(duration(), false),
    toggle: () => (playing ? set(t, false) : set(t >= duration() ? 0 : t, true)),
    seek: (next) => set(next, false),
    inView(next) {
      if (visible === next) return;
      visible = next;
      sync();
    },
  };
}

export type PlaybackState = "playing" | "paused" | "ended";

export function usePlaybackState(playback: Playback): PlaybackState {
  return useSyncExternalStore(
    (listener) => playback.onState(listener),
    () => (playback.playing ? "playing" : playback.ended ? "ended" : "paused"),
    () => "paused",
  );
}

export function usePlaybackTime(playback: Playback, every: number): number {
  return useSyncExternalStore(
    (listener) => {
      const offFrame = playback.onFrame(listener);
      const offState = playback.onState(listener);
      return () => {
        offFrame();
        offState();
      };
    },
    () => (playback.playing ? Math.floor(playback.t / every) * every : playback.t),
    () => 0,
  );
}
