import type { Probe } from "../probe.ts";
import type { PipelineKit } from "./kit.ts";
import { frameTotals, replay, visibleSide } from "./pixel.ts";
import type { PipelineRead } from "./stages.ts";

export async function readPipeline(probe: Probe, kit: PipelineKit): Promise<PipelineRead> {
  const scene = probe.program.scene;
  const stage = kit.stage;
  const [capture, raster] = await Promise.all([probe.capture(3), probe.rasterize()]);
  const visible = (raster?.hits ?? []).filter((h) => visibleSide(scene.cull, h.front));
  const outputs = visible.length ? await probe.shade(visible.map((h) => h.triangle)) : [];
  const steps = replay(visible, outputs ?? [], scene);
  const kept = steps.filter((s) => s.passed);
  const trail = kept[kept.length - 1] ?? null;
  const at = trail ? steps.indexOf(trail) : -1;
  const corners = trail && stage ? await stage.read([0, 1, 2].map((k) => trail.triangle * 3 + k)) : [];
  return {
    probe,
    capture,
    raster,
    steps,
    trail,
    varyings: at >= 0 ? visible[at]!.values : [],
    totals: frameTotals(raster, capture, scene, probe.scene.mesh?.count ?? 0),
    outputs: stage?.tool.plan.outputs ?? [],
    corners,
  };
}
