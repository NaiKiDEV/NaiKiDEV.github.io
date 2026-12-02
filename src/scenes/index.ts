
import type { SceneSpec } from "../scene/types";

export const SCENES: Record<string, () => Promise<SceneSpec>> = {
  "commiq-editor": () => import("./commiq-editor").then((m) => m.scene),
  "where-sunny": () => import("./where-sunny").then((m) => m.scene),
  "commiq": () => import("./commiq").then((m) => m.scene),
  "from-dust": () => import("./from-dust").then((m) => m.scene),
  "gdui": () => import("./gdui").then((m) => m.scene),
  "ssh-chat": () => import("./ssh-chat").then((m) => m.scene),
  "ts-ctx": () => import("./ts-ctx").then((m) => m.scene),
  "layered-frontend": () => import("./layered-frontend").then((m) => m.scene),
};

export const SCENE_SLUGS = Object.keys(SCENES);

export function hasScene(project: { id: string; data: { diagram?: unknown } }): boolean {
  return SCENE_SLUGS.includes(project.id) && project.data.diagram !== undefined;
}
