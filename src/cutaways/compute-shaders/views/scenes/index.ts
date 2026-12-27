import type { Gpu } from "../../../shaders/gpu.ts";
import type { Scene as GpuScene } from "../../../shaders/scene.ts";
import type { Scene } from "../kit.ts";
import { barrierScene } from "./barrier.ts";
import { counterScene } from "./counter.ts";
import { dispatchScene } from "./dispatch.ts";
import { foldScene } from "./fold.ts";
import { indirectScene } from "./indirect.ts";
import { lanesScene } from "./lanes.ts";
import { particlesScene } from "./particles.ts";
import { scanScene } from "./scan.ts";
import { tileScene } from "./tile.ts";

export type Layout = "dispatch" | "particles" | "barrier" | "tile" | "race" | "atomic" | "lanes" | "fold" | "scan" | "indirect";

export type Scenes = Readonly<Record<Layout, Scene>>;

export async function makeScenes(gpu: Gpu, scene: GpuScene): Promise<Scenes> {
  return {
    dispatch: dispatchScene(),
    particles: await particlesScene(gpu),
    barrier: barrierScene(),
    tile: tileScene(),
    race: counterScene(scene),
    atomic: counterScene(scene),
    lanes: lanesScene(gpu, scene),
    fold: foldScene(),
    scan: scanScene(),
    indirect: indirectScene(gpu, scene),
  };
}
