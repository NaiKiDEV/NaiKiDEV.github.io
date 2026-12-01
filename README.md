# naikidev-aboutme

Personal site of Paulius Čepovič: projects as case studies and writing.

Each case study is a 3D drawing of the project's architecture. The pieces sit on
a drafting board, data moves between them as packets, and each decision is a
camera shot with its own animation. Opening a piece shows what it does.
Screenshots open inside the scene, as a window or a phone, and develop from a
halftone print into the real image. Without WebGL the page shows a flat drawing
and the screenshots instead.

## Stack

Astro (static), TypeScript, three.js for the case studies. React only hydrates
the live figures in posts.

```
src/content/projects/*.md   one file per project: summary, stack, links, shots,
                            intro, facts, diagram (nodes with a role), decisions
src/content/posts/*.mdx     writing, with live figures from src/figures/ (React islands)
src/content.config.ts       schemas for both collections
src/data/site.ts            name, role, links, and the anonymised private work
src/pages/                  /, /work/, /work/[slug]/, /writing/...
src/scene/                  the 3D engine: print pipeline, shape kit, flows,
                            camera, the annotation UI and the screenshot preview
src/scenes/<slug>.ts        one scene per project: pieces, routes, shots, beats
src/lib/diagram.ts          the flat drawing (home page, /work, no-WebGL fallback)
src/lib/url.ts              internal links, with the deploy base path in front
src/styles/global.css       design tokens and shared primitives
public/shots/               optimised screenshots (WebP)
```

## Adding a project

Add `src/content/projects/<slug>.md` with the frontmatter fields from
`content.config.ts`. Each diagram node has a `role`: what that piece does for the
system. Each decision says what was chosen, why, and what it cost, and lists the
node ids it `touches`. Keep claims to what the code and docs show.

Then add `src/scenes/<slug>.ts` and register it in `src/scenes/index.ts`. A
project without a scene gets the flat case study.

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
