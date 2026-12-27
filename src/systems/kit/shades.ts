import { BoxGeometry, CylinderGeometry, Mesh, MeshBasicMaterial, type Scene } from "three";
import type { Part } from "./parts";

const LOWEST = 0.2;
const INSET = 0.02;

export interface Shades {
  follow(): void;
  dispose(): void;
}

export function createShades(scene: Scene, parts: readonly Part[]): Shades {
  const material = new MeshBasicMaterial({ colorWrite: false });
  const shades = parts
    .filter((part) => part.box.max.y > LOWEST && part.spec.shape.kind !== "membrane")
    .map((part) => {
      const { min, max } = part.box;
      const [w, h, d] = [max.x - min.x - INSET * 2, max.y - INSET, max.z - min.z - INSET * 2];
      const geometry = part.spec.round ? new CylinderGeometry(w / 2, w / 2, h, 40) : new BoxGeometry(w, h, d);
      const mesh = new Mesh(geometry.translate(0, h / 2, 0), material);
      mesh.renderOrder = -1;
      scene.add(mesh);
      return { part, mesh };
    });
  return {
    follow() {
      for (const { part, mesh } of shades) {
        mesh.visible = part.height > 0.05;
        mesh.position.set(part.x, 0, part.z);
        mesh.scale.y = Math.max(part.height, 0.01);
      }
    },
    dispose() {
      for (const { mesh } of shades) mesh.geometry.dispose();
      material.dispose();
    },
  };
}
