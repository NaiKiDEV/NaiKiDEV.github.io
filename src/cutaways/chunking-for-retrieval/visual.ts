import { createRagVisual } from "../rag/visual";

export const visual = createRagVisual({ controls: ["chunking"], defaults: { chunking: "fixed-200" }, ks: [1, 3, 5] });
