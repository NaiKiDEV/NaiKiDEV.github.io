import type { Plan } from "./model.ts";
import type { Layer, Scene } from "./scene.ts";

export function megabytes(n: number): string {
  if (n >= 999_500) return `${Math.round(n / 1_000_000)} MB`;
  if (n >= 1_000) return `${Math.round(n / 1_000)} KB`;
  return `${n} B`;
}

export function seconds(n: number): string {
  if (n <= 0) return "";
  return n < 10 ? `${n.toFixed(1)} s` : `${Math.round(n)} s`;
}

export function counted(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function summary(p: Plan): string {
  if (p.error) return "fails";
  if (p.run === 0) return `everything cached, ${counted(p.cached, "step", "steps")}`;
  const parallel = p.wall + 0.05 < p.work ? `, ${Math.round(p.work)} s of steps` : "";
  return `${p.run} run, ${p.cached} cached, about ${Math.round(p.wall)} s${parallel}`;
}

export function firstMiss(scene: Scene): Layer | null {
  for (const layer of scene.layers.values()) if (layer.first) return layer;
  return null;
}

export function cacheTitle(scene: Scene): string {
  return scene.origin === "builder" ? "Build cache" : "Imported cache";
}

export function describe(scene: Scene, built: boolean): string {
  const p = scene.plan;
  if (p.error) return `The build fails at ${p.error}.`;
  const stages = scene.columns.filter((c) => c.needed).length;
  const miss = firstMiss(scene);
  return [
    `${built ? "Last build" : "Next build"}: ${summary(p)}.`,
    miss ? `First miss at line ${miss.line}, ${miss.text}: ${miss.why}.` : "",
    `${cacheTitle(scene)}: ${counted(scene.entries, "entry", "entries")}, ${scene.unused} unused by this build.`,
    `Image: ${megabytes(p.bytes)} in ${counted(p.layers, "layer", "layers")} on ${p.base}.`,
    stages > 1 ? `Stages built: ${scene.columns.filter((c) => c.needed).map((c) => `${c.name} ${megabytes(c.bytes)}`).join(", ")}.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}
