import rss from "@astrojs/rss";
import type { APIContext } from "astro";
import { getPosts } from "../lib/content";
import { SITE } from "../data/site";
import { url } from "../lib/url";

export async function GET(context: APIContext): Promise<Response> {
  if (!context.site) throw new Error("Set `site` in astro.config.mjs (SITE_URL) to build the RSS feed.");
  const posts = await getPosts();
  return rss({
    title: `${SITE.name}: writing`,
    description: "Notes from experiments and projects.",
    site: context.site,
    items: posts.map((post) => ({
      title: post.data.title,
      description: post.data.summary,
      pubDate: post.data.date,
      link: url(`/writing/${post.id}/`),
      categories: post.data.tags,
    })),
  });
}
