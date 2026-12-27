export const LIFE = 2.4;
export const GRAVITY = 2.6;
export const FLOOR = -0.6;
export const PARTICLE_FLOATS = 8;
export const VALUE_COUNT = 4096;
export const BLOCK = 256;

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function quad(): Float32Array {
  const v = (x: number, y: number): number[] => [x, y, 0, 0, 0, 1, (x + 1) / 2, (1 - y) / 2];
  return new Float32Array([...v(-1, -1), ...v(1, -1), ...v(1, 1), ...v(-1, -1), ...v(1, 1), ...v(-1, 1)]);
}

export function particles(cells: number): Float32Array {
  const out = new Float32Array(cells * 4);
  const count = Math.floor(cells / 2);
  const random = seeded(7);
  for (let i = 0; i < count; i++) {
    const angle = random() * Math.PI * 2;
    const speed = 0.1 + 0.25 * random();
    const up = 2.2 + 0.4 * random();
    const age = random() * LIFE;
    let vx = Math.cos(angle) * speed;
    let vy = up;
    let vz = Math.sin(angle) * speed;
    let x = 0;
    let y = FLOOR;
    let z = 0;
    const step = 1 / 60;
    for (let t = 0; t < age; t += step) {
      vy -= GRAVITY * step;
      x += vx * step;
      y += vy * step;
      z += vz * step;
      if (y < FLOOR) {
        y = FLOOR;
        vx *= 0.6;
        vy *= -0.4;
        vz *= 0.6;
      }
    }
    out.set([x, y, z, age, vx, vy, vz, 0], i * PARTICLE_FLOATS);
  }
  return out;
}

export function rings(size = 256): { width: number; height: number; pixels: Uint8Array } {
  const pixels = new Uint8Array(size * size * 4);
  const low = [48, 66, 84];
  const high = [226, 205, 170];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [dx, dy] = [x + 0.5 - size / 2, y + 0.5 - size / 2];
      const t = 0.5 + 0.5 * Math.cos((Math.PI * (dx * dx + dy * dy)) / (size * 5));
      const i = (y * size + x) * 4;
      for (let k = 0; k < 3; k++) pixels[i + k] = Math.round(low[k]! + (high[k]! - low[k]!) * t);
      pixels[i + 3] = 255;
    }
  }
  return { width: size, height: size, pixels };
}

let valueCache: Uint32Array | null = null;

export function values(): Uint32Array {
  if (valueCache) return valueCache;
  const out = new Uint32Array(VALUE_COUNT);
  const random = seeded(11);
  for (let i = 0; i < VALUE_COUNT; i++) {
    const block = Math.floor(i / BLOCK);
    const top = 6 + ((block * 5) % 11);
    out[i] = Math.floor(random() * top);
  }
  valueCache = out;
  return out;
}
