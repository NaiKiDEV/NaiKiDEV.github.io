export interface Palette {
  readonly text: string;
  readonly muted: string;
  readonly line: string;
  readonly lineStrong: string;
  readonly grid: string;
  readonly query: string;
  readonly compared: string;
  readonly missed: string;
  readonly code: string;
  readonly added: string;
  readonly sans: string;
  readonly mono: string;
}

function read(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

export function rgba(hex: string, a: number): string {
  const n = parseInt(hex.replace("#", ""), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function palette(): Palette {
  const text = read("--text", "#ece8df");
  return {
    text,
    muted: read("--muted", "#9da1a6"),
    line: read("--line", "#2a2e33"),
    lineStrong: read("--line-strong", "#464c53"),
    grid: rgba(text, 0.045),
    query: read("--cyan", "#4fd0ea"),
    compared: read("--accent", "#ffb23e"),
    missed: read("--coral", "#f5a088"),
    code: read("--violet", "#c3b2f2"),
    added: read("--lime", "#d3df8d"),
    sans: read("--sans", "system-ui, sans-serif"),
    mono: read("--mono", "ui-monospace, monospace"),
  };
}
