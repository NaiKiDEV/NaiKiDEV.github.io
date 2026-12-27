import type { Gpu } from "./gpu.ts";
import type { Motion } from "./motion.ts";
import type { ResolvedScene, SceneSettings, ShaderPreset } from "./preset.ts";
import type { Probe } from "./probe.ts";
import type { Program } from "./program.ts";
import type { FrameValues, Groups, Scene, SceneOptions } from "./scene.ts";
import type { Surface } from "./surface.ts";

export interface PageContext {
  readonly gpu: Gpu | null;
  readonly scene: Scene | null;
  readonly program: Program | null;
  readonly motion: Motion;
  readonly time: number;
  readonly playing: boolean;
  settings(): ResolvedScene;
  setScene(patch: SceneSettings): void;
  pick(): readonly [number, number] | null;
  setPick(at: readonly [number, number], read?: boolean): void;
  redraw(fresh?: boolean): void;
  inspect(): void;
  announce(text: string): void;
}

export interface PageParts {
  readonly main: Surface;
  readonly tools: HTMLElement;
  readonly panes: ReadonlyMap<string, HTMLElement>;
}

export interface PageFrame {
  readonly encoder: GPUCommandEncoder;
  readonly program: Program;
  readonly scene: Scene;
  readonly groups: Groups;
  readonly values: FrameValues;
  readonly width: number;
  readonly height: number;
  readonly fresh: boolean;
  readonly advance: boolean;
}

export interface PaneInfo {
  readonly id: string;
  readonly label: string;
}

export interface ShaderPage {
  readonly options?: SceneOptions;
  readonly panes: readonly PaneInfo[];
  readonly offline?: boolean;
  timed?(): boolean;
  mount(parts: PageParts, ctx: PageContext): void;
  start?(gpu: Gpu, scene: Scene): Promise<void>;
  resolution(main: Surface): readonly [number, number];
  apply(preset: ShaderPreset): void;
  built?(program: Program): Promise<void>;
  resize?(): void;
  open?(pane: string): void;
  frame?(frame: PageFrame): void;
  paint(): void;
  inspect?(probe: Probe): Promise<void>;
  hit?(x: number, y: number): readonly [number, number] | null;
  keys?(dx: number, dy: number, far: boolean): boolean;
  picked?(): string;
  focus?(ids: readonly string[], on: boolean): void;
  clear?(reason: string): void;
  label(): string;
}
