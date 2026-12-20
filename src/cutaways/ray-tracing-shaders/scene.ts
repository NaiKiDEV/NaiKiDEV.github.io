type V3 = [number, number, number];

export interface BoxNode {
  readonly lo: V3;
  readonly hi: V3;
  readonly first: number;
  readonly count: number;
}

export interface BlasModel {
  readonly name: string;
  readonly kind: "triangles" | "boxes";
  readonly opaque: boolean;
  readonly root: number;
  readonly nodes: readonly number[];
  readonly firstTriangle: number;
  readonly primitives: number;
}

export interface InstanceModel {
  readonly name: string;
  readonly blas: number;
  readonly hitGroupOffset: number;
  readonly mask: number;
  readonly objectToWorld: Float32Array;
  readonly worldToObject: Float32Array;
}

export interface SceneModel {
  readonly nodes: readonly BoxNode[];
  readonly topNodes: readonly number[];
  readonly blases: readonly BlasModel[];
  readonly instances: readonly InstanceModel[];
  readonly triangles: number;
  readonly buffers: { readonly nodes: ArrayBuffer; readonly triangles: ArrayBuffer; readonly blases: ArrayBuffer; readonly instances: ArrayBuffer };
}

export const TEXTURE = [384, 384] as const;
export const WORKGROUP = 8;

interface Tri {
  readonly p: [V3, V3, V3];
  readonly n: [V3, V3, V3];
}

interface Item {
  readonly lo: V3;
  readonly hi: V3;
  readonly c: V3;
  readonly index: number;
}

function torus(major: number, minor: number, around: number, tube: number): Tri[] {
  const at = (i: number, j: number): { p: V3; n: V3 } => {
    const u = (i / around) * Math.PI * 2;
    const v = (j / tube) * Math.PI * 2;
    const n: V3 = [Math.cos(v) * Math.cos(u), Math.sin(v), Math.cos(v) * Math.sin(u)];
    return { p: [(major + minor * Math.cos(v)) * Math.cos(u), minor * Math.sin(v), (major + minor * Math.cos(v)) * Math.sin(u)], n };
  };
  const out: Tri[] = [];
  for (let i = 0; i < around; i++) {
    for (let j = 0; j < tube; j++) {
      const a = at(i, j);
      const b = at(i + 1, j);
      const c = at(i + 1, j + 1);
      const d = at(i, j + 1);
      out.push({ p: [a.p, c.p, b.p], n: [a.n, c.n, b.n] }, { p: [a.p, d.p, c.p], n: [a.n, d.n, c.n] });
    }
  }
  return out;
}

function quad(): Tri[] {
  const up: V3 = [0, 1, 0];
  const a: V3 = [-1, 0, -1];
  const b: V3 = [1, 0, -1];
  const c: V3 = [1, 0, 1];
  const d: V3 = [-1, 0, 1];
  return [
    { p: [a, c, b], n: [up, up, up] },
    { p: [a, d, c], n: [up, up, up] },
  ];
}

function identity(): Float32Array {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

function mul(a: Float32Array, b: Float32Array): Float32Array {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + r]! * b[c * 4 + k]!;
      out[c * 4 + r] = s;
    }
  }
  return out;
}

function rotX(angle: number): Float32Array {
  const m = identity();
  m[5] = Math.cos(angle);
  m[6] = Math.sin(angle);
  m[9] = -Math.sin(angle);
  m[10] = Math.cos(angle);
  return m;
}

function rotY(angle: number): Float32Array {
  const m = identity();
  m[0] = Math.cos(angle);
  m[2] = -Math.sin(angle);
  m[8] = Math.sin(angle);
  m[10] = Math.cos(angle);
  return m;
}

function scale(s: number): Float32Array {
  const m = identity();
  m[0] = m[5] = m[10] = s;
  return m;
}

function move(x: number, y: number, z: number): Float32Array {
  const m = identity();
  m[12] = x;
  m[13] = y;
  m[14] = z;
  return m;
}

function invertRigid(m: Float32Array): Float32Array {
  const s2 = m[0]! * m[0]! + m[1]! * m[1]! + m[2]! * m[2]!;
  const out = identity();
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) out[c * 4 + r] = m[r * 4 + c]! / s2;
  }
  for (let r = 0; r < 3; r++) out[12 + r] = -(out[r]! * m[12]! + out[4 + r]! * m[13]! + out[8 + r]! * m[14]!);
  return out;
}

function apply(m: Float32Array, p: V3): V3 {
  return [
    m[0]! * p[0] + m[4]! * p[1] + m[8]! * p[2] + m[12]!,
    m[1]! * p[0] + m[5]! * p[1] + m[9]! * p[2] + m[13]!,
    m[2]! * p[0] + m[6]! * p[1] + m[10]! * p[2] + m[14]!,
  ];
}

function bounds(items: readonly { lo: V3; hi: V3 }[]): { lo: V3; hi: V3 } {
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const it of items) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k]!, it.lo[k]!);
      hi[k] = Math.max(hi[k]!, it.hi[k]!);
    }
  }
  return { lo, hi };
}

interface Built {
  nodes: { lo: V3; hi: V3; left: number; first: number; count: number }[];
  order: number[];
}

function buildTree(items: Item[], leafSize: number): Built {
  const nodes: Built["nodes"] = [{ lo: [0, 0, 0], hi: [0, 0, 0], left: -1, first: 0, count: 0 }];
  const order: number[] = [];
  const split = (at: number, list: Item[]): void => {
    const b = bounds(list);
    if (list.length <= leafSize) {
      nodes[at] = { ...b, left: -1, first: order.length, count: list.length };
      for (const it of list) order.push(it.index);
      return;
    }
    const cb = bounds(list.map((it) => ({ lo: it.c, hi: it.c })));
    const ext = [cb.hi[0] - cb.lo[0], cb.hi[1] - cb.lo[1], cb.hi[2] - cb.lo[2]];
    const axis = ext[0]! >= ext[1]! && ext[0]! >= ext[2]! ? 0 : ext[1]! >= ext[2]! ? 1 : 2;
    const sorted = [...list].sort((p, q) => p.c[axis]! - q.c[axis]! || p.index - q.index);
    const mid = Math.ceil(sorted.length / 2);
    const left = nodes.length;
    nodes.push({ lo: [0, 0, 0], hi: [0, 0, 0], left: -1, first: 0, count: 0 }, { lo: [0, 0, 0], hi: [0, 0, 0], left: -1, first: 0, count: 0 });
    nodes[at] = { ...b, left, first: 0, count: 0 };
    split(left, sorted.slice(0, mid));
    split(left + 1, sorted.slice(mid));
  };
  split(0, items);
  return { nodes, order };
}

function triItem(t: Tri, index: number): Item {
  const b = bounds(t.p.map((p) => ({ lo: p, hi: p })));
  return { ...b, c: [(b.lo[0] + b.hi[0]) / 2, (b.lo[1] + b.hi[1]) / 2, (b.lo[2] + b.hi[2]) / 2], index };
}

const GEOMETRY_TRIANGLES = 0;
const GEOMETRY_BOXES = 1;
const GEOMETRY_OPAQUE = 1;

let cached: SceneModel | null = null;

export function sceneModel(): SceneModel {
  if (cached) return cached;
  const sources: { name: string; kind: "triangles" | "boxes"; opaque: boolean; tris: Tri[] }[] = [
    { name: "plane", kind: "triangles", opaque: true, tris: quad() },
    { name: "ring", kind: "triangles", opaque: true, tris: torus(0.6, 0.22, 16, 8) },
    { name: "panel", kind: "triangles", opaque: false, tris: quad() },
    { name: "sphere", kind: "boxes", opaque: true, tris: [] },
  ];

  const half = Math.PI / 2;
  const placed: { name: string; blas: number; offset: number; m: Float32Array }[] = [
    { name: "ground", blas: 0, offset: 0, m: scale(9) },
    { name: "ring", blas: 1, offset: 0, m: mul(move(-1.6, 0.82, 0.3), mul(rotY(0.5), rotX(half))) },
    { name: "ring", blas: 1, offset: 0, m: mul(move(0.15, 0.22, 1.5), rotY(0.3)) },
    { name: "panel", blas: 2, offset: 2, m: mul(move(1.45, 0.66, -0.35), mul(rotY(0.3), mul(rotX(half), scale(0.66)))) },
    { name: "sphere", blas: 3, offset: 4, m: mul(move(-0.35, 0.78, -0.55), scale(0.78)) },
  ];

  const allNodes: BoxNode[] = [];
  const triData: Tri[] = [];
  const blases: BlasModel[] = [];

  const topCount = placed.length * 2 - 1;
  for (let i = 0; i < topCount; i++) allNodes.push({ lo: [0, 0, 0], hi: [0, 0, 0], first: 0, count: 0 });

  for (const src of sources) {
    const base = allNodes.length;
    const firstTriangle = triData.length;
    let built: Built;
    let primitives: number;
    if (src.kind === "triangles") {
      built = buildTree(src.tris.map(triItem), 2);
      for (const i of built.order) triData.push(src.tris[i]!);
      primitives = src.tris.length;
    } else {
      built = { nodes: [{ lo: [-1, -1, -1], hi: [1, 1, 1], left: -1, first: 0, count: 1 }], order: [0] };
      primitives = 1;
    }
    const ids: number[] = [];
    built.nodes.forEach((n, k) => {
      allNodes.push({ lo: n.lo, hi: n.hi, first: n.left >= 0 ? base + n.left : n.first, count: n.left >= 0 ? 0 : n.count });
      ids.push(base + k);
    });
    blases.push({ name: src.name, kind: src.kind, opaque: src.opaque, root: base, nodes: ids, firstTriangle, primitives });
  }

  const instances: InstanceModel[] = placed.map((p) => ({ name: p.name, blas: p.blas, hitGroupOffset: p.offset, mask: 0xff, objectToWorld: p.m, worldToObject: invertRigid(p.m) }));

  const worldBoxes: Item[] = instances.map((inst, index) => {
    const root = allNodes[blases[inst.blas]!.root]!;
    const corners: { lo: V3; hi: V3 }[] = [];
    for (let k = 0; k < 8; k++) {
      const p = apply(inst.objectToWorld, [k & 1 ? root.hi[0] : root.lo[0], k & 2 ? root.hi[1] : root.lo[1], k & 4 ? root.hi[2] : root.lo[2]]);
      corners.push({ lo: p, hi: p });
    }
    const b = bounds(corners);
    return { ...b, c: [(b.lo[0] + b.hi[0]) / 2, (b.lo[1] + b.hi[1]) / 2, (b.lo[2] + b.hi[2]) / 2], index };
  });
  const top = buildTree(worldBoxes, 1);
  const topNodes: number[] = [];
  top.nodes.forEach((n, k) => {
    allNodes[k] = { lo: n.lo, hi: n.hi, first: n.left >= 0 ? n.left : top.order[n.first]!, count: n.left >= 0 ? 0 : 1 };
    topNodes.push(k);
  });

  const nodeBuf = new ArrayBuffer(allNodes.length * 32);
  const nf = new Float32Array(nodeBuf);
  const nu = new Uint32Array(nodeBuf);
  allNodes.forEach((n, i) => {
    nf.set(n.lo, i * 8);
    nu[i * 8 + 3] = n.first;
    nf.set(n.hi, i * 8 + 4);
    nu[i * 8 + 7] = n.count;
  });

  const triBuf = new ArrayBuffer(Math.max(1, triData.length) * 96);
  const tf = new Float32Array(triBuf);
  triData.forEach((t, i) => {
    const o = i * 24;
    tf.set(t.p[0], o);
    tf.set(t.p[1], o + 4);
    tf.set(t.p[2], o + 8);
    tf.set(t.n[0], o + 12);
    tf.set(t.n[1], o + 16);
    tf.set(t.n[2], o + 20);
  });

  const blasBuf = new ArrayBuffer(blases.length * 16);
  const bu = new Uint32Array(blasBuf);
  blases.forEach((b, i) => {
    bu[i * 4] = b.root;
    bu[i * 4 + 1] = b.firstTriangle;
    bu[i * 4 + 2] = b.kind === "triangles" ? GEOMETRY_TRIANGLES : GEOMETRY_BOXES;
    bu[i * 4 + 3] = b.opaque ? GEOMETRY_OPAQUE : 0;
  });

  const instBuf = new ArrayBuffer(instances.length * 144);
  const iff = new Float32Array(instBuf);
  const iu = new Uint32Array(instBuf);
  instances.forEach((inst, i) => {
    const o = i * 36;
    iff.set(inst.objectToWorld, o);
    iff.set(inst.worldToObject, o + 16);
    iu[o + 32] = inst.blas;
    iu[o + 33] = inst.mask;
    iu[o + 34] = inst.hitGroupOffset;
  });

  cached = { nodes: allNodes, topNodes, blases, instances, triangles: triData.length, buffers: { nodes: nodeBuf, triangles: triBuf, blases: blasBuf, instances: instBuf } };
  return cached;
}

export function panelImage(): { width: number; height: number; pixels: Uint8Array } {
  const size = 256;
  const tiles = 8;
  const cell = size / tiles;
  const pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const odd = (Math.floor(x / cell) + Math.floor(y / cell)) % 2 === 1;
      const edge = x % cell === 0 || y % cell === 0;
      const c = edge ? [70, 76, 82] : odd ? [216, 195, 160] : [92, 102, 112];
      const hx = ((x + cell) % (cell * 2)) - cell + 0.5;
      const hy = ((y + cell) % (cell * 2)) - cell + 0.5;
      const hole = Math.hypot(hx, hy) < cell * 0.78;
      const i = (y * size + x) * 4;
      pixels[i] = c[0]!;
      pixels[i + 1] = c[1]!;
      pixels[i + 2] = c[2]!;
      pixels[i + 3] = hole ? 0 : 255;
    }
  }
  return { width: size, height: size, pixels };
}
