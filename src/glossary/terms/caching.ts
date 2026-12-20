import type { Term } from "../types.ts";

const terms: readonly Term[] = [
  {
    id: "cache",
    term: "Cache",
    aka: ["caching"],
    text: "A store that keeps copies of data, or results of earlier work, somewhere faster to reach than the source, so repeated reads skip the slow path. A copy can fall out of date, so a cache needs rules for when an entry [[ttl|expires]] or is [[cache-invalidation|invalidated]], and for what it evicts when full.",
    see: ["cache-aside", "cdn", "thundering-herd"],
    pages: ["sheet:cache-control", "lesson:without-a-backend", "reading:tanstack-query-staleness"],
  },
  {
    id: "cache-aside",
    term: "Cache-aside",
    aka: ["look-aside cache"],
    text: "A caching pattern in which the application checks the [[cache|cache]] first and, on a miss, reads the database and stores the result in the cache; a write updates the database and deletes the cached entry. It differs from read-through caching, where the cache itself loads missing entries from the database.",
    see: ["ttl", "cache-invalidation", "thundering-herd"],
  },
  {
    id: "cache-invalidation",
    term: "Cache invalidation",
    aka: ["cache busting", "purge"],
    text: "Removing or marking stale the cached copies of data that changed at its source, so the next read fetches the new version. Every copy has to be reached, including ones in browsers that the server can't touch, so many systems change the key instead, such as a new URL per file version.",
    see: ["ttl", "cache-aside", "stale-while-revalidate"],
    pages: ["reading:tanstack-query-staleness"],
  },
  {
    id: "ttl",
    term: "Time to live",
    aka: ["TTL", "expiry", "expiration"],
    text: "A lifetime attached to a cached entry, DNS record or message, after which it counts as expired and is dropped or fetched again. In a [[cache|cache]] it bounds how stale a copy can get without any [[cache-invalidation|invalidation]], so choosing it trades freshness against load on the source.",
    see: ["cache-control", "stale-while-revalidate"],
    pages: ["sheet:cache-control"],
  },
  {
    id: "cache-control",
    term: "Cache-Control",
    aka: ["max-age", "no-cache", "no-store"],
    text: "The HTTP header whose directives tell browsers, [[cdn|CDNs]] and proxies whether they may store a response and how long they may reuse it without asking the server. `max-age` sets how long it stays fresh, `no-cache` allows storing but requires a check with the server before each use, and `no-store` forbids storing.",
    see: ["etag", "stale-while-revalidate", "ttl"],
    pages: ["sheet:cache-control"],
  },
  {
    id: "etag",
    term: "ETag",
    full: "entity tag",
    aka: ["conditional request", "If-None-Match", "If-Match"],
    text: "A response header carrying an opaque identifier for the version of the resource being returned. A client sends it back in `If-None-Match` to revalidate a cached copy, getting a 304 with no body if nothing changed, or in `If-Match` so a write fails with 412 if someone changed the resource first.",
    see: ["cache-control", "optimistic-locking"],
    pages: ["sheet:cache-control"],
  },
  {
    id: "stale-while-revalidate",
    term: "Stale-while-revalidate",
    aka: ["SWR"],
    text: "A caching rule that, for a set window after an entry goes stale, serves the stale copy at once and refreshes it in the background, so the request that finds it stale doesn't wait for the source. As a [[cache-control]] directive, `stale-while-revalidate=N` sets that window to N seconds past the freshness lifetime.",
    see: ["ttl", "etag"],
    pages: ["sheet:cache-control"],
  },
];

export default terms;
