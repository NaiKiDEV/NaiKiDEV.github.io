import { url } from "../lib/url";
import { CUTAWAY_FORMAT } from "./kit/format";
import { SERIES, type SeriesId } from "./kit/series";
import type { Cutaway, CutawayLink, CutawayNav } from "./kit/types";

const modules = import.meta.glob<{ cutaway: Cutaway }>("./*/cutaway.ts", { eager: true });

const SERIES_ORDER = Object.keys(SERIES) as SeriesId[];

function rank(c: Cutaway): number {
  return c.series ? SERIES_ORDER.indexOf(c.series) : SERIES_ORDER.length;
}

export const CUTAWAYS: readonly Cutaway[] = Object.values(modules)
  .map((m) => m.cutaway)
  .sort((a, b) => rank(a) - rank(b) || a.order - b.order);

export function cutawayHref(slug: string): string {
  return url(`/${CUTAWAY_FORMAT.path}/${slug}/`);
}

export function seriesPages(series: SeriesId): readonly Cutaway[] {
  return CUTAWAYS.filter((c) => c.series === series);
}

export function cutawayMeta(c: Cutaway): string {
  return c.series ? `${SERIES[c.series].title}, ${c.order} of ${seriesPages(c.series).length}` : `${c.sections.length} sections`;
}

function link(c: Cutaway | undefined): CutawayLink | null {
  return c ? { slug: c.slug, title: c.title, href: cutawayHref(c.slug) } : null;
}

export function cutawayNav(c: Cutaway): CutawayNav {
  const pages = c.series ? seriesPages(c.series) : CUTAWAYS.filter((x) => !x.series && x.topics.some((t) => c.topics.includes(t)));
  const at = pages.findIndex((p) => p.slug === c.slug);
  return {
    series: c.series ? { title: SERIES[c.series].title, pages: pages.map((p) => ({ ...link(p)!, current: p.slug === c.slug })) } : null,
    previous: link(pages[at - 1]),
    next: link(pages[at + 1]),
  };
}
