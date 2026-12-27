import { BufferAttribute, BufferGeometry, DynamicDrawUsage, LineSegments, type Vector3 } from "three";
import { lineMaterial, type LineMaterial, type LineOptions } from "../../scene/materials";

export interface Pen {
  move(point: Vector3): void;
  line(point: Vector3): void;
}

export interface Trace {
  readonly object: LineSegments;
  readonly material: LineMaterial;
  draw(plot: (pen: Pen) => void): void;
}

export function createTrace(segments: number, options: LineOptions = {}): Trace {
  const position = new BufferAttribute(new Float32Array(segments * 6), 3);
  const distance = new BufferAttribute(new Float32Array(segments * 2), 1);
  position.setUsage(DynamicDrawUsage);
  distance.setUsage(DynamicDrawUsage);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", position);
  geometry.setAttribute("lineDistance", distance);
  geometry.setDrawRange(0, 0);
  const material = lineMaterial(options);
  const object = new LineSegments(geometry, material);
  object.frustumCulled = false;

  let count = 0;
  let length = 0;
  let x = 0;
  let y = 0;
  let z = 0;

  const pen: Pen = {
    move(point) {
      ({ x, y, z } = point);
    },
    line(point) {
      if (count + 2 > segments * 2) return;
      const step = Math.hypot(point.x - x, point.y - y, point.z - z);
      position.setXYZ(count, x, y, z);
      distance.setX(count, length);
      length += step;
      position.setXYZ(count + 1, point.x, point.y, point.z);
      distance.setX(count + 1, length);
      count += 2;
      ({ x, y, z } = point);
    },
  };

  return {
    object,
    material,
    draw(plot) {
      count = 0;
      length = 0;
      plot(pen);
      geometry.setDrawRange(0, count);
      position.needsUpdate = true;
      distance.needsUpdate = true;
    },
  };
}
