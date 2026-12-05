import type { TopicId } from "../../data/topics";

export const META = {
  slug: "live-updates",
  title: "Getting live updates to the browser",
  summary:
    "Short polling, long polling, Server-Sent Events and WebSockets, each built properly and run against the same board on the same network.",
  options: 4,
  topics: ["http", "async"] as readonly TopicId[],
} as const;
