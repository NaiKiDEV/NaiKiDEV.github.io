import { createShaderVisual } from "../shaders/visual";
import { panelImage, sceneModel } from "./scene";
import { raysView } from "./views/rays";

export const visual = createShaderVisual({
  views: [raysView()],
  image: panelImage,
  data: [
    { binding: 3, build: () => sceneModel().buffers.nodes },
    { binding: 4, build: () => sceneModel().buffers.triangles },
    { binding: 5, build: () => sceneModel().buffers.blases },
    { binding: 6, build: () => sceneModel().buffers.instances },
  ],
});
