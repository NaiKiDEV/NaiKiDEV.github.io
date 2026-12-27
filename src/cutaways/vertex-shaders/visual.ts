import { createShaderStage } from "../shaders/stage.ts";
import { vertexPage } from "./views/page.ts";

export const visual = createShaderStage(vertexPage());
