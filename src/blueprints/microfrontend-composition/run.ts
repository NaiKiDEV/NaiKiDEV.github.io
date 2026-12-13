import type { BlueprintRuntime, RunContext } from "../kit/types";
import {
  CHECKOUT,
  HttpCache,
  MANIFEST_PATH,
  SEAT_PAGE,
  Tab,
  Tally,
  World,
  entryPath,
  match,
  nextMinor,
  type Origin,
  type PartId,
  type VariantId,
} from "./model";

const TIMEOUT_MS = 1300;

interface Run {
  readonly ctx: RunContext;
  readonly w: World;
}

const worlds = new Map<string, World>();

function world(variant: string): World {
  let w = worlds.get(variant);
  if (!w) {
    w = new World(variant as VariantId);
    worlds.set(variant, w);
  }
  return w;
}

function paint(r: Run): void {
  for (const [piece, m] of Object.entries(r.w.marks())) r.ctx.mark(piece, m.text, m.tone);
}

const STATUS = { fetched: "200 OK", "not-modified": "304 Not Modified", missing: "404 Not Found", cached: "" } as const;

async function get(r: Run, arrow: string, origin: Origin, path: string, tally: Tally): Promise<string | null> {
  const held = r.w.cache.lookup(path);
  if (held !== null) {
    tally.add("cached");
    return held;
  }
  await r.ctx.hop(arrow, `GET ${path}`, { ms: 300 });
  const res = r.w.cache.request(origin, path);
  tally.add(res.outcome);
  await r.ctx.hop(arrow, STATUS[res.outcome], { back: true, ms: 300, tone: res.outcome === "missing" ? "fail" : undefined });
  return res.body;
}

function versionIn(body: string): string {
  return body.split("@")[1] ?? body;
}

async function mountOne(r: Run, tab: Tab, part: PartId, tally: Tally): Promise<void> {
  const { ctx, w } = r;
  if (w.variant === "build") {
    await ctx.hop(`c-shell-${part}`, "mount", { ms: 260 });
    tab.mounted.set(part, tab.bundle?.[part] ?? "fallback");
    paint(r);
    return;
  }
  const version = tab.manifest?.[part];
  if (!version) throw new Error(`The tab has no manifest entry for ${part}`);
  const path = entryPath(w.variant, part, version);
  if (w.variant === "client") {
    const body = await get(r, "c-shell-cdn", w.cdn, path, tally);
    if (body === null) {
      tab.mounted.set(part, "fallback");
      paint(r);
      return;
    }
    await ctx.hop(`c-shell-${part}`, "mount", { ms: 260 });
    tab.mounted.set(part, versionIn(body));
    paint(r);
    return;
  }
  await ctx.hop(`c-shell-${part}`, "set the frame source", { ms: 260 });
  const body = await get(r, `c-${part}-cdn`, w.cdn, path, tally);
  if (body === null) {
    await ctx.wait(TIMEOUT_MS);
    tab.mounted.set(part, "fallback");
    paint(r);
    return;
  }
  await ctx.hop(`c-shell-${part}`, "ready", { back: true, ms: 260 });
  tab.mounted.set(part, versionIn(body));
  paint(r);
}

async function mountAll(r: Run, tab: Tab, parts: readonly PartId[], tally: Tally): Promise<void> {
  await Promise.all(parts.map((p) => mountOne(r, tab, p, tally)));
}

async function fragment(r: Run, part: PartId, version: string): Promise<string | null> {
  const { ctx, w } = r;
  await ctx.hop(`c-shell-${part}`, `fragment ${part}`, { ms: 280 });
  const up = w.down !== part && w.services[part].has(version);
  if (!up) {
    await ctx.wait(TIMEOUT_MS);
    return null;
  }
  await ctx.hop(`c-shell-${part}`, "HTML", { back: true, ms: 280 });
  return version;
}

async function serverPage(r: Run, tab: Tab, tally: Tally): Promise<void> {
  const { ctx, w } = r;
  await ctx.hop("c-browser-shell", `GET ${tab.path}`, { ms: 340 });
  await ctx.hop("c-shell-manifest", "read", { ms: 240 });
  const lookup = w.manifest.snapshot();
  await ctx.hop("c-shell-manifest", "entries", { back: true, ms: 240 });
  const parts = tab.route.parts;
  const html = await Promise.all(parts.map((p) => fragment(r, p, lookup[p])));
  parts.forEach((p, i) => tab.mounted.set(p, html[i] ?? "fallback"));
  await ctx.hop("c-browser-shell", "HTML", { back: true, ms: 340 });
  tally.add("fetched");
  paint(r);
  await Promise.all(
    parts.map(async (p, i) => {
      const version = html[i];
      if (version) await get(r, "c-browser-cdn", w.cdn, entryPath("server", p, version), tally);
    }),
  );
}

async function load(r: Run, prefix = ""): Promise<void> {
  const { w } = r;
  const tab = new Tab(SEAT_PAGE);
  w.tab = tab;
  w.lastLoad = "";
  paint(r);
  const tally = new Tally();
  if (w.variant === "server") {
    await serverPage(r, tab, tally);
  } else {
    const index = await get(r, "c-browser-cdn", w.cdn, "/index.html", tally);
    if (index === null) throw new Error("The page itself is missing");
    if (w.variant === "build") {
      const app = await get(r, "c-browser-cdn", w.cdn, `/app.${index}.js`, tally);
      if (app === null) throw new Error("The bundle is missing");
      tab.bundle = JSON.parse(app) as Record<PartId, string>;
    } else {
      await get(r, "c-browser-cdn", w.cdn, index, tally);
      const manifest = await get(r, "c-shell-manifest", w.manifest, MANIFEST_PATH, tally);
      if (manifest === null) throw new Error("The manifest is missing");
      tab.manifest = JSON.parse(manifest) as Record<PartId, string>;
    }
    await mountAll(r, tab, tab.route.parts, tally);
  }
  w.lastLoad = prefix + tally.text();
  paint(r);
}

async function loadPage(ctx: RunContext): Promise<void> {
  await load({ ctx, w: world(ctx.variant) });
}

async function checkout(ctx: RunContext): Promise<void> {
  const r = { ctx, w: world(ctx.variant) };
  const { w } = r;
  if (!w.tab || w.tab.path !== SEAT_PAGE) await load(r);
  await ctx.wait(500);
  const tally = new Tally();
  if (w.variant === "server") {
    const tab = new Tab(CHECKOUT);
    w.tab = tab;
    paint(r);
    await serverPage(r, tab, tally);
  } else {
    const tab = w.tab!;
    const next = match(CHECKOUT);
    const leaving = [...tab.mounted.keys()].filter((p) => !next.parts.includes(p));
    await Promise.all(
      leaving.map(async (p) => {
        await ctx.hop(`c-shell-${p}`, "unmount", { ms: 260 });
        tab.mounted.delete(p);
        paint(r);
      }),
    );
    tab.path = CHECKOUT;
    paint(r);
    await mountAll(
      r,
      tab,
      next.parts.filter((p) => !tab.mounted.has(p)),
      tally,
    );
  }
  w.lastLoad = tally.text() || "no requests";
  paint(r);
}

async function release(r: Run): Promise<string> {
  const { ctx, w } = r;
  if (!w.tab || w.tab.path !== SEAT_PAGE) {
    await load(r);
    await ctx.wait(500);
  }
  const version = nextMinor(w.newest("seats"));
  w.released.seats.push(version);
  w.releasing = `seats ${version}`;
  paint(r);
  if (w.variant === "build") {
    await ctx.hop("c-pipeline-registry", `publish seats ${version}`, { ms: 320 });
    w.registry.publish("seats", version);
    paint(r);
    await ctx.hop("c-pipeline-registry", "published", { back: true, ms: 320 });
    await ctx.wait(400);
    await ctx.hop("c-shell-registry", "install", { ms: 320 });
    const bundle = w.shell.build(w.registry);
    await ctx.hop("c-shell-registry", `seats ${bundle.parts.seats}`, { back: true, ms: 320 });
    await ctx.hop("c-shell-cdn", "deploy the bundle", { ms: 360 });
    w.shell.deploy(w.cdn, bundle);
    paint(r);
    await ctx.hop("c-shell-cdn", "stored", { back: true, ms: 360 });
    return version;
  }
  if (w.variant === "server") {
    await ctx.hop("c-pipeline-seats", `deploy service ${version}`, { ms: 340 });
    w.services.seats.add(version);
    await ctx.hop("c-pipeline-seats", "running", { back: true, ms: 340 });
  }
  await ctx.hop("c-pipeline-cdn", `upload seats ${version}`, { ms: 340 });
  w.upload("seats", version);
  paint(r);
  await ctx.hop("c-pipeline-cdn", "stored", { back: true, ms: 340 });
  await ctx.hop("c-pipeline-manifest", `seats to ${version}`, { ms: 320 });
  w.manifest.point("seats", version);
  paint(r);
  await ctx.hop("c-pipeline-manifest", "updated", { back: true, ms: 320 });
  return version;
}

async function releaseSeats(ctx: RunContext): Promise<void> {
  await release({ ctx, w: world(ctx.variant) });
}

async function rollback(ctx: RunContext): Promise<void> {
  const r = { ctx, w: world(ctx.variant) };
  const { w } = r;
  if (w.variant === "build") {
    if (w.shell.live < 1) {
      await release(r);
      await ctx.wait(500);
    }
    const previous = w.shell.bundles[w.shell.live - 1]!;
    w.releasing = `back to seats ${previous.parts.seats}`;
    paint(r);
    await ctx.hop("c-shell-cdn", "redeploy the previous bundle", { ms: 360 });
    w.shell.deploy(w.cdn, previous);
    paint(r);
    await ctx.hop("c-shell-cdn", "stored", { back: true, ms: 360 });
  } else {
    if (w.manifest.history.seats.length === 0) {
      await release(r);
      await ctx.wait(500);
    }
    const target = w.manifest.history.seats.at(-1)!;
    w.releasing = `back to seats ${target}`;
    paint(r);
    await ctx.hop("c-pipeline-manifest", `seats to ${target}`, { ms: 320 });
    w.manifest.rollback("seats");
    paint(r);
    await ctx.hop("c-pipeline-manifest", "updated", { back: true, ms: 320 });
  }
  await ctx.wait(500);
  await load(r);
}

async function fail(ctx: RunContext): Promise<void> {
  const r = { ctx, w: world(ctx.variant) };
  const { w } = r;
  const files = w.variant === "client" || w.variant === "iframe";
  if (files) {
    w.cache = new HttpCache();
    w.cdn.blocked = "/seats/";
  }
  if (w.variant === "server") w.down = "seats";
  try {
    await load(r, files ? "new visitor: " : "");
  } finally {
    w.cdn.blocked = null;
    w.down = null;
  }
  if (w.variant === "build") ctx.mark("seats", "bundled", "ok");
}

export const runtime: BlueprintRuntime = {
  scenarios: { load: loadPage, checkout, release: releaseSeats, rollback, fail },
  marks: (variant) => {
    const out: Record<string, string> = {};
    for (const [piece, m] of Object.entries(world(variant).marks())) out[piece] = m.text;
    return out;
  },
};
