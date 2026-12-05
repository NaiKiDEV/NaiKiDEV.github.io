import { TOPICS, type TopicId } from "../data/topics";
import { SHEETS } from "../sheets";
import { TRADEOFFS } from "../tradeoffs";
import { SYSTEM_PAGES } from "../systems/pages";
import { GROWS } from "../grow";
import { READINGS } from "../reading";
import { formatDate, getPatterns, getPosts } from "./content";
import { url } from "./url";

export type FormatId = "post" | "lesson" | "grow" | "system" | "tradeoff" | "reading" | "sheet";

export interface Format {
  id: FormatId;
  label: string;
  plural: string;
}

export const FORMATS: readonly Format[] = [
  { id: "post", label: "Post", plural: "Posts" },
  { id: "lesson", label: "Lesson", plural: "Lessons" },
  { id: "grow", label: "Grown app", plural: "Grown apps" },
  { id: "system", label: "System", plural: "Systems" },
  { id: "tradeoff", label: "Trade-off", plural: "Trade-offs" },
  { id: "reading", label: "Source reading", plural: "Source readings" },
  { id: "sheet", label: "Sheet", plural: "Sheets" },
];

export interface Entry {
  key: string;
  format: FormatId;
  title: string;
  summary: string;
  href: string;
  topics: readonly TopicId[];
  meta?: string;
}

export interface Topic {
  id: TopicId;
  title: string;
  blurb: string;
  href: string;
}

export function topic(id: TopicId): Topic {
  return { id, ...TOPICS[id], href: url(`/topics/${id}/`) };
}

export async function getEntries(): Promise<Entry[]> {
  const [posts, lessons] = await Promise.all([getPosts(), getPatterns()]);
  return [
    ...posts.map((p) => ({
      key: `post:${p.id}`,
      format: "post" as const,
      title: p.data.title,
      summary: p.data.summary,
      href: url(`/writing/${p.id}/`),
      topics: p.data.topics,
      meta: formatDate(p.data.date),
    })),
    ...lessons.map((l) => ({
      key: `lesson:${l.id}`,
      format: "lesson" as const,
      title: l.data.title,
      summary: l.data.summary,
      href: url(`/patterns/${l.id}/`),
      topics: l.data.topics,
      meta: `${l.data.steps.length} steps`,
    })),
    ...GROWS.map((g) => ({
      key: `grow:${g.slug}`,
      format: "grow" as const,
      title: g.title,
      summary: g.summary,
      href: url(`/grow/${g.slug}/`),
      topics: g.topics,
      meta: `${g.stages} stages`,
    })),
    ...SYSTEM_PAGES.map((sys) => ({
      key: `system:${sys.slug}`,
      format: "system" as const,
      title: sys.title,
      summary: sys.summary,
      href: url(`/systems/${sys.slug}/`),
      topics: sys.topics,
      meta: `${sys.stageCount} stages`,
    })),
    ...TRADEOFFS.map((t) => ({
      key: `tradeoff:${t.slug}`,
      format: "tradeoff" as const,
      title: t.title,
      summary: t.summary,
      href: url(`/tradeoffs/${t.slug}/`),
      topics: t.topics,
      meta: `${t.options} options`,
    })),
    ...READINGS.map((r) => ({
      key: `reading:${r.slug}`,
      format: "reading" as const,
      title: r.title,
      summary: r.summary,
      href: url(`/reading/${r.slug}/`),
      topics: r.topics,
      meta: r.library,
    })),
    ...SHEETS.map((s) => ({
      key: `sheet:${s.id}`,
      format: "sheet" as const,
      title: s.title,
      summary: s.summary,
      href: url(`/sheets/${s.id}/`),
      topics: s.topics,
      meta: "One page",
    })),
  ];
}

export function byFormat(entries: readonly Entry[]): { format: Format; entries: Entry[] }[] {
  return FORMATS.map((format) => ({ format, entries: entries.filter((e) => e.format === format.id) })).filter((g) => g.entries.length > 0);
}

export function usedTopics(entries: readonly Entry[]): { topic: Topic; count: number }[] {
  const counts = new Map<TopicId, number>();
  for (const entry of entries) for (const id of entry.topics) counts.set(id, (counts.get(id) ?? 0) + 1);
  return (Object.keys(TOPICS) as TopicId[]).filter((id) => counts.has(id)).map((id) => ({ topic: topic(id), count: counts.get(id) ?? 0 }));
}
