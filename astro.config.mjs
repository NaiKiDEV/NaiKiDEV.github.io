// @ts-check
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";
import mdx from "@astrojs/mdx";
import react from "@astrojs/react";
import { satteri } from "@astrojs/markdown-satteri";
import { figureLinks } from "./src/lib/shiki-figure-links.ts";
import { codeCopy } from "./src/lib/shiki-copy.ts";

const site = process.env.SITE_URL ?? "http://localhost:4321";
const base = process.env.BASE_PATH ?? "/";
const root = base.endsWith("/") ? base : `${base}/`;

export default defineConfig({
  site,
  base,
  redirects: {
    "/work": root,
    "/writing": `${root}library/#posts`,
    "/patterns": `${root}library/#lessons`,
  },
  integrations: [mdx(), react(), sitemap()],
  markdown: {
    processor: satteri({ features: { smartPunctuation: false } }),
    shikiConfig: { theme: "github-dark-dimmed", transformers: [figureLinks(), codeCopy()] },
  },
});
