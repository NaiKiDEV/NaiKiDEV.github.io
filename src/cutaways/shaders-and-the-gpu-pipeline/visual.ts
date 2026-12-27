import { createShaderStage } from "../shaders/stage.ts";
import { pipelinePage } from "./views/page.ts";

export const visual = createShaderStage(pipelinePage());
