export const WIND = { x: 0.32, z: 0.1 } as const;

export const cloudGlsl =  `
  float cloudCover(vec2 p, float t) {
    p -= vec2(${WIND.x.toFixed(3)}, ${WIND.z.toFixed(3)}) * t;
    float n = sin(p.x * 0.62 + 1.3) * cos(p.y * 0.71 - 0.4) * 0.5
            + sin(p.x * 1.37 - p.y * 0.93 + 2.1) * 0.3
            + sin(p.x * 0.31 + p.y * 1.21 + 0.7) * 0.35
            + sin(p.x * 2.3 + p.y * 1.9 + 4.2) * 0.15;
    return smoothstep(-0.05, 0.45, n);
  }
`;

export function cloudCover(x: number, z: number, t: number): number {
  const px = x - WIND.x * t;
  const pz = z - WIND.z * t;
  const n =
    Math.sin(px * 0.62 + 1.3) * Math.cos(pz * 0.71 - 0.4) * 0.5 +
    Math.sin(px * 1.37 - pz * 0.93 + 2.1) * 0.3 +
    Math.sin(px * 0.31 + pz * 1.21 + 0.7) * 0.35 +
    Math.sin(px * 2.3 + pz * 1.9 + 4.2) * 0.15;
  const k = Math.min(Math.max((n + 0.05) / 0.5, 0), 1);
  return k * k * (3 - 2 * k);
}
