export const SERIES = {
  ecs: { title: "Entity component systems" },
  rag: { title: "Retrieval augmented generation" },
  shaders: { title: "Shaders" },
} as const;

export type SeriesId = keyof typeof SERIES;
