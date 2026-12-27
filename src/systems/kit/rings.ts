import { BufferGeometry, Float32BufferAttribute, LineSegments, type Scene } from "three";
import { rectOutline, ring as circleOutline } from "../../scene/kit";
import { lineMaterial } from "../../scene/materials";
import { PAINT } from "./palette";
import type { Part } from "./parts";

const MARGIN = 0.16;
const LIFT = 0.02;
const PACE = 7;

export interface RingSet {
  set(ids: ReadonlySet<string>): void;
  update(dt: number): void;
}

export function createRings(overlay: Scene, parts: readonly Part[]): RingSet {
  const rings = parts.map((part) => {
    const { min, max } = part.box;
    const [w, d] = [max.x - min.x + MARGIN * 2, max.z - min.z + MARGIN * 2];
    const outline = (grow: number): number[] => (part.spec.round ? circleOutline(w / 2 + grow, LIFT, 72) : rectOutline(0, LIFT, 0, w + grow * 2, d + grow * 2));
    const geometry = new BufferGeometry().setAttribute("position", new Float32BufferAttribute([...outline(0), ...outline(0.03)], 3));
    const material = lineMaterial({ color: PAINT.hot, opacity: 0 });
    const line = new LineSegments(geometry, material);
    line.computeLineDistances();
    line.visible = false;
    line.renderOrder = 2;
    overlay.add(line);
    return { part, material, line, level: 0, hot: false };
  });
  return {
    set(ids) {
      for (const ring of rings) ring.hot = ids.has(ring.part.spec.id);
    },
    update(dt) {
      for (const ring of rings) {
        const target = ring.hot && ring.part.present ? 1 : 0;
        ring.level += (target - ring.level) * (1 - Math.exp(-dt * PACE));
        if (Math.abs(ring.level - target) < 0.01) ring.level = target;
        ring.line.visible = ring.level > 0;
        ring.line.position.set(ring.part.x, 0, ring.part.z);
        ring.material.uniforms.uOpacity.value = ring.level;
      }
    },
  };
}
