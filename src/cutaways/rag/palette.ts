export interface Palette {
  readonly bg: string;
  readonly surface: string;
  readonly text: string;
  readonly muted: string;
  readonly line: string;
  readonly lineStrong: string;
  readonly cyan: string;
  readonly lime: string;
  readonly coral: string;
  readonly accent: string;
  readonly violet: string;
  readonly blue: string;
  readonly mono: string;
  readonly sans: string;
  rgba(color: string, alpha: number): string;
}

function read(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

function rgba(hex: string, a: number): string {
  const n = parseInt(hex.replace("#", ""), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

export function palette(): Palette {
  return {
    bg: read("--bg", "#121416"),
    surface: read("--surface", "#181b1e"),
    text: read("--text", "#ece8df"),
    muted: read("--muted", "#9da1a6"),
    line: read("--line", "#2a2e33"),
    lineStrong: read("--line-strong", "#464c53"),
    cyan: read("--cyan", "#4fd0ea"),
    lime: read("--lime", "#d3df8d"),
    coral: read("--coral", "#f5a088"),
    accent: read("--accent", "#ffb23e"),
    violet: read("--violet", "#c3b2f2"),
    blue: read("--blue", "#9ecbff"),
    mono: read("--mono", "monospace"),
    sans: read("--sans", "sans-serif"),
    rgba,
  };
}

export function fitCanvas(canvas: HTMLCanvasElement, width: number, height: number): number {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(width * dpr));
  const h = Math.max(1, Math.round(height * dpr));
  if (w !== canvas.width || h !== canvas.height) {
    canvas.width = w;
    canvas.height = h;
  }
  return dpr;
}
