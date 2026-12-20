import type { Gpu } from "./gpu.ts";
import type { ResolvedScene, SceneSettings, ShaderPreset } from "./preset.ts";
import type { Probe } from "./probe.ts";

export interface InspectorContext {
  readonly gpu: Gpu | null;
  scene(): ResolvedScene;
  setScene(patch: SceneSettings): void;
  pick(): readonly [number, number] | null;
  setPick?(at: readonly [number, number]): void;
  announce(text: string): void;
}

export interface InspectorView {
  readonly id: string;
  readonly label: string;
  mount(box: HTMLElement, ctx: InspectorContext): void;
  apply?(preset: ShaderPreset): void;
  inspect(probe: Probe): Promise<void>;
  clear?(reason: string): void;
  focus?(ids: readonly string[], on: boolean): void;
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function count(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

export function num(n: number, digits = 2): string {
  const v = Math.abs(n) < 0.5 * 10 ** -digits ? 0 : n;
  return v.toFixed(digits);
}

export function vec(v: ArrayLike<number>, size: number, digits = 2): string {
  const out: string[] = [];
  for (let i = 0; i < size; i++) out.push(num(v[i] ?? 0, digits));
  return out.join(" ");
}

export function plural(n: number, one: string, many: string): string {
  return `${count(n)} ${n === 1 ? one : many}`;
}

export function swatch(rgba: ArrayLike<number>): HTMLElement {
  const s = el("span", "shd-swatch");
  const c = (x: number): number => Math.round(Math.max(0, Math.min(1, x)) * 255);
  s.style.background = `rgb(${c(rgba[0] ?? 0)} ${c(rgba[1] ?? 0)} ${c(rgba[2] ?? 0)})`;
  return s;
}
