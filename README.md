# naikidev-aboutme

Personal site of Paulius Čepovič: projects and writing.

The home page is a three.js drafting board with a small model of each project.
Each project page is a 3D drawing of its architecture, with chapters as camera
shots and screenshots that open inside the scene. Without WebGL both fall back
to flat drawings and plain links.

## Stack

Astro (static), TypeScript, three.js. React only hydrates the live figures in
posts.

```
src/content/projects/*.md   one file per project: summary, stack, links, shots,
                            intro, facts, diagram (nodes with a role), decisions
src/content/posts/*.mdx     posts, with live figures from src/figures/
src/content.config.ts       schemas for both collections
src/data/site.ts            name, links, featured projects, anonymised private work
src/pages/                  /, /work/[slug]/, /writing/[slug]/, rss.xml, 404
src/scene/                  3D engine: print pipeline, shape kit, flows, camera,
                            annotation UI, screenshot preview; hub/ is the home page
src/scenes/<slug>.ts        one scene per project; home.ts builds the home board
src/figures/                post figures; kit/ holds the shared pieces
src/components/post/        Pitfall, Pitfalls and code-to-figure links
src/lib/                    content helpers, flat diagram, url(), Shiki transformer
src/styles/                 site.css (tokens, header), reading.css (posts, 404)
public/shots/               screenshots (WebP)
```

## Adding a project

Add `src/content/projects/<slug>.md` with the frontmatter from
`content.config.ts`. Copy is short and in the present tense: how each part works
and why. Each diagram node has a `role`, and each decision (a chapter in the
scene) lists the node ids it `touches`. Keep claims to what the code shows.

Then add `src/scenes/<slug>.ts` and register it in `src/scenes/index.ts`. Only
projects with a scene get a page.

## Adding a post

Add `src/content/posts/<slug>.mdx` with `title`, `short`, `date`, `summary`,
`tags` and `draft`. Drafts show in `pnpm dev` and in builds with
`SHOW_DRAFTS=true`, and are left out of normal builds and the RSS feed.

Figures are React islands that import the same module the post's code comes
from. The shared kit:

- `<Pitfalls>` and `<Pitfall title figure flag>`: each pitfall title is a switch
  that sets a flag on a figure, and a figure passed as `slot="figure"` stays
  docked above the list.
- Code-to-figure links: a fenced block with `fig=<id>` in its meta, and a
  trailing `// [!fig part]` on a line, links that line to a part of the figure.
  The marker is removed from the output.
- `src/figures/kit/flags.ts` holds the flags and focus shared between islands.
- `src/figures/kit/tape/` runs code on a virtual clock and draws a timeline you
  can scrub.
- `src/figures/kit/bench/` embeds a small 3D figure using the scene renderer.

## Develop

```
pnpm install
pnpm dev        # http://localhost:4321, drafts visible
pnpm check      # astro sync + tsc
pnpm build      # static output in dist/ (set SITE_URL for RSS and the sitemap)
pnpm preview
```

## Deploy

Pushing to `main` builds the site and publishes it to GitHub Pages
(`.github/workflows/deploy.yml`). The workflow sets `SITE_URL` and `BASE_PATH`
from the Pages settings, so the same code works as a user site or a project
site. Internal links go through `url()` in `src/lib/url.ts` to keep the base
path.

To build by hand: `SITE_URL=https://example.com BASE_PATH=/sub pnpm build`.
