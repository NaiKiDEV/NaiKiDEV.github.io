import { TOPICS, type TopicId } from "../data/topics";
import { SHEETS } from "../sheets";
import { TRADEOFFS } from "../tradeoffs";
import { SYSTEM_PAGES } from "../systems/pages";
import { GROWS } from "../grow";
import { READINGS } from "../reading";
import { BLUEPRINTS } from "../blueprints";
import { GUIDES, guideHref, seriesPages } from "../guides";
import { SERIES } from "../guides/kit/series";
import { TOOLS, toolHref } from "../tools";
import { CUTAWAYS, cutawayHref, cutawayMeta } from "../cutaways";
import { CUTAWAY_FORMAT } from "../cutaways/kit/format";
import { GLOSSARY, TERMS } from "../glossary";
import { formatDate, getPatterns, getPosts } from "./content";
import { url } from "./url";

export type FormatId = "post" | "lesson" | "blueprint" | "guide" | "grow" | "system" | "tradeoff" | "tool" | "cutaway" | "reading" | "sheet" | "glossary";

export type FormatGroupId = "read" | "explore" | "reference";

export const FORMAT_GROUPS: readonly { id: FormatGroupId; label: string }[] = [
  { id: "read", label: "Read" },
  { id: "explore", label: "Explore" },
  { id: "reference", label: "Reference" },
];

export interface Format {
  id: FormatId;
  label: string;
  plural: string;
  group: FormatGroupId;
}

export const FORMATS: readonly Format[] = [
  { id: "post", label: "Post", plural: "Posts", group: "read" },
  { id: "guide", label: "Guide", plural: "Guides", group: "read" },
  { id: "reading", label: "Source reading", plural: "Source readings", group: "read" },
  { id: "lesson", label: "Lesson", plural: "Lessons", group: "explore" },
  { id: "blueprint", label: "Blueprint", plural: "Blueprints", group: "explore" },
  { id: "system", label: "System", plural: "Systems", group: "explore" },
  { id: "tradeoff", label: "Trade-off", plural: "Trade-offs", group: "explore" },
  { id: "grow", label: "Grown app", plural: "Grown apps", group: "explore" },
  { id: "tool", label: "Tool", plural: "Tools", group: "explore" },
  { id: "cutaway", label: CUTAWAY_FORMAT.label, plural: CUTAWAY_FORMAT.plural, group: "explore" },
  { id: "sheet", label: "Sheet", plural: "Sheets", group: "reference" },
  { id: "glossary", label: "Glossary", plural: "Glossary", group: "reference" },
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
    ...BLUEPRINTS.map((b) => ({
      key: `blueprint:${b.slug}`,
      format: "blueprint" as const,
      title: b.title,
      summary: b.summary,
      href: url(`/blueprints/${b.slug}/`),
      topics: b.topics,
      meta: `${b.variants.length} variants`,
    })),
    ...GUIDES.map((g) => ({
      key: `guide:${g.slug}`,
      format: "guide" as const,
      title: g.title,
      summary: g.summary,
      href: guideHref(g.slug),
      topics: g.topics,
      meta: `${SERIES[g.series].title}, ${g.order} of ${seriesPages(g.series).length}`,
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
    ...TOOLS.map((t) => ({
      key: `tool:${t.slug}`,
      format: "tool" as const,
      title: t.title,
      summary: t.summary,
      href: toolHref(t.slug),
      topics: t.topics,
      meta: `${t.sections.length} sections`,
    })),
    ...CUTAWAYS.map((c) => ({
      key: `cutaway:${c.slug}`,
      format: "cutaway" as const,
      title: c.title,
      summary: c.summary,
      href: cutawayHref(c.slug),
      topics: c.topics,
      meta: cutawayMeta(c),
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
    {
      key: "glossary:terms",
      format: "glossary" as const,
      title: GLOSSARY.title,
      summary: GLOSSARY.summary,
      href: url("/glossary/"),
      topics: [],
      meta: `${TERMS.length} terms`,
    },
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
