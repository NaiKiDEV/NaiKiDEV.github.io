import type { Scene } from "../kit.ts";
import { anyhit } from "./anyhit.ts";
import { bounces } from "./bounces.ts";
import { hits } from "./hits.ts";
import { pipeline } from "./pipeline.ts";
import { query } from "./query.ts";
import { raygen } from "./raygen.ts";
import { structure } from "./structure.ts";
import { table } from "./table.ts";
import { traversal } from "./traversal.ts";

export const SCENES = { pipeline, structure, raygen, traversal, anyhit, hits, bounces, table, query } as const satisfies Record<string, Scene>;

export type Layout = keyof typeof SCENES;
