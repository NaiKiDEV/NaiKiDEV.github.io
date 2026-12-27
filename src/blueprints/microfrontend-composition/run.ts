import type { BlueprintRuntime, RunContext, Tone } from "../kit/types";
import { CHECKOUT, MANIFEST_PATH, SEAT_PAGE, Tab, World, entryPath, match, type Job, type Origin, type Outcome, type PartId, type VariantId } from "./model";
import { view } from "./view";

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

function begin(ctx: RunContext): Run {
  const w = new World(ctx.variant as VariantId);
  worlds.set(ctx.variant, w);
  return { ctx, w };
}

function unseen(r: Run): Run {
  const ctx: RunContext = { variant: r.ctx.variant, signal: r.ctx.signal, hop: async () => {}, mark() {}, wait: async () => {} };
  return { ctx, w: r.w };
}

const STATUS: Readonly<Record<Outcome, string>> = { fetched: "200 OK", "not-modified": "304 Not Modified", missing: "404 Not Found", cached: "" };

const short = (path: string): string => (path.length > 22 ? path.slice(path.lastIndexOf("/") + 1) : path);

async function get(r: Run, arrow: string, origin: Origin, path: string): Promise<string | null> {
  const held = r.w.cache.lookup(path);
  if (held !== null) {
    r.w.outcomes.set(path, "cached");
    return held;
  }
  await r.ctx.hop(arrow, `GET ${path}`, { ms: 320, tone: "read", carry: short(path) });
  const res = r.w.cache.request(origin, path);
  const tone: Tone = res.outcome === "missing" ? "fail" : "read";
  await r.ctx.hop(arrow, STATUS[res.outcome], { back: true, ms: 320, tone, carry: STATUS[res.outcome].slice(0, 3) });
  r.w.outcomes.set(path, res.outcome);
  return res.body;
}

function versionIn(body: string): string {
  return body.split("@")[1] ?? body;
}

function giveUp(r: Run, tab: Tab, part: PartId): void {
  tab.loading.delete(part);
  tab.mounted.set(part, "fallback");
  r.ctx.mark(part, "", "fail");
}

async function start(r: Run, tab: Tab, part: PartId, version: string): Promise<void> {
  const first = !tab.calls.get(part)?.bootstrap;
  await r.ctx.hop(`c-shell-${part}`, first ? "bootstrap, then mount" : "mount", { ms: 280, tone: "read", carry: first ? "bootstrap, mount" : "mount" });
  if (first) tab.count(part, "bootstrap");
  tab.count(part, "mount");
  tab.loading.delete(part);
  tab.mounted.set(part, version);
}

async function mountOne(r: Run, tab: Tab, part: PartId): Promise<void> {
  const { ctx, w } = r;
  if (w.variant === "build") {
    await start(r, tab, part, tab.bundle![part]);
    return;
  }
  const version = tab.manifest?.[part];
  if (!version) throw new Error(`The tab has no manifest entry for ${part}`);
  const path = entryPath(w.variant, part, version);
  tab.loading.add(part);
  if (w.variant === "client") {
    const body = await get(r, "c-shell-cdn", w.cdn, path);
    if (body === null) giveUp(r, tab, part);
    else await start(r, tab, part, versionIn(body));
    return;
  }
  await ctx.hop(`c-shell-${part}`, `add a frame for ${path}`, { ms: 280, tone: "read", carry: "add frame" });
  const body = await get(r, `c-${part}-cdn`, w.cdn, path);
  if (body === null) {
    await ctx.wait(TIMEOUT_MS);
    giveUp(r, tab, part);
    return;
  }
  await ctx.hop(`c-shell-${part}`, "ready", { back: true, ms: 280, tone: "read", carry: "ready" });
  tab.loading.delete(part);
  tab.mounted.set(part, versionIn(body));
}

async function fragment(r: Run, part: PartId, version: string): Promise<string | null> {
  const { ctx, w } = r;
  await ctx.hop(`c-shell-${part}`, `GET the ${part} fragment`, { ms: 300, tone: "read", carry: `GET ${part}` });
  if (w.down === part || !w.services[part].has(version)) {
    await ctx.wait(TIMEOUT_MS);
    ctx.mark(part, "", "fail");
    return null;
  }
  await ctx.hop(`c-shell-${part}`, "HTML", { back: true, ms: 300, tone: "read", carry: `${part} HTML` });
  return version;
}

async function serverPage(r: Run, tab: Tab): Promise<void> {
  const { ctx, w } = r;
  w.response = null;
  await ctx.hop("c-browser-shell", `GET ${tab.path}`, { ms: 360, tone: "read", carry: tab.path });
  const parts = tab.route.parts;
  const response = { parts, html: new Map<PartId, string>(), sent: false };
  w.response = response;
  await ctx.hop("c-shell-manifest", "read", { ms: 280, tone: "read", carry: `${parts.length === 1 ? parts[0] : `${parts.length} parts`}?` });
  const lookup = w.manifest.snapshot();
  await ctx.hop("c-shell-manifest", "addresses", { back: true, ms: 280, tone: "read", carry: "addresses" });
  await Promise.all(
    parts.map(async (p) => {
      response.html.set(p, (await fragment(r, p, lookup[p])) ?? "fallback");
    }),
  );
  await ctx.hop("c-browser-shell", "the whole page as HTML", { back: true, ms: 420, tone: "read", carry: "whole page" });
  response.sent = true;
  tab.ready = true;
  for (const [p, version] of response.html) tab.mounted.set(p, version);
  await Promise.all(
    parts.map(async (p) => {
      const version = response.html.get(p)!;
      if (version !== "fallback") await get(r, "c-browser-cdn", w.cdn, entryPath("server", p, version));
    }),
  );
}

async function load(r: Run): Promise<void> {
  const { w } = r;
  const tab = new Tab(SEAT_PAGE);
  w.tabs.push(tab);
  w.outcomes.clear();
  if (w.variant === "server") return serverPage(r, tab);
  const index = await get(r, "c-browser-cdn", w.cdn, "/index.html");
  if (index === null) throw new Error("The page itself is missing");
  if (w.variant === "build") {
    const app = await get(r, "c-browser-cdn", w.cdn, `/app.${index}.js`);
    if (app === null) throw new Error("The bundle is missing");
    tab.bundle = JSON.parse(app) as Record<PartId, string>;
    tab.ready = true;
  } else {
    await get(r, "c-browser-cdn", w.cdn, index);
    tab.ready = true;
    const manifest = await get(r, "c-shell-manifest", w.manifest, MANIFEST_PATH);
    if (manifest === null) throw new Error("The manifest is missing");
    tab.manifest = JSON.parse(manifest) as Record<PartId, string>;
  }
  await Promise.all(tab.route.parts.map((p) => mountOne(r, tab, p)));
}

async function loadPage(ctx: RunContext): Promise<void> {
  await load(begin(ctx));
}

async function again(ctx: RunContext): Promise<void> {
  const r = begin(ctx);
  await load(unseen(r));
  r.w.tabs.pop();
  await load(r);
}

async function checkout(ctx: RunContext): Promise<void> {
  const r = begin(ctx);
  const { w } = r;
  await load(unseen(r));
  w.outcomes.clear();
  await ctx.wait(300);
  if (w.variant === "server") {
    w.tabs.pop();
    const tab = new Tab(CHECKOUT);
    w.tabs.push(tab);
    return serverPage(r, tab);
  }
  const tab = w.tab!;
  const next = match(CHECKOUT);
  await Promise.all(
    [...tab.mounted.keys()]
      .filter((p) => !next.parts.includes(p))
      .map(async (p) => {
        const word = w.variant === "iframe" ? "remove frame" : "unmount";
        await ctx.hop(`c-shell-${p}`, word, { ms: 300, tone: "read", carry: word });
        tab.count(p, "unmount");
        tab.mounted.delete(p);
      }),
  );
  tab.path = CHECKOUT;
  await Promise.all(next.parts.map((p) => mountOne(r, tab, p)));
}

function job(w: World, title: string, version: string, steps: readonly string[]): Job {
  const created = { title, version, steps: steps.map((name) => ({ name, done: false })) };
  w.job = created;
  return created;
}

async function step(r: Run, j: Job, i: number, arrow: string, label: string, carry: string, apply: () => void, ms = 380): Promise<void> {
  await r.ctx.hop(arrow, label, { ms, tone: "write", carry });
  apply();
  await r.ctx.hop(arrow, "done", { back: true, ms: 260, tone: "write", carry: "ok" });
  j.steps[i]!.done = true;
}

async function deployBundle(r: Run, label: string, apply: () => void): Promise<void> {
  await r.ctx.hop("c-shell-cdn", label, { ms: 420, tone: "write", carry: label });
  apply();
  await r.ctx.hop("c-shell-cdn", "stored", { back: true, ms: 280, tone: "write", carry: "ok" });
}

async function release(r: Run): Promise<void> {
  const { ctx, w } = r;
  const version = w.release;
  const name = `seats ${version}`;
  w.fresh.add(`seats@${version}`);
  if (w.variant === "build") {
    const j = job(w, "release", version, ["publish the package"]);
    await step(r, j, 0, "c-pipeline-registry", `publish ${name}`, name, () => w.registry.publish("seats", version));
    await ctx.wait(400);
    await ctx.hop("c-shell-registry", "install", { ms: 320, tone: "write", carry: `seats ${w.shell.ranges.seats}` });
    const bundle = w.shell.build(w.registry);
    await ctx.hop("c-shell-registry", `seats ${bundle.parts.seats}`, { back: true, ms: 320, tone: "write", carry: `seats ${bundle.parts.seats}` });
    w.shell.installed = bundle;
    await ctx.wait(300);
    await deployBundle(r, "deploy the bundle", () => w.shell.deploy(w.cdn, bundle));
    return;
  }
  const service = w.variant === "server";
  const j = job(w, "release", version, [...(service ? ["start the service"] : []), "upload the files", "change the manifest"]);
  let at = 0;
  if (service) await step(r, j, at++, "c-pipeline-seats", `start service ${version}`, name, () => w.services.seats.add(version));
  await step(r, j, at++, "c-pipeline-cdn", `upload ${entryPath(w.variant, "seats", version)}`, name, () => w.upload("seats", version));
  await step(r, j, at, "c-pipeline-manifest", `seats is now ${version}`, name, () => w.manifest.point("seats", version));
}

async function releaseSeats(ctx: RunContext): Promise<void> {
  const r = begin(ctx);
  await load(unseen(r));
  r.w.outcomes.clear();
  await ctx.wait(200);
  await release(r);
  await ctx.wait(600);
  await load(r);
}

async function rollback(ctx: RunContext): Promise<void> {
  const r = begin(ctx);
  const { w } = r;
  const quiet = unseen(r);
  await load(quiet);
  w.tabs.pop();
  await release(quiet);
  await load(quiet);
  w.outcomes.clear();
  w.fresh.clear();
  await ctx.wait(200);
  if (w.variant === "build") {
    const previous = w.shell.bundles[w.shell.live - 1]!;
    w.fresh.add(`seats@${previous.parts.seats}`);
    w.job = null;
    w.shell.installed = previous;
    await deployBundle(r, "deploy the old bundle", () => w.shell.deploy(w.cdn, previous));
  } else {
    const target = w.manifest.history.seats.at(-1)!;
    w.fresh.add(`seats@${target}`);
    const j = job(w, "roll back to", target, ["change the manifest"]);
    await step(r, j, 0, "c-pipeline-manifest", `seats back to ${target}`, `seats ${target}`, () => w.manifest.rollback("seats"));
  }
  await ctx.wait(600);
  await load(r);
}

async function fail(ctx: RunContext): Promise<void> {
  const r = begin(ctx);
  if (r.w.variant === "server") r.w.down = "seats";
  else r.w.cdn.blocked = "/seats/";
  await load(r);
}

export const runtime: BlueprintRuntime = {
  scenarios: { load: loadPage, again, checkout, release: releaseSeats, rollback, fail },
  view: (variant) => view(world(variant)),
};
