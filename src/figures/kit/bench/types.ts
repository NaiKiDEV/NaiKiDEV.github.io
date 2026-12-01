import type { Intersection, Object3D, PerspectiveCamera, Ray, Scene, Vector3 } from "three";

export type Vec3 = readonly [number, number, number];

export interface BenchView {
  radius: number;
  target?: Vec3;
  fov?: number;
  padding?: number;
  yaw?: number;
  pitch?: number;
  minPitch?: number;
  maxPitch?: number;
  orbit?: boolean;
}

export interface BenchSize {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
}

export interface BenchFit {
  radius: number;
  offset?: number;
}

export interface BenchOrbit {
  readonly yaw: number;
  readonly pitch: number;
  turnTo(yaw: number, pitch: number, options?: { instant?: boolean }): void;
  nudge(dYaw: number, dPitch: number): void;
  zoomTo(fit: BenchFit | null, options?: { instant?: boolean }): void;
}

export interface DragHandlers {
  start?(hit: Intersection): void;
  move(ray: Ray): void;
  end?(): void;
  hover?(over: boolean): void;
}

export interface BenchPointer {
  readonly over: boolean;
  readonly dragging: boolean;
  ray(): Ray | null;
  pick(objects: readonly Object3D[]): Intersection | null;
  draggable(objects: Object3D | readonly Object3D[], handlers: DragHandlers): () => void;
  tappable(objects: Object3D | readonly Object3D[], onTap: (hit: Intersection) => void): () => void;
}

export interface BenchContext {
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly canvas: HTMLCanvasElement;
  readonly size: BenchSize;
  readonly reducedMotion: boolean;
  readonly orbit: BenchOrbit;
  readonly pointer: BenchPointer;
  invalidate(): void;
  project(point: Vector3): { x: number; y: number; inFront: boolean };
}

export interface BenchScene<P> {
  sync?(props: P): void;
  frame?(dt: number, time: number): boolean | void;
  resize?(size: BenchSize): void;
  dispose?(): void;
}

export interface BenchSpec<P> {
  view: BenchView;
  keys?: string;
  build(ctx: BenchContext): BenchScene<P>;
}
