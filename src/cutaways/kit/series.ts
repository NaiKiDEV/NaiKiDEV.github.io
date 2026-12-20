export const SERIES = {
  ecs: { title: "Entity component systems" },
  shaders: { title: "Shaders" },
} as const;

export type SeriesId = keyof typeof SERIES;
