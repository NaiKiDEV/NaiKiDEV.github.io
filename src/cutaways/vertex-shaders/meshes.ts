type V3 = [number, number, number];

interface Corner {
  readonly p: V3;
  readonly n: V3;
  readonly uv: readonly [number, number];
}

function sub(a: V3, b: V3): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function dot(a: V3, b: V3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function triangle(out: Corner[], a: Corner, b: Corner, c: Corner): void {
  const face = cross(sub(b.p, a.p), sub(c.p, a.p));
  const n: V3 = [a.n[0] + b.n[0] + c.n[0], a.n[1] + b.n[1] + c.n[1], a.n[2] + b.n[2] + c.n[2]];
  if (dot(face, n) >= 0) out.push(a, b, c);
  else out.push(a, c, b);
}

function pack(corners: readonly Corner[]): Float32Array {
  const out = new Float32Array(corners.length * 8);
  corners.forEach((c, i) => out.set([...c.p, ...c.n, ...c.uv], i * 8));
  return out;
}

export function grid(size = 2.6, cells = 32): Float32Array {
  const out: Corner[] = [];
  const at = (i: number, j: number): Corner => ({
    p: [(i / cells - 0.5) * size, 0, (j / cells - 0.5) * size],
    n: [0, 1, 0],
    uv: [i / cells, j / cells],
  });
  for (let i = 0; i < cells; i++) {
    for (let j = 0; j < cells; j++) {
      triangle(out, at(i, j), at(i, j + 1), at(i + 1, j + 1));
      triangle(out, at(i, j), at(i + 1, j + 1), at(i + 1, j));
    }
  }
  return pack(out);
}

const TUBE = { radius: 0.2, bottom: -0.95, top: 0.85, rings: 24, around: 16 } as const;

function tubeCorners(): Corner[] {
  const { radius, bottom, top, rings, around } = TUBE;
  const out: Corner[] = [];
  const side = (i: number, j: number): Corner => {
    const a = (j / around) * Math.PI * 2;
    const y = bottom + ((top - bottom) * i) / rings;
    return { p: [Math.cos(a) * radius, y, Math.sin(a) * radius], n: [Math.cos(a), 0, Math.sin(a)], uv: [j / around, i / rings] };
  };
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < around; j++) {
      triangle(out, side(i, j), side(i + 1, j), side(i + 1, j + 1));
      triangle(out, side(i, j), side(i + 1, j + 1), side(i, j + 1));
    }
  }
  for (const [y, ny] of [
    [bottom, -1],
    [top, 1],
  ] as const) {
    const centre: Corner = { p: [0, y, 0], n: [0, ny, 0], uv: [0.5, 0.5] };
    for (let j = 0; j < around; j++) {
      const a0 = (j / around) * Math.PI * 2;
      const a1 = ((j + 1) / around) * Math.PI * 2;
      const rim = (a: number): Corner => ({ p: [Math.cos(a) * radius, y, Math.sin(a) * radius], n: [0, ny, 0], uv: [0.5 + Math.cos(a) / 2, 0.5 + Math.sin(a) / 2] });
      triangle(out, centre, rim(a0), rim(a1));
    }
  }
  return out;
}

export function tube(): Float32Array {
  return pack(tubeCorners());
}

function smooth(edge0: number, edge1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function skin(): ArrayBuffer {
  const corners = tubeCorners();
  const bytes = new ArrayBuffer(corners.length * 32);
  const joints = new Uint32Array(bytes);
  const weights = new Float32Array(bytes);
  corners.forEach((c, i) => {
    const y = c.p[1];
    const toElbow = smooth(-0.3, 0.05, y);
    const toWrist = smooth(0.25, 0.55, y);
    const list: [number, number][] = [
      [0, 1 - toElbow],
      [1, toElbow * (1 - toWrist)],
      [2, toElbow * toWrist],
    ];
    const used = list.filter(([, w]) => w > 1e-4).sort((a, b) => b[1] - a[1]);
    const total = used.reduce((s, [, w]) => s + w, 0);
    for (let k = 0; k < 4; k++) {
      const entry = used[k];
      joints[i * 8 + k] = entry ? entry[0] : 0;
      weights[i * 8 + 4 + k] = entry ? entry[1] / total : 0;
    }
  });
  return bytes;
}

export function sprites(count = 56): Float32Array {
  const out: Corner[] = [];
  let seed = 7;
  const random = (): number => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let k = 0; k < count; k++) {
    const a = (k / count) * Math.PI * 2;
    const r = 0.8 + (random() - 0.5) * 0.3;
    const centre: V3 = [Math.cos(a) * r, (random() - 0.5) * 0.35, Math.sin(a) * r];
    const corner = (u: number, v: number): Corner => ({ p: centre, n: [0, 0, 1], uv: [u, v] });
    out.push(corner(0, 0), corner(1, 0), corner(1, 1), corner(0, 0), corner(1, 1), corner(0, 1));
  }
  return pack(out);
}

export const INSTANCE_GRID = 5;

export function instances(): ArrayBuffer {
  const n = INSTANCE_GRID;
  const bytes = new ArrayBuffer(n * n * 32);
  const f = new Float32Array(bytes);
  const tints: V3[] = [
    [0.85, 0.76, 0.63],
    [0.5, 0.75, 0.85],
    [0.62, 0.8, 0.6],
    [0.8, 0.58, 0.62],
    [0.7, 0.64, 0.86],
  ];
  for (let row = 0; row < n; row++) {
    for (let col = 0; col < n; col++) {
      const i = row * n + col;
      const tint = tints[(row + col * 2) % tints.length]!;
      f.set([(col - (n - 1) / 2) * 0.4, 0, (row - (n - 1) / 2) * 0.4, 0.12 + 0.035 * ((row * 3 + col) % 3)], i * 8);
      f.set([...tint, 1], i * 8 + 4);
    }
  }
  return bytes;
}
