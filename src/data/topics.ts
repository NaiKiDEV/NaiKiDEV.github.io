export const TOPICS = {
  async: { title: "Async work", blurb: "Work that finishes later: cancelling it, and tracing what caused what." },
  errors: { title: "Errors", blurb: "Failures as values, and getting them in front of the person who can fix them." },
  http: { title: "HTTP APIs", blurb: "What goes over the wire between a browser and a server." },
  state: { title: "State", blurb: "Where state lives, and how the UI learns that it changed." },
  structure: { title: "Structure", blurb: "Splitting code and systems so each part has one job." },
  domain: { title: "Domain modelling", blurb: "Where the business rules live, and where one part of a business ends and the next begins." },
  caching: { title: "Caching and storage", blurb: "Keeping data close, and knowing when it has gone stale." },
  databases: { title: "Databases and search", blurb: "Splitting data across servers, what concurrent transactions see of each other, and finding the nearest vectors among millions." },
  graphics: { title: "Graphics and maps", blurb: "Shaders and the GPU pipeline that runs them, halftone ink, and distances on a sphere." },
  delivery: { title: "Build and delivery", blurb: "Container images, Kubernetes charts and infrastructure code, and how a change reaches an environment." },
  "design-systems": { title: "Design systems", blurb: "The decisions behind an interface, and the component libraries and design kits built from them." },
  games: { title: "Games and simulation", blurb: "Software that runs a world in real time: how its entities are stored, and how the work of each frame is ordered." },
  llm: { title: "LLM applications", blurb: "Software built around a language model: finding the text it needs, and building the prompt it reads." },
} as const;

export type TopicId = keyof typeof TOPICS;

export const TOPIC_IDS = Object.keys(TOPICS) as [TopicId, ...TopicId[]];
