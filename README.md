# naikidev-aboutme

Personal site of Paulius Čepovič: projects as short case studies (problem,
architecture, decisions), writing, and a 3D halftone gallery of every screenshot.

Design: the architecture idea is the site. The home page leads with a short about,
lists work and writing, and shows the drawing of the project you point at. Each case study pairs a drawing of the
project with its decisions; opening a decision lights up the parts it touches.
Drawings use real notation: cylinders for storage, dashed boxes for outside
services, dashed lines for events. Posts are MDX with live figures (src/figures/)
that run the post's own code. Screenshots live only in the 3D gallery, which
/work/gallery/#<slug> opens at a given project.

## Stack

Astro (static), TypeScript, three.js for the gallery only. No framework runtime
on the content pages.

```
src/content/projects/*.md   one file per project: summary, stack, links, shots,
                            intro, facts, diagram (nodes/edges), decisions
src/content/posts/*.mdx     writing, with live figures from src/figures/ (React islands)
src/content.config.ts       schemas for both collections
src/data/site.ts            name, role, links, and the anonymised private work
src/pages/                  /, /work/, /work/[slug]/, /work/gallery/, /writing/...
src/lib/diagram.ts          diagram layout: 16px grid, right-angle connectors routed
                            through the gaps between boxes
src/components/Explainer.astro  diagram + decisions, with the highlight behaviour
src/gallery/                the halftone fly-through (three.js), used by /work/gallery/
src/styles/global.css       design tokens and shared primitives
public/shots/               optimised screenshots (WebP)
```

## Adding a project

Add `src/content/projects/<slug>.md` with the frontmatter fields from
`content.config.ts`. `diagram` nodes sit on a small grid (`col`, `row`). Connectors
turn in the gap next to their source, so avoid edges that would run across a box
in the same row or column. Each decision lists the node ids it `touches`. Keep
claims to what the code and docs show.

## Adding a post

Add `src/content/posts/<slug>.md` with `title`, `date`, `summary`, `tags` and
`draft`. Drafts show in `pnpm dev`, and in a build made with `SHOW_DRAFTS=true`;
they're left out of normal builds and the RSS feed.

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
(`.github/workflows/deploy.yml`). In the repository settings, set Pages to
deploy from GitHub Actions.

The workflow sets `SITE_URL` and `BASE_PATH` from the Pages settings, so the
same code works as a user site (`<user>.github.io`, base `/`) or a project
site (`<user>.github.io/<repo>/`). Internal links go through `url()` in
`src/lib/url.ts` so they keep the base path.

To build by hand: `SITE_URL=https://example.com BASE_PATH=/sub pnpm build`.
