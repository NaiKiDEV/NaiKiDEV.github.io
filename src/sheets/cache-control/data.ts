export type Tone = "fresh" | "swr" | "check" | "sie" | "fail" | "plain";

export interface Part {
  text: string;
  tone: Tone;
}

export interface Segment {
  from: number;
  to: number;
  tone: Tone;
  label: string;
}

export interface Lane {
  title: string;
  segments: readonly Segment[];
}

export interface Tick {
  at: number;
  label: string;
}

export interface Directive {
  name: string;
  tone: Tone;
  note: string;
}

export interface DirectiveGroup {
  title: string;
  directives: readonly Directive[];
}

export interface Recipe {
  when: string;
  header: readonly Part[];
  extra?: string;
}

export const HEADER: readonly Part[] = [
  { text: "Cache-Control: ", tone: "plain" },
  { text: "max-age=600", tone: "fresh" },
  { text: ", ", tone: "plain" },
  { text: "stale-while-revalidate=3600", tone: "swr" },
  { text: ", ", tone: "plain" },
  { text: "stale-if-error=86400", tone: "sie" },
];

export const TICKS: readonly Tick[] = [
  { at: 0, label: "0" },
  { at: 18, label: "10 min" },
  { at: 48, label: "1 h 10 min" },
  { at: 82, label: "1 day 10 min" },
];

export const LANES: readonly Lane[] = [
  {
    title: "Origin is up",
    segments: [
      { from: 0, to: 18, tone: "fresh", label: "From cache, no request" },
      { from: 18, to: 48, tone: "swr", label: "Stale copy served while a fresh one is fetched" },
      { from: 48, to: 100, tone: "check", label: "Waits for a check: 304 or a new body" },
    ],
  },
  {
    title: "Origin is failing",
    segments: [
      { from: 0, to: 18, tone: "fresh", label: "From cache" },
      { from: 18, to: 82, tone: "sie", label: "Stale copy instead of the error" },
      { from: 82, to: 100, tone: "fail", label: "The error" },
    ],
  },
];

export const DIRECTIVES: readonly DirectiveGroup[] = [
  {
    title: "Lifetime",
    directives: [
      { name: "max-age=N", tone: "fresh", note: "Fresh for N seconds, counted from when the origin made it." },
      { name: "s-maxage=N", tone: "fresh", note: "The same for CDNs and proxies only, where it overrides max-age." },
      { name: "stale-while-revalidate=N", tone: "swr", note: "For N seconds after going stale, serve it and refresh in the background." },
      { name: "stale-if-error=N", tone: "sie", note: "For N seconds after going stale, serve it if the origin errors. Mostly honoured by CDNs." },
      { name: "immutable", tone: "fresh", note: "Won't change while fresh, so a reload doesn't need to check." },
    ],
  },
  {
    title: "Storage and checks",
    directives: [
      { name: "public", tone: "plain", note: "CDNs may store it, even for a request with Authorization." },
      { name: "private", tone: "plain", note: "Only the browser may store it." },
      { name: "no-cache", tone: "check", note: "Store it, and check with the origin before every use." },
      { name: "no-store", tone: "fail", note: "Don't store it anywhere." },
      { name: "must-revalidate", tone: "check", note: "Once stale, never serve it without a check, even when the origin is down." },
    ],
  },
];

export const RECIPES: readonly Recipe[] = [
  {
    when: "Files with a hash in the name",
    header: [
      { text: "Cache-Control: public, ", tone: "plain" },
      { text: "max-age=31536000", tone: "fresh" },
      { text: ", ", tone: "plain" },
      { text: "immutable", tone: "fresh" },
    ],
  },
  {
    when: "HTML pages",
    header: [
      { text: "Cache-Control: ", tone: "plain" },
      { text: "no-cache", tone: "check" },
    ],
    extra: "plus an ETag, so the check usually ends in a cheap 304",
  },
  {
    when: "Public data that changes",
    header: [
      { text: "Cache-Control: public, ", tone: "plain" },
      { text: "max-age=60", tone: "fresh" },
      { text: ", ", tone: "plain" },
      { text: "stale-while-revalidate=600", tone: "swr" },
    ],
  },
  {
    when: "Public data held longer at the CDN",
    header: [
      { text: "Cache-Control: public, ", tone: "plain" },
      { text: "max-age=60", tone: "fresh" },
      { text: ", ", tone: "plain" },
      { text: "s-maxage=600", tone: "fresh" },
    ],
  },
  {
    when: "Anything for one signed-in user",
    header: [
      { text: "Cache-Control: private, ", tone: "plain" },
      { text: "no-cache", tone: "check" },
    ],
  },
  {
    when: "Tokens and one-time data",
    header: [
      { text: "Cache-Control: ", tone: "plain" },
      { text: "no-store", tone: "fail" },
    ],
  },
];

export const CHECKS: readonly { ask: readonly string[]; answer: readonly string[] }[] = [
  { ask: ['If-None-Match: "a1f3"'], answer: ["304 Not Modified", 'ETag: "a1f3"'] },
  { ask: ["If-Modified-Since: Tue, 01 Dec 2026 09:00:00 GMT"], answer: ["304 Not Modified"] },
];

export const NOTES: readonly string[] = [
  "Without Cache-Control, caches may guess a lifetime from Last-Modified, so I always send one.",
  "Vary lists every request header the body depends on, such as Accept-Encoding or Accept-Language.",
  "A new URL is the only invalidation that always works, which is why hashed file names get a year.",
];
