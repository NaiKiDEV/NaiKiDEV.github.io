export const SERIES = {
  "design-systems": { title: "Design systems" },
} as const;

export type SeriesId = keyof typeof SERIES;
