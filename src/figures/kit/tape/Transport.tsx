import type { ReactNode } from "react";
import { useHead, type Head } from "./head.ts";
import { seconds } from "./scale.ts";
import "./tape.css";

export interface TransportTape {
  readonly head: Head;
  readonly end: number;
  readonly playing: boolean;
  toggle(): void;
}

const LABELS = { play: "Play", pause: "Pause", replay: "Replay" } as const;

function Icon({ kind }: { kind: keyof typeof LABELS }) {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
      {kind === "play" && <path d="M4 2.5v11l9-5.5z" fill="currentColor" />}
      {kind === "pause" && <path d="M4 2.5h2.8v11H4zM9.2 2.5H12v11H9.2z" fill="currentColor" />}
      {kind === "replay" && (
        <path
          d="M8 3a5 5 0 1 1-4.6 3M3 2.5v3.8h3.8"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

export function PlayButton({ tape }: { tape: TransportTape }) {
  const { head, end, playing, toggle } = tape;
  const done = useHead(head, (t) => t >= end);
  const kind = playing ? "pause" : done ? "replay" : "play";
  return (
    <button type="button" className="tape-play" onClick={toggle} aria-label={LABELS[kind]} title={LABELS[kind]}>
      <Icon kind={kind} />
    </button>
  );
}

export function TimeText({ head }: { head: Head }) {
  const text = useHead(head, seconds);
  return <span className="tape-time">{text}</span>;
}

export function Transport({ tape, children }: { tape: TransportTape; children?: ReactNode }) {
  return (
    <div className="tape-transport">
      <PlayButton tape={tape} />
      <TimeText head={tape.head} />
      {children}
    </div>
  );
}
