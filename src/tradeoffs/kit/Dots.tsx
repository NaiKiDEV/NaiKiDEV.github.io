import type { CSSProperties } from "react";

export interface DotsProps {
  readonly value: number;
  readonly count?: number;
}

export function Dots({ value, count = 10 }: DotsProps) {
  const filled = value > 0 ? Math.max(1, Math.round(Math.min(1, value) * count)) : 0;
  const style = { "--count": count, "--filled": filled } as CSSProperties;
  return <span className="tk-dots" style={style} aria-hidden="true" />;
}
