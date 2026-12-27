const TOKENS = {
  bg: ["--bg", "#121416"],
  text: ["--text", "#ece8df"],
  muted: ["--muted", "#9da1a6"],
  line: ["--line", "#2a2e33"],
  strong: ["--line-strong", "#464c53"],
  write: ["--accent", "#ffb23e"],
  read: ["--blue", "#9ecbff"],
  lookup: ["--violet", "#c3b2f2"],
  changed: ["--lime", "#d3df8d"],
  fire: ["--coral", "#f5a088"],
  clash: ["--rose", "#eaa6d4"],
  sand: ["--sand", "#d8c3a0"],
  pick: ["--cyan", "#4fd0ea"],
} as const;

export type Ink = keyof typeof TOKENS;

export class Palette {
  private readonly rgb = {} as Record<Ink, string>;
  private readonly cache = {} as Record<Ink, (string | undefined)[]>;

  constructor() {
    const style = getComputedStyle(document.documentElement);
    for (const [ink, [name, fallback]] of Object.entries(TOKENS) as [Ink, readonly [string, string]][]) {
      const value = style.getPropertyValue(name).trim();
      const n = parseInt((/^#[0-9a-f]{6}$/i.test(value) ? value : fallback).slice(1), 16);
      this.cache[ink] = [];
      this.rgb[ink] = `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
    }
  }

  of(ink: Ink, alpha = 1): string {
    const step = Math.round(alpha * 100);
    return (this.cache[ink][step] ??= `rgba(${this.rgb[ink]},${step / 100})`);
  }
}
