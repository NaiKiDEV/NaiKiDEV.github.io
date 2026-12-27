import { createShaderStage } from "../shaders/stage.ts";
import { fragmentPage } from "./views/page.ts";

export const visual = createShaderStage(fragmentPage());
