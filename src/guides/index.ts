import { url } from "../lib/url.ts";
import { SERIES, type SeriesId } from "./kit/series.ts";
import type { Guide, GuideLink, SeriesNav } from "./kit/types.ts";

const modules = import.meta.glob<{ guide: Guide }>("./*/guide.ts", { eager: true });

const SERIES_ORDER = Object.keys(SERIES) as SeriesId[];

export const GUIDES: readonly Guide[] = Object.values(modules)
  .map((m) => m.guide)
  .sort((a, b) => SERIES_ORDER.indexOf(a.series) - SERIES_ORDER.indexOf(b.series) || a.order - b.order);

export function guideHref(slug: string): string {
  return url(`/guides/${slug}/`);
}

export function findGuide(slug: string): Guide | undefined {
  return GUIDES.find((g) => g.slug === slug);
}

export function seriesPages(series: SeriesId): readonly Guide[] {
  return GUIDES.filter((g) => g.series === series);
}

function link(guide: Guide | undefined): GuideLink | null {
  return guide ? { slug: guide.slug, title: guide.title, href: guideHref(guide.slug) } : null;
}

export function seriesNav(guide: Guide): SeriesNav {
  const pages = seriesPages(guide.series);
  const at = pages.findIndex((g) => g.slug === guide.slug);
  return {
    id: guide.series,
    title: SERIES[guide.series].title,
    pages: pages.map((g) => ({ slug: g.slug, title: g.title, short: g.short ?? g.title, href: guideHref(g.slug), current: g.slug === guide.slug })),
    previous: link(pages[at - 1]),
    next: link(pages[at + 1]),
  };
}
