import { BufferAttribute, BufferGeometry, LineSegments } from "three";
import type { LineMaterial } from "./materials";

const SEGMENTS = 14;
const OFF = 0.36;
const TICK = 0.07;
const GAP = 0.06;

export interface DimensionLines {
  lines: LineSegments;
  set(center: readonly number[], w: number, h: number, opacity: number): void;
}

export function createDimensionLines(material: LineMaterial): DimensionLines {
  const positions = new Float32Array(SEGMENTS * 6);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  const own = material.clone() as LineMaterial;
  const lines = new LineSegments(geometry, own);
  lines.frustumCulled = false;

  let n = 0;
  let z = 0;
  const seg = (ax: number, ay: number, bx: number, by: number): void => {
    positions[n++] = ax;
    positions[n++] = ay;
    positions[n++] = z;
    positions[n++] = bx;
    positions[n++] = by;
    positions[n++] = z;
  };

  return {
    lines,
    set(c, w, h, opacity) {
      const x0 = c[0] - w / 2;
      const x1 = c[0] + w / 2;
      const y0 = c[1] - h / 2;
      const y1 = c[1] + h / 2;
      z = c[2] + 0.02;
      n = 0;
      seg(x0, y0, x1, y0);
      seg(x1, y0, x1, y1);
      seg(x1, y1, x0, y1);
      seg(x0, y1, x0, y0);
      seg(x0, y0 - OFF, x1, y0 - OFF);
      seg(x0, y0 - GAP, x0, y0 - OFF - 0.08);
      seg(x1, y0 - GAP, x1, y0 - OFF - 0.08);
      seg(x0 - TICK, y0 - OFF - TICK, x0 + TICK, y0 - OFF + TICK);
      seg(x1 - TICK, y0 - OFF - TICK, x1 + TICK, y0 - OFF + TICK);
      seg(x0 - OFF, y0, x0 - OFF, y1);
      seg(x0 - GAP, y0, x0 - OFF - 0.08, y0);
      seg(x0 - GAP, y1, x0 - OFF - 0.08, y1);
      seg(x0 - OFF - TICK, y0 - TICK, x0 - OFF + TICK, y0 + TICK);
      seg(x0 - OFF - TICK, y1 - TICK, x0 - OFF + TICK, y1 + TICK);
      geometry.attributes.position.needsUpdate = true;
      own.uniforms.uOpacity.value = opacity;
    },
  };
}
