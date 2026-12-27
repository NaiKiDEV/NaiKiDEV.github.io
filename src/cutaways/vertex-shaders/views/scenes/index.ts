import type { Scene } from "../kit.ts";
import { billboardsScene } from "./billboards.ts";
import { costScene } from "./cost.ts";
import { divideScene } from "./divide.ts";
import { indicesScene } from "./indices.ts";
import { instancesScene } from "./instances.ts";
import { invocationsScene } from "./invocations.ts";
import { normalsScene } from "./normals.ts";
import { outputsScene } from "./outputs.ts";
import { skinningScene } from "./skinning.ts";
import { spacesScene } from "./spaces.ts";
import { wavesScene } from "./waves.ts";

export type Layout = "invocations" | "outputs" | "spaces" | "divide" | "normals" | "indices" | "instances" | "waves" | "skinning" | "billboards" | "cost";

export const SCENES: Readonly<Record<Layout, Scene>> = {
  invocations: invocationsScene,
  outputs: outputsScene,
  spaces: spacesScene("object", "clip"),
  divide: divideScene,
  normals: normalsScene,
  indices: indicesScene,
  instances: instancesScene,
  waves: wavesScene,
  skinning: skinningScene,
  billboards: billboardsScene,
  cost: costScene,
};
