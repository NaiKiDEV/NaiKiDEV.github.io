import type { Gpu } from "../../../shaders/gpu.ts";
import type { Scene as GpuScene } from "../../../shaders/scene.ts";
import type { Scene } from "../kit.ts";
import { blendingScene } from "./blending.ts";
import { branchScene } from "./branch.ts";
import { countScene } from "./count.ts";
import { earlyScene } from "./early.ts";
import { facingScene } from "./facing.ts";
import { interpolationScene } from "./interpolation.ts";
import { levelsScene } from "./levels.ts";
import { outputsScene } from "./outputs.ts";
import { quadsScene } from "./quads.ts";
import { samplesScene } from "./samples.ts";
import { screenScene } from "./screen.ts";

export type Layout = "fragments" | "interpolation" | "facing" | "outputs" | "levels" | "quads" | "branch" | "early" | "screen" | "blending" | "samples";

export type Scenes = Readonly<Record<Layout, Scene>>;

export function makeScenes(gpu: Gpu, scene: GpuScene): Scenes {
  return {
    fragments: countScene(),
    interpolation: interpolationScene(),
    facing: facingScene(),
    outputs: outputsScene(scene),
    levels: levelsScene(gpu, scene),
    quads: quadsScene(),
    branch: branchScene(gpu, scene),
    early: earlyScene(gpu, scene),
    screen: screenScene(gpu),
    blending: blendingScene(),
    samples: samplesScene(),
  };
}
