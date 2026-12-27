import { BoxGeometry, EdgesGeometry, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, LineSegments, Matrix4, Quaternion, ShaderMaterial, Vector3, type Group } from "three";
import { crispBlending, INK, surfaceMaterial } from "../../scene/materials";
import { clamp01, easeInOut } from "./ease";
import { FACING, GOLDEN } from "./ground";
import type { Marks, MarkRange } from "./marks";
import { PAINT } from "./palette";
import type { Part } from "./parts";
import type { Crowd, Paint } from "./types";

const PACK = 0.8;
const TALL = 1.75;
const WIDEST = 0.42;
const FLASH = 0.7;
const ROOM = 0.92;
const FEWEST = 2.4;
const OUTERMOST = 36;
const UP = new Vector3(0, 1, 0);

const edgeVertex = `
  attribute vec3 aSpot;
  attribute vec3 aSize;
  uniform vec4 uPlace;
  varying float vFade;
  void main() {
    vec3 p = position * aSize;
    float c = cos(aSpot.y);
    float s = sin(aSpot.y);
    vec3 world = vec3(c * p.x + s * p.z + aSpot.x + uPlace.x, p.y * uPlace.w, c * p.z - s * p.x + aSpot.z + uPlace.z);
    vFade = clamp(aSize.y * 2.4, 0.42, 0.9);
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

const edgeFragment = `
  uniform vec3 uInk;
  varying float vFade;
  void main() {
    gl_FragColor = vec4(uInk, vFade);
  }
`;

export interface CrowdSet {
  set(count: (key: string) => number, instant: boolean): void;
  flash(piece: string, seed: number, paint: Paint): void;
  update(dt: number, moved: boolean): boolean;
  glow(dt: number): void;
}

interface Group3 {
  def: Crowd;
  part: Part;
  range: MarkRange;
  body: InstancedMesh;
  edges: { line: LineSegments; material: ShaderMaterial; geometry: InstancedBufferGeometry; spot: InstancedBufferAttribute; size: InstancedBufferAttribute };
  from: number;
  to: number;
  t: number;
  now: number;
  stale: boolean;
  level: Float32Array;
}

function makeEdges(most: number): Group3["edges"] {
  const outline = new EdgesGeometry(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute("position", outline.getAttribute("position"));
  const spot = new InstancedBufferAttribute(new Float32Array(most * 3), 3);
  const size = new InstancedBufferAttribute(new Float32Array(most * 3), 3);
  geometry.setAttribute("aSpot", spot);
  geometry.setAttribute("aSize", size);
  const material = new ShaderMaterial({ vertexShader: edgeVertex, fragmentShader: edgeFragment, uniforms: { uPlace: { value: { x: 0, y: 0, z: 0, w: 0 } }, uInk: { value: INK.clone() } } });
  crispBlending(material, false);
  const line = new LineSegments(geometry, material);
  line.frustumCulled = false;
  return { line, material, geometry, spot, size };
}

const phoneCount = (def: Crowd, people: number): number => Math.min(Math.max(Math.round(people / def.per), 1), def.most);

const phoneWidth = (radius: number, phones: number): number => Math.min(radius * ROOM * Math.sqrt(Math.PI / Math.max(phones, FEWEST)) * 0.5, WIDEST);

function phoneSpot(radius: number, phones: number, i: number): readonly [number, number] {
  const r = phones <= 1.001 ? 0 : radius * ROOM * Math.sqrt((i + 0.5) / Math.max(phones, i + 1));
  const angle = i * GOLDEN + 0.6;
  return [Math.cos(angle) * r, Math.sin(angle) * r];
}

export function phoneTops(def: Crowd, people: number): Vector3[] {
  const count = phoneCount(def, people);
  const width = phoneWidth(def.radius, count);
  const outer = Math.min(count, OUTERMOST);
  return Array.from({ length: outer * 2 }, (_, k) => {
    const [x, z] = phoneSpot(def.radius, count, count - 1 - (k >> 1));
    return new Vector3(x + (k & 1 ? width / 2 : -width / 2), width * TALL, z);
  });
}

export function createCrowds(root: Group, marks: Marks, defs: readonly Crowd[], parts: ReadonlyMap<string, Part>, indexOf: (piece: string) => number): CrowdSet {
  const groups: Group3[] = defs.map((def) => {
    const part = parts.get(def.piece);
    if (!part) throw new Error(`no part "${def.piece}" for a crowd`);
    const body = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), surfaceMaterial(0.86), def.most);
    body.castShadow = true;
    body.receiveShadow = true;
    body.frustumCulled = false;
    body.count = 0;
    root.add(body);
    const edges = makeEdges(def.most);
    root.add(edges.line);
    return { def, part, range: marks.claim(def.most, indexOf(def.piece), "square"), body, edges, from: 0, to: 0, t: 1, now: 0, stale: true, level: new Float32Array(def.most) };
  });

  const matrix = new Matrix4();
  const turn = new Quaternion();
  const at = new Vector3();
  const scale = new Vector3();

  function pack(g: Group3): void {
    const n = Math.max(g.now, 0.001);
    const shown = Math.min(Math.ceil(n - 1e-6), g.def.most);
    const width = phoneWidth(g.def.radius, n);
    const { x, z, height } = g.part;
    for (let i = 0; i < shown; i++) {
      const born = clamp01(n - i);
      const [px, pz] = phoneSpot(g.def.radius, n, i);
      const spin = FACING + (((i * 37) % 11) / 11 - 0.5) * 0.5;
      const [w, h, d] = [width * born, width * TALL * born, Math.max(width * 0.16, 0.012)];
      at.set(px + x, 0, pz + z);
      matrix.compose(at, turn.setFromAxisAngle(UP, spin), scale.set(w, h * Math.max(height, 0.001), d));
      g.body.setMatrixAt(i, matrix);
      g.edges.spot.setXYZ(i, px, spin, pz);
      g.edges.size.setXYZ(i, w, h, d);
      const [nx, nz] = [Math.sin(spin), Math.cos(spin)];
      marks.place(g.range.start + i, {
        centre: [px + nx * d * 0.6, h * 0.5, pz + nz * d * 0.6],
        across: [(nz * w * 0.76) / 2, 0, (-nx * w * 0.76) / 2],
        up: [0, (h * 0.8) / 2, 0],
      });
    }
    g.body.count = height > 0.01 ? shown : 0;
    g.body.instanceMatrix.needsUpdate = true;
    g.edges.geometry.instanceCount = shown;
    g.edges.line.visible = height > 0.01;
    g.edges.spot.needsUpdate = true;
    g.edges.size.needsUpdate = true;
    const place = g.edges.material.uniforms.uPlace.value;
    [place.x, place.z, place.w] = [x, z, height];
  }

  return {
    set(count, instant) {
      for (const g of groups) {
        const n = phoneCount(g.def, count(g.def.count));
        g.from = g.now;
        g.to = n;
        g.t = instant || g.now === 0 ? 1 : 0;
        if (g.t === 1) g.now = n;
        g.stale = true;
      }
    },
    flash(piece, seed, paint) {
      for (const g of groups) {
        if (g.def.piece !== piece || g.now < 1) continue;
        const i = Math.floor(seed * Math.floor(g.now));
        g.level[i] = 1;
        marks.paint(g.range.start + i, PAINT[paint]);
      }
    },
    update(dt, moved) {
      let moving = false;
      for (const g of groups) {
        const packing = g.t < 1 || g.stale;
        if (g.t < 1) {
          g.t = clamp01(g.t + dt / PACK);
          g.now = g.from * (g.to / Math.max(g.from, 0.001)) ** easeInOut(g.t);
          if (g.t >= 1) g.now = g.to;
        }
        if (packing || moved) pack(g);
        g.stale = false;
        moving ||= packing;
      }
      return moving;
    },
    glow(dt) {
      for (const g of groups) {
        for (let i = 0; i < g.level.length; i++) {
          if (g.level[i] === 0) continue;
          marks.state(g.range.start + i, 1, 0, Math.min(g.level[i] * 1.6, 1));
          g.level[i] = g.level[i] < 0.02 ? 0 : g.level[i] - dt / FLASH;
          if (g.level[i] <= 0) {
            g.level[i] = 0;
            marks.state(g.range.start + i, 0, 0, 0);
          }
        }
      }
    },
  };
}
