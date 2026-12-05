import type { TopicId } from "../../data/topics";

export const META = {
  slug: "tanstack-query-staleness",
  title: "How TanStack Query decides what's stale",
  summary:
    "Reading the query-core source for staleTime, the refetch triggers and gcTime, with the real QueryClient running on the page.",
  library: "TanStack Query",
  topics: ["caching", "state"] as readonly TopicId[],
} as const;
