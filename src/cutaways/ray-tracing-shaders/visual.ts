import { createShaderStage } from "../shaders/stage.ts";
import { rayPage } from "./views/page.ts";

export const visual = createShaderStage(rayPage());
