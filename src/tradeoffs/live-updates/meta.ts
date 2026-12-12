import type { TopicId } from "../../data/topics";

export const META = {
  slug: "live-updates",
  title: "Getting live updates to the browser",
  summary:
    "How short polling, long polling, Server-Sent Events and WebSockets get server changes to the browser, and what each one costs.",
  options: 4,
  topics: ["http", "async"] as readonly TopicId[],
} as const;
