import type { ReactNode } from "react";
import { formatSeconds } from "./Timeline.tsx";
import "./tape.css";

export interface TransportProps {
  readonly t: number;
  readonly end: number;
  readonly playing: boolean;
  readonly onToggle: () => void;
  readonly children?: ReactNode;
}

function Icon({ kind }: { kind: "play" | "pause" | "replay" }) {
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

export function Transport({ t, end, playing, onToggle, children }: TransportProps) {
  const done = !playing && t >= end;
  const kind = playing ? "pause" : done ? "replay" : "play";
  const label = playing ? "Pause" : done ? "Replay" : "Play";

  return (
    <div className="tape-transport">
      <button type="button" className="tape-play" onClick={onToggle} aria-label={label} title={label}>
        <Icon kind={kind} />
      </button>
      <span className="tape-time">{formatSeconds(t)}</span>
      {children}
    </div>
  );
}
