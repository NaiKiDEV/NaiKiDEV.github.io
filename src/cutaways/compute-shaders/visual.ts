import { checker } from "../shaders/scene";
import { createShaderVisual } from "../shaders/visual";
import { particles, quad, values } from "./data";
import { workgroupsView } from "./views/workgroups";

export const visual = createShaderVisual({
  views: [workgroupsView()],
  meshes: { quad },
  cells: particles,
  image: () => checker(256, 16),
  data: [{ binding: 3, build: () => values().slice().buffer }],
});
