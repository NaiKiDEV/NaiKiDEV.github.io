import { createRagVisual } from "../rag/visual";

export const visual = createRagVisual({ controls: ["search", "rerank"], narrowPair: true });
