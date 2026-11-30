
import type { BufferGeometry, Camera, Group, LineSegments, Mesh, Object3D, Vector3 } from "three";

export type Vec3 = readonly [number, number, number];

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type PieceShape =
  | { kind: "block"; size: Vec3 }
  | { kind: "drum"; radius: number; height: number }
  | { kind: "membrane"; size: Vec3; ports: readonly Vec3[] }
  | { kind: "window"; size: Vec3; tiles: readonly Rect[] }
  | { kind: "screen"; size: Vec3 }
  | { kind: "cluster"; parts: readonly ClusterPart[] }
  | { kind: "dome"; radius: number }
  | { kind: "custom"; build: (kit: Kit) => CustomBuild };


export interface KitSolidOptions {
  at?: Vec3;
  rotate?: Vec3;
  tone?: number;
  inner?: boolean;
  glass?: boolean;
  pickable?: boolean;
  noEdges?: boolean;
  edgeAngle?: number;
  castShadow?: boolean;
}

export interface Kit {
  readonly group: Group;
  solid(geometry: BufferGeometry, options?: KitSolidOptions): Mesh;
  box(size: Vec3, options?: KitSolidOptions): Mesh;
  cylinder(radius: number, height: number, options?: KitSolidOptions & { segments?: number }): Mesh;
  lines(points: readonly number[], options?: { opacity?: number; inner?: boolean; dash?: number }): LineSegments;
  indicator(at: Vec3, options?: { size?: number }): { pulse(strength?: number): void };
  inside(name: string, at: Vec3): void;
  animate(fn: (dt: number, time: number) => void): void;
  onArrive(fn: (flowId: string) => void): void;
  onDepart(fn: (flowId: string) => void): void;
  readonly reducedMotion: boolean;
}

export interface TileControl {
  set(tiles: readonly Rect[], fade?: readonly number[]): void;
  frame(index: number): { center: [number, number, number]; w: number; h: number };
}

export interface CustomBuild {
  top: number;
  tiles?: TileControl;
}

export interface ClusterPart {
  name: string;
  offset: Vec3;
  shape: { kind: "block"; size: Vec3 } | { kind: "drum"; radius: number; height: number } | { kind: "frames"; size: Vec3; count: number };
}

export interface PieceSpec {
  id: string;
  position: Vec3;
  shape: PieceShape;
  external?: boolean;
  plain?: boolean;
  labelAt?: Vec3;
  inside?: readonly string[];
}

export interface ChamberSpec {
  id: string;
  label: string;
  center: Vec3;
  size: Vec3;
}

export type FlowKind = "call" | "event" | "stream";

export interface FlowSpec {
  id: string;
  from: string;
  to: string;
  kind: FlowKind;
  path: readonly Vec3[];
  rate: number;
  burst?: number;
  speed: number;
  label?: string;
}

export interface Shot {
  position: Vec3;
  target: Vec3;
}

export interface ChapterSpec {
  decision: number;
  shot?: Shot;
  view?: Vec3;
  flows?: readonly string[];
  beat?: string;
}

export interface BeatContext {
  piece(id: string): Object3D;
  setFlowRate(id: string, factor: number): void;
  setTiles(id: string, tiles: readonly Rect[], fade?: readonly number[]): void;
  tileFrame(id: string, index: number): { center: [number, number, number]; w: number; h: number };
  dimensions(): { set(center: readonly number[], w: number, h: number, opacity: number): void; dispose(): void };
  add(object: Object3D): void;
  pixelRatio(): number;
  reducedMotion: boolean;
}

export interface Beat {
  update(dt: number, time: number): void;
  dispose(): void;
}

export interface SceneSpec {
  slug: string;
  overview: Shot;
  chambers: readonly ChamberSpec[];
  pieces: readonly PieceSpec[];
  flows: readonly FlowSpec[];
  chapters: readonly ChapterSpec[];
  trays?: readonly { x: number; z: number; w: number; d: number; depth: number }[];
  beats?: Record<string, (ctx: BeatContext) => Beat>;
  resetBeats?: () => void;
  ambient?: (ctx: BeatContext) => Beat;
  marks?: readonly { id: string; label: string; at: Vec3 }[];
  lamp?: { position: Vec3; target: Vec3; angle: number };
  preview?: PreviewSpec;
}


export interface PreviewSpec {
  device: "window" | "phone";
  position: Vec3;
  rotationY?: number;
  tilt?: number;
  width: number;
  hides?: readonly string[];
}

export interface ShotData {
  src: string;
  width: number;
  height: number;
  alt: string;
}

export interface PageData {
  nodes: NodeText[];
  decisions: { touches: string[] }[];
  shots: ShotData[];
}


export type LabelKind = "piece" | "chamber" | "inside" | "flow" | "mark";

export interface LabelSource {
  id: string;
  text: NodeText;
  anchor: Vector3;
  kind: LabelKind;
}

export interface InspectorContent {
  id: string;
  label: string;
  sub?: string;
  note?: string;
  inside: readonly string[];
  anchor: Vector3;
}

export type PreviewAction = "open" | "close" | "next" | "prev";

export interface ScreenInsets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export interface OverlayApi {
  setLabels(sources: readonly LabelSource[]): void;
  place(camera: Camera, width: number, height: number, emphasis: ReadonlyMap<string, number>, hidden: ReadonlySet<string>): void;
  setChapter(index: number | null, anchor?: Vector3 | null): void;
  setInspector(content: InspectorContent | null): void;
  setPreview(state: { index: number; count: number; alt: string } | null): void;
  insets(): ScreenInsets;
  onChapter(handler: (index: number | null) => void): void;
  onChapterPreview(handler: (index: number | null) => void): void;
  onInspect(handler: (id: string | null) => void): void;
  onHover(handler: (id: string | null) => void): void;
  onPreview(handler: (action: PreviewAction) => void): void;
  dispose(): void;
}

export interface NodeText {
  id: string;
  label: string;
  sub?: string;
  role?: string;
}
