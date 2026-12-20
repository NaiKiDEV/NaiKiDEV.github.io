import { createShaderVisual } from "../shaders/visual";
import { pipelineView } from "../shaders/views/pipeline";
import { MESHES } from "./meshes";
import { pixelsView } from "./views/pixels";

export const visual = createShaderVisual({ views: [pixelsView(), pipelineView()], meshes: MESHES, mipmaps: true });
