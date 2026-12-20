import { createShaderVisual } from "../shaders/visual";
import { pipelineView } from "../shaders/views/pipeline";
import { grid, instances, skin, sprites, tube } from "./meshes";
import { verticesView } from "./views/vertices";
import { wireframeView } from "./views/wireframe";

export const visual = createShaderVisual({
  views: [verticesView(), wireframeView(), pipelineView()],
  meshes: { grid: () => grid(), tube, sprites: () => sprites() },
  data: [
    { binding: 3, build: instances },
    { binding: 4, build: skin },
  ],
});
