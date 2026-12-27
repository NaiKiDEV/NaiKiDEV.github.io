export type Rgb = readonly [number, number, number];

const NAMES = {
  bg: "#121416",
  line: "#2a2e33",
  "line-strong": "#464c53",
  text: "#ece8df",
  muted: "#9da1a6",
  accent: "#ffb23e",
  cyan: "#4fd0ea",
  blue: "#9ecbff",
  teal: "#7fd3c0",
  violet: "#c3b2f2",
  lime: "#d3df8d",
  coral: "#f5a088",
  sand: "#d8c3a0",
} as const;

export type Tone = keyof typeof NAMES;

const cache = new Map<Tone, string>();

export function hex(name: Tone): string {
  let v = cache.get(name);
  if (v === undefined) {
    const found = typeof document === "undefined" ? "" : getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim();
    v = /^#[0-9a-f]{6}$/i.test(found) ? found : NAMES[name];
    cache.set(name, v);
  }
  return v;
}

export function rgb(name: Tone): Rgb {
  const h = hex(name);
  return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as unknown as Rgb;
}

export function rgba(name: Tone, alpha: number): string {
  const [r, g, b] = rgb(name);
  return `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)} / ${alpha})`;
}

export function ink(name: Tone, alpha = 1): [number, number, number, number] {
  const [r, g, b] = rgb(name);
  return [r, g, b, alpha];
}

export function css(color: ArrayLike<number>): string {
  const c = (x: number): number => Math.round(Math.max(0, Math.min(1, x)) * 255);
  return `rgb(${c(color[0] ?? 0)} ${c(color[1] ?? 0)} ${c(color[2] ?? 0)})`;
}
