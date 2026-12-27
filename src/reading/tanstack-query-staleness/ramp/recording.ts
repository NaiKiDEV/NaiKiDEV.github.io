import type { Span, Track } from "./track";

export interface Answer extends Span {
  readonly line: number;
  readonly value: boolean;
}

export interface Flag extends Span {
  readonly value: boolean;
}

export interface Timer extends Span {
  readonly delay: number;
  readonly fired: boolean;
}

export interface Render {
  readonly t: number;
  readonly stale: boolean;
  readonly fetching: boolean;
}

export interface Recording {
  readonly version: string;
  readonly subtraction: { readonly track: Track; readonly five: readonly Answer[]; readonly never: readonly Answer[] };
  readonly observer: { readonly track: Track; readonly asked: readonly Flag[] };
  readonly timer: { readonly track: Track; readonly timers: readonly Timer[]; readonly renders: readonly Render[] };
  readonly triggers: { readonly track: Track };
  readonly invalidate: { readonly watched: Track; readonly unwatched: Track; readonly flags: { readonly watched: readonly Flag[]; readonly unwatched: readonly Flag[] } };
  readonly gc: { readonly track: Track; readonly timers: readonly Timer[]; readonly gcTimes: readonly { readonly t: number; readonly ms: number }[] };
}
