import { createShaderStage } from "../shaders/stage.ts";
import { computePage } from "./views/page.ts";

export const visual = createShaderStage(computePage());
