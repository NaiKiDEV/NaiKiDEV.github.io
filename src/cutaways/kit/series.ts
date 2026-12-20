export const SERIES = {
  ecs: { title: "Entity component systems" },
} as const;

export type SeriesId = keyof typeof SERIES;
