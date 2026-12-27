import type { ReactNode } from "react";
import type { Tone } from "../../kit/source";
import type { Span } from "./track";

export interface Frame {
  readonly start: number;
  readonly length: number;
}

interface PieceProps extends Frame, Span {
  readonly tone: Tone;
  readonly children?: ReactNode;
}

const share = (ms: number, length: number) => `${((ms / length) * 100).toFixed(3)}%`;

export function Band({ from, to, start, length, tone, children }: PieceProps) {
  const a = Math.max(from, start);
  const b = Math.min(to, start + length);
  if (b <= a) return null;
  return (
    <span className="rp-band" data-tone={tone} data-cut={from < start || undefined} data-floating style={{ left: share(a - start, length), width: share(b - a, length) }}>
      {children}
    </span>
  );
}

interface NameProps extends Frame, Span {
  readonly text: string;
}

export function Name({ from, to, start, length, text }: NameProps) {
  const a = Math.max(from, start);
  const b = Math.min(to, start + length);
  if (b <= a) return null;
  return (
    <span className="rp-name" data-floating style={{ left: share(a - start, length), width: share(b - a, length) }}>
      {text}
    </span>
  );
}

interface WedgeProps extends Frame, Span {
  readonly due: number;
  readonly tone?: Tone;
  readonly children?: ReactNode;
}

export function Wedge({ from, to, due, tone = "violet", start, length, children }: WedgeProps) {
  if (due <= start || from >= start + length || due <= from) return null;
  const gone = Math.min(1, (to - from) / (due - from)) * 100;
  return (
    <span className="rp-wedge" data-tone={tone} data-floating style={{ left: share(from - start, length), width: share(due - from, length) }}>
      <svg viewBox="0 0 100 100" width="100%" height="100%" preserveAspectRatio="none" aria-hidden="true">
        <path className="rp-wedge-fill" d={`M0 0L${gone} ${gone}V100H0Z`} />
        <path className="rp-wedge-ahead" d={`M${gone} ${gone}L100 100`} />
        <path className="rp-wedge-line" d={`M0 100V0L${gone} ${gone}`} />
      </svg>
      {children}
    </span>
  );
}
