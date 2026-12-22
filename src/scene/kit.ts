
import {
  Box3,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  DoubleSide,
  EdgesGeometry,
  Float32BufferAttribute,
  LineSegments,
  Mesh,
  Vector3,
  type Group,
  type Material,
  type MeshLambertMaterial,
  type Object3D,
} from "three";
import { ACCENT, INK, indicatorMaterial, lineMaterial, surfaceMaterial, type IndicatorMaterial, type LineMaterial } from "./materials";
import { signalMaterial, signalMesh } from "./signals";
import type { Kit, KitSolidOptions, Rect, TileControl, Vec3 } from "./types";

const EDGE_ANGLE = 28;
const DEFAULT_TONE = 0.6;
const LINE_OPACITY = 0.9;
const HIDDEN_OPACITY = 0.08;
const GLASS_OPACITY = 0.14;
const DEFAULT_SEGMENTS = 40;
const LAMP_SIZE = 0.07;
const LAMP_FADE = 2.6;
export const TILE_GAP = 0.16;
export const TILE_DEPTH = 0.22;

export interface PieceLook {
  focus: number;
  ghost: number;
  hover: number;
  xray: number;
}

interface Part {
  mesh: Mesh;
  surface: MeshLambertMaterial;
  baseTone: number;
  lines: LineMaterial | null;
  hidden: LineMaterial | null;
  inner: boolean;
  glass: boolean;
  baseScale: Vector3;
}

interface Detail {
  object: LineSegments;
  material: LineMaterial;
  opacity: number;
  inner: boolean;
}

interface Lamp {
  at: Vec3;
  size: number;
  level: number;
}

export interface Assembly {
  readonly kit: Kit;
  readonly pickables: Mesh[];
  finish(): void;
  applyLook(look: PieceLook): void;
  tick(dt: number): void;
  arrive(flowId: string): void;
  depart(flowId: string): void;
  bounds(target: Box3, within?: Object3D): Box3;
}

function inside(object: Object3D, root: Object3D): boolean {
  for (let o: Object3D | null = object; o; o = o.parent) if (o === root) return true;
  return false;
}

export function lineGeometry(points: readonly number[]): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(points, 3));
  return g;
}

export function rectOutline(x: number, y: number, z: number, w: number, d: number): number[] {
  const [x0, x1, z0, z1] = [x - w / 2, x + w / 2, z - d / 2, z + d / 2];
  return [x0, y, z0, x1, y, z0, x1, y, z0, x1, y, z1, x1, y, z1, x0, y, z1, x0, y, z1, x0, y, z0];
}

export function ring(r: number, y: number, segments: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const b = ((i + 1) / segments) * Math.PI * 2;
    out.push(Math.cos(a) * r, y, Math.sin(a) * r, Math.cos(b) * r, y, Math.sin(b) * r);
  }
  return out;
}

function keylines(edgeGeometry: BufferGeometry, material: Material): LineSegments {
  const lines = new LineSegments(edgeGeometry, material);
  lines.computeLineDistances();
  return lines;
}

function shown(object: Object3D, root: Object3D): boolean {
  for (let o: Object3D | null = object; o; o = o.parent) {
    if (!o.visible) return false;
    if (o === root) return true;
  }
  return true;
}

function lampMesh(lamps: readonly Lamp[], material: IndicatorMaterial): { mesh: Mesh; levels: BufferAttribute } {
  const n = lamps.length;
  const position = new Float32Array(n * 12);
  const corner = new Float32Array(n * 8);
  const size = new Float32Array(n * 4);
  const level = new Float32Array(n * 4);
  const index: number[] = [];
  const corners = [-1, -1, 1, -1, 1, 1, -1, 1];
  lamps.forEach((lamp, i) => {
    for (let c = 0; c < 4; c++) {
      position.set(lamp.at, (i * 4 + c) * 3);
      corner[(i * 4 + c) * 2] = corners[c * 2];
      corner[(i * 4 + c) * 2 + 1] = corners[c * 2 + 1];
      size[i * 4 + c] = lamp.size;
    }
    const v = i * 4;
    index.push(v, v + 1, v + 2, v, v + 2, v + 3);
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  geometry.setAttribute("aCorner", new BufferAttribute(corner, 2));
  geometry.setAttribute("aSize", new BufferAttribute(size, 1));
  const levels = new BufferAttribute(level, 1);
  geometry.setAttribute("aLevel", levels);
  geometry.setIndex(index);
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 9;
  return { mesh, levels };
}

export function createAssembly(pieceId: string, group: Group, options: { dash: number; reducedMotion: boolean; tint?: number; seatLamps?: boolean }): Assembly {
  const tintStrength = options.tint ?? 1;
  const parts: Part[] = [];
  const details: Detail[] = [];
  const lamps: Lamp[] = [];
  const pickables: Mesh[] = [];
  const animators: ((dt: number, time: number) => void)[] = [];
  const arrivals: ((flowId: string) => void)[] = [];
  const departures: ((flowId: string) => void)[] = [];
  let lamp: { material: IndicatorMaterial; levels: BufferAttribute } | null = null;
  let lampsDirty = false;
  let transparentNow = false;
  let time = 0;

  function solid(geometry: BufferGeometry, o: KitSolidOptions = {}): Mesh {
    const inner = o.inner ?? false;
    const glass = o.glass ?? false;
    const tone = o.tone ?? DEFAULT_TONE;
    const surface = surfaceMaterial(tone);
    if (glass) {
      surface.transparent = true;
      surface.opacity = GLASS_OPACITY;
      surface.depthWrite = false;
      surface.side = DoubleSide;
    }
    const mesh = new Mesh(geometry, surface);
    mesh.castShadow = o.castShadow ?? (!inner && !glass);
    mesh.receiveShadow = true;
    mesh.userData.piece = pieceId;
    if (glass) mesh.userData.glass = true;
    if (o.at) mesh.position.set(...o.at);
    if (o.rotate) mesh.rotation.set(...o.rotate);
    let lines: LineMaterial | null = null;
    let hidden: LineMaterial | null = null;
    if (!o.noEdges) {
      const edgeGeometry = new EdgesGeometry(geometry, o.edgeAngle ?? EDGE_ANGLE);
      lines = lineMaterial({ opacity: LINE_OPACITY, dash: options.dash });
      mesh.add(keylines(edgeGeometry, lines));
      if (!inner) {
        hidden = lineMaterial({ opacity: HIDDEN_OPACITY, dash: 0.12, hidden: true });
        mesh.add(keylines(edgeGeometry, hidden));
      }
    }
    if (inner) mesh.visible = false;
    group.add(mesh);
    if (o.pickable ?? !inner) pickables.push(mesh);
    parts.push({ mesh, surface, baseTone: tone, lines, hidden, inner, glass, baseScale: new Vector3(1, 1, 1) });
    return mesh;
  }

  const kit: Kit = {
    group,
    reducedMotion: options.reducedMotion,
    solid,
    box(size, o) {
      const [w, h, d] = size;
      return solid(new BoxGeometry(w, h, d).translate(0, h / 2, 0), o);
    },
    cylinder(radius, height, o) {
      const geometry = new CylinderGeometry(radius, radius, height, o?.segments ?? DEFAULT_SEGMENTS, 1).translate(0, height / 2, 0);
      return solid(geometry, o);
    },
    lines(points, o = {}) {
      const opacity = o.opacity ?? LINE_OPACITY;
      const material = lineMaterial({ opacity, dash: o.dash ?? options.dash });
      const object = keylines(lineGeometry(points), material);
      const inner = o.inner ?? false;
      if (inner) object.visible = false;
      group.add(object);
      details.push({ object, material, opacity, inner });
      return object;
    },
    indicator(at, o) {
      const entry: Lamp = { at, size: o?.size ?? LAMP_SIZE, level: 0 };
      lamps.push(entry);
      return {
        pulse(strength = 1) {
          entry.level = Math.max(entry.level, strength);
          lampsDirty = true;
        },
      };
    },
    animate(fn) {
      animators.push(fn);
    },
    onArrive(fn) {
      arrivals.push(fn);
    },
    onDepart(fn) {
      departures.push(fn);
    },
  };

  function finish(): void {
    for (const p of parts) p.baseScale.copy(p.mesh.scale);
    if (lamps.length === 0) return;
    const material = options.seatLamps ? signalMaterial() : indicatorMaterial();
    const surfaces = parts.filter((p) => !p.inner && !p.glass).map((p) => p.mesh);
    const made = options.seatLamps ? signalMesh(lamps, surfaces, group, material) : lampMesh(lamps, material);
    group.add(made.mesh);
    lamp = { material, levels: made.levels };
  }

  function applyLook(look: PieceLook): void {
    const dim = 1 - look.ghost * 0.72;
    const wantTransparent = look.xray > 0.01;
    const tint = Math.max(look.focus, look.hover * 0.5) * tintStrength;
    const amber = Math.max(look.focus, look.hover);
    const glow = look.focus * 0.05 * tintStrength;
    for (const p of parts) {
      const s = p.surface;
      const tone = p.baseTone * dim * (p.inner ? 1 : 1 - look.xray * 0.55);
      s.color.setRGB(tone * (1 + (ACCENT.x * 1.15 - 1) * tint), tone * (1 + (ACCENT.y * 1.0 - 1) * tint), tone * 0.97 * (1 + (ACCENT.z * 0.5 - 1) * tint));
      s.emissive.setRGB(glow * ACCENT.x, glow * ACCENT.y, glow * ACCENT.z * 0.4);
      if (!p.glass && wantTransparent !== transparentNow) {
        s.transparent = wantTransparent && !p.inner;
        s.depthWrite = !s.transparent;
        s.needsUpdate = true;
      }
      if (!p.inner && !p.glass) s.opacity = 1 - look.xray * 0.8;
      if (p.inner) {
        p.mesh.visible = look.xray > 0.02;
        p.mesh.scale.copy(p.baseScale).multiplyScalar(0.6 + 0.4 * look.xray);
      }
      if (p.lines) {
        p.lines.uniforms.uColor.value.copy(INK).lerp(ACCENT, amber);
        p.lines.uniforms.uOpacity.value = (LINE_OPACITY - look.ghost * 0.65) * (p.inner ? look.xray : 1);
      }
      if (p.hidden) {
        p.hidden.uniforms.uColor.value.copy(INK).lerp(ACCENT, amber);
        p.hidden.uniforms.uOpacity.value = (HIDDEN_OPACITY + look.xray * 0.5 + look.focus * 0.12) * (1 - look.ghost * 0.8);
      }
    }
    for (const d of details) {
      d.material.uniforms.uColor.value.copy(INK).lerp(ACCENT, amber);
      d.material.uniforms.uOpacity.value = d.opacity * (1 - look.ghost * 0.72) * (d.inner ? look.xray : 1);
      if (d.inner) d.object.visible = look.xray > 0.02;
    }
    if (lamp) lamp.material.uniforms.uDim.value = 1 - look.ghost * 0.8;
    transparentNow = wantTransparent;
  }

  function tick(dt: number): void {
    time += dt;
    for (let i = 0; i < animators.length; i++) {
      try {
        animators[i](dt, time);
      } catch (error: unknown) {
        console.error(`Piece "${pieceId}" stopped an animation that failed.`, error);
        animators.splice(i--, 1);
      }
    }
    if (!lamp || !lampsDirty) return;
    const fade = Math.exp(-dt * LAMP_FADE);
    let lit = false;
    const levels = lamp.levels;
    lamps.forEach((l, i) => {
      l.level = l.level < 0.005 ? 0 : l.level * fade;
      if (l.level > 0) lit = true;
      for (let c = 0; c < 4; c++) levels.setX(i * 4 + c, l.level);
    });
    levels.needsUpdate = true;
    lampsDirty = lit;
  }

  function notify(handlers: readonly ((flowId: string) => void)[], flowId: string, what: string): void {
    for (const handler of handlers) {
      try {
        handler(flowId);
      } catch (error: unknown) {
        console.error(`Piece "${pieceId}" failed to handle ${what} on "${flowId}".`, error);
      }
    }
  }
  const arrive = (flowId: string): void => notify(arrivals, flowId, "an arrival");
  const depart = (flowId: string): void => notify(departures, flowId, "a departure");

  const partBox = new Box3();
  function bounds(target: Box3, within?: Object3D): Box3 {
    target.makeEmpty();
    group.updateWorldMatrix(true, true);
    for (const p of parts) {
      if (p.inner || !shown(p.mesh, group) || (within && !inside(p.mesh, within))) continue;
      const g = p.mesh.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      if (g.boundingBox) target.union(partBox.copy(g.boundingBox).applyMatrix4(p.mesh.matrixWorld));
    }
    return target;
  }

  return { kit, pickables, finish, applyLook, tick, arrive, depart, bounds };
}

export interface Pane {
  holder: Object3D;
  overlay?: Object3D;
  layout?(w: number, h: number): void;
}

export function paneTiles(
  kit: Kit,
  area: { w: number; h: number; y: number; z: number },
  rects: readonly Rect[],
  makePane: (index: number) => Pane,
): TileControl {
  const tiles = rects.map((rect, i) => ({ ...makePane(i), rect: { ...rect }, target: { ...rect }, fade: 1, targetFade: 1, laidW: -1, laidH: -1 }));
  function place(t: (typeof tiles)[number]): void {
    const tw = Math.max(t.rect.w * area.w - TILE_GAP, 0.001);
    const th = Math.max(t.rect.h * area.h - TILE_GAP, 0.001);
    const s = 0.4 + 0.6 * t.fade;
    t.holder.position.set((t.rect.x + t.rect.w / 2 - 0.5) * area.w, area.y + (t.rect.y + t.rect.h / 2) * area.h, area.z);
    t.holder.scale.set(tw * s, th * s, Math.max(t.fade, 0.001));
    t.holder.visible = t.fade > 0.02;
    if (!t.overlay) return;
    t.overlay.position.copy(t.holder.position);
    t.overlay.scale.set(s, s, Math.max(t.fade, 0.001));
    t.overlay.visible = t.holder.visible;
    if (t.layout && t.overlay.visible && (Math.abs(tw - t.laidW) > 1e-3 || Math.abs(th - t.laidH) > 1e-3)) {
      t.laidW = tw;
      t.laidH = th;
      t.layout(tw, th);
    }
  }
  tiles.forEach(place);
  kit.animate((dt) => {
    const k = 1 - Math.exp(-dt * 6);
    for (const t of tiles) {
      t.rect.x += (t.target.x - t.rect.x) * k;
      t.rect.y += (t.target.y - t.rect.y) * k;
      t.rect.w += (t.target.w - t.rect.w) * k;
      t.rect.h += (t.target.h - t.rect.h) * k;
      t.fade += (t.targetFade - t.fade) * k;
      place(t);
    }
  });
  const local = new Vector3();
  return {
    set(next, fade) {
      next.forEach((rect, i) => {
        const t = tiles[i];
        if (!t) return;
        t.target = { ...rect };
        t.targetFade = fade?.[i] ?? 1;
      });
    },
    frame(index) {
      const t = tiles[index];
      if (!t) throw new Error(`no tile ${index}`);
      local.set((t.target.x + t.target.w / 2 - 0.5) * area.w, area.y + (t.target.y + t.target.h / 2) * area.h, area.z + TILE_DEPTH);
      kit.group.updateWorldMatrix(true, false);
      const world = local.applyMatrix4(kit.group.matrixWorld);
      return { center: [world.x, world.y, world.z], w: t.target.w * area.w - TILE_GAP, h: t.target.h * area.h - TILE_GAP };
    },
  };
}
