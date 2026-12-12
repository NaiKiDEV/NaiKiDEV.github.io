import type { TopicId } from "../../data/topics";

export const META = {
  slug: "tanstack-query-staleness",
  title: "How TanStack Query decides what's stale",
  summary:
    "How query-core computes staleness, which events trigger a refetch and when gcTime removes a query, with a real QueryClient running on the page.",
  library: "TanStack Query",
  topics: ["caching", "state"] as readonly TopicId[],
} as const;
