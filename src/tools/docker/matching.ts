import type { Emphasis } from "./build-view.ts";
import type { Scene } from "./scene.ts";

export function matching(scene: Scene, ids: readonly string[]): Emphasis {
  const { steps, stages } = scene.plan;
  const lit = new Set<number>();
  const files = new Set<number>();
  for (const id of ids) {
    const [kind, ...rest] = id.split(":");
    const value = rest.join(":").toLowerCase();
    if (kind === "step") steps.forEach((s, i) => s.text.toLowerCase().includes(value) && lit.add(i));
    else if (kind === "stage") steps.forEach((s, i) => stages[s.stage]?.name === value && lit.add(i));
    else if (kind === "file") {
      scene.files.forEach((f, i) => f.path.toLowerCase() === value && files.add(i));
      steps.forEach((s, i) => s.files.some((f) => f.toLowerCase() === value) && lit.add(i));
    }
  }
  return { pointed: -1, lit: lit.size ? lit : null, files };
}
