export const TOPICS = {
  async: { title: "Async work", blurb: "Work that finishes later: cancelling it, and tracing what caused what." },
  errors: { title: "Errors", blurb: "Failures as values, and getting them in front of the person who can fix them." },
  http: { title: "HTTP APIs", blurb: "What goes over the wire between a browser and a server." },
  state: { title: "State", blurb: "Where state lives, and how the screen hears that it changed." },
  structure: { title: "Structure", blurb: "Splitting code and systems so each part has one job." },
  caching: { title: "Caching and storage", blurb: "Keeping data close, and knowing when it has gone stale." },
  graphics: { title: "Graphics and maps", blurb: "Halftone ink, and distances on a sphere." },
} as const;

export type TopicId = keyof typeof TOPICS;

export const TOPIC_IDS = Object.keys(TOPICS) as [TopicId, ...TopicId[]];
