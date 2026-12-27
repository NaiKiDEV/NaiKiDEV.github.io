import type { BlueprintRuntime, RunContext } from "../kit/types";
import { MountError, World, bump, fileName, start, type Build, type Hold, type PartId, type Screen, type ShellId, type VariantId } from "./model";
import { view } from "./view";

interface Run {
  readonly ctx: RunContext;
  readonly w: World;
}

interface Lines {
  readonly enter: string;
  readonly manifest: string;
  readonly cdn: string;
  readonly part: (p: PartId) => string;
}

const ARROWS: Readonly<Record<ShellId, Lines>> = {
  shell: { enter: "c-browser-shell", manifest: "c-shell-manifest", cdn: "c-shell-cdn", part: (p) => `c-shell-${p}` },
  boxoffice: { enter: "c-clerk-box", manifest: "c-box-manifest", cdn: "c-box-cdn", part: (p) => `c-box-${p}` },
};

const SEATS_PATH = "/events/41/seats";
const PAGE_PATH = "/events/41";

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

async function call(r: Run, part: PartId, ask: string, answer: () => string, write = false): Promise<void> {
  const { ctx } = r;
  const tone = write ? "write" : "read";
  if (r.w.variant === "vertical") {
    await ctx.hop(`c-${part}-bff`, ask, { ms: 220, carry: ask, tone });
    await ctx.hop(`c-bff-${part}-api`, ask, { ms: 260, tone });
    const result = answer();
    await ctx.hop(`c-bff-${part}-api`, result, { back: true, ms: 260, tone });
    await ctx.hop(`c-${part}-bff`, result, { back: true, ms: 220, carry: result, tone });
    return;
  }
  await ctx.hop(`c-${part}-api`, ask, { ms: 340, carry: ask, tone });
  const result = answer();
  await ctx.hop(`c-${part}-api`, result, { back: true, ms: 340, carry: result, tone });
}

async function resolve(r: Run, id: ShellId, parts: readonly PartId[]): Promise<Map<PartId, Build | null>> {
  const { ctx, w } = r;
  const shell = w.shells[id];
  const a = ARROWS[id];
  const one = parts.length === 1;
  await ctx.hop(a.manifest, one ? `where is ${parts[0]}` : `where are ${parts.length} parts`, { ms: 300, carry: one ? `${parts[0]}?` : `${parts.length} parts?`, tone: "read" });
  const entries = parts.map((p) => [p, w.manifest.get(p)!] as const);
  await ctx.hop(a.manifest, entries.map(([p, e]) => `${p} ${e.version}`).join(", "), { back: true, ms: 300, carry: one ? `${parts[0]} ${entries[0]![1].version}` : `${parts.length} entries`, tone: "read" });
  const missing = entries.filter(([p, e]) => shell.loaded.get(p)?.version !== e.version);
  if (missing.length > 0) {
    for (const [p] of missing) shell.loading.add(p);
    const files = missing.map(([, e]) => e.file);
    await ctx.hop(a.cdn, `GET ${files.join(", ")}`, { ms: 320, carry: one ? files[0] : `${files.length} files`, tone: "read" });
    const found = missing.map(([p, e]) => [p, w.files.get(e.file)] as const);
    const failed = found.filter(([, build]) => !build).length;
    await ctx.hop(a.cdn, failed ? `${failed} not found` : "200", { back: true, ms: 320, carry: failed ? "404" : "200", tone: failed ? "fail" : "read" });
    for (const [p, build] of found) {
      shell.loading.delete(p);
      if (build) shell.loaded.set(p, build);
      else shell.loaded.delete(p);
    }
  }
  return new Map(entries.map(([p, e]) => [p, shell.loaded.get(p)?.version === e.version ? shell.loaded.get(p)! : null]));
}

async function mount(r: Run, id: ShellId, part: PartId, build: Build | null): Promise<boolean> {
  const { ctx, w } = r;
  const shell = w.shells[id];
  const arrow = ARROWS[id].part(part);
  if (!build) {
    shell.failed.set(part, { version: w.current(part), why: "didn't load" });
    ctx.mark(part, "", "fail");
    return false;
  }
  await ctx.hop(arrow, w.variant === "one" ? "render" : "mount", { ms: 260, carry: w.variant === "one" ? "render" : "mount", tone: "read" });
  try {
    start(build);
  } catch (err) {
    if (!(err instanceof MountError)) throw err;
    shell.mounted.delete(part);
    w.thrown.add(`${part}@${build.version}`);
    ctx.mark(part, "", "fail");
    await ctx.hop(arrow, "threw an error", { back: true, ms: 260, tone: "fail", carry: "error" });
    shell.failed.set(part, { version: build.version, why: "failed to start" });
    return false;
  }
  shell.mounted.add(part);
  if (part === "checkout" && w.variant === "fragments") w.channel.on("seat-held", (seat) => w.basket.push(seat));
  return true;
}

async function fetchData(r: Run, id: ShellId, part: PartId): Promise<void> {
  if (part !== "seats" && part !== "events") return;
  let screen: Screen = {};
  await call(r, part, part === "seats" ? "seat map" : "event", () => {
    screen = part === "seats" ? r.w.api.seatMap() : r.w.api.event();
    return part === "seats" ? `${screen.free} free` : (screen.title ?? "");
  });
  r.w.shells[id].screens.set(part, screen);
}

async function load(r: Run, id: ShellId, data: boolean): Promise<void> {
  const shell = r.w.shells[id];
  const found = shell.route;
  if (!found) throw new Error(`No route for ${shell.path}`);
  const builds = await resolve(r, id, found.parts);
  await Promise.all(
    found.parts.map(async (p) => {
      const up = await mount(r, id, p, builds.get(p) ?? null);
      if (up && data) await fetchData(r, id, p);
    }),
  );
}

async function open(r: Run, id: ShellId, path: string): Promise<void> {
  const shell = r.w.shells[id];
  shell.visit(path);
  if (id === "shell") {
    r.w.channel.clear();
    r.w.basket.length = 0;
  }
  await r.ctx.hop(ARROWS[id].enter, `GET ${path}`, { ms: 380, carry: `GET ${path}`, tone: "read" });
  shell.ready = true;
  await load(r, id, true);
}

async function openOne(r: Run, path: string): Promise<void> {
  const shell = r.w.shells.shell;
  shell.visit(path);
  r.w.appLoaded = null;
  await r.ctx.hop("c-browser-shell", `GET ${path}`, { ms: 380, carry: `GET ${path}`, tone: "read" });
  await renderOne(r);
}

async function renderOne(r: Run): Promise<void> {
  const { ctx, w } = r;
  const shell = w.shells.shell;
  const bundle = w.app();
  if (w.appLoaded !== bundle.version) {
    await ctx.hop("c-shell-cdn", `GET app ${bundle.version}`, { ms: 340, carry: `app ${bundle.version}`, tone: "read" });
    await ctx.hop("c-shell-cdn", `${bundle.modules.size} modules in one file`, { back: true, ms: 340, carry: `${bundle.modules.size} modules`, tone: "read" });
    w.appLoaded = bundle.version;
    for (const [p, build] of bundle.modules) shell.loaded.set(p, build);
  }
  shell.ready = true;
  const part = shell.route!.parts[0]!;
  if (await mount(r, "shell", part, bundle.modules.get(part)!)) await fetchData(r, "shell", part);
}

function show(r: Run): Promise<unknown> {
  if (r.w.variant === "one") return openOne(r, SEATS_PATH);
  if (r.w.variant === "fragments") return open(r, "shell", PAGE_PATH);
  if (r.w.variant === "shells") return Promise.all([open(r, "shell", SEATS_PATH), open(r, "boxoffice", "/sell/41")]);
  return open(r, "shell", SEATS_PATH);
}

function showCheckout(r: Run): Promise<unknown> {
  if (r.w.variant === "one") return openOne(r, "/checkout");
  if (r.w.variant === "fragments") return open(r, "shell", PAGE_PATH);
  if (r.w.variant === "shells") return Promise.all([open(r, "shell", "/checkout"), open(r, "boxoffice", "/sell/41/pay")]);
  return open(r, "shell", "/checkout");
}

async function openScenario(ctx: RunContext): Promise<void> {
  await show(begin(ctx));
}

async function pick(ctx: RunContext): Promise<void> {
  const r = begin(ctx);
  const { w } = r;
  await show(unseen(r));
  const shell = w.shells.shell;
  await ctx.wait(300);
  let hold: Hold | null = null;
  await call(
    r,
    "seats",
    "hold a seat",
    () => {
      hold = w.api.hold();
      return hold ? `${hold.seat} held` : "sold out";
    },
    true,
  );
  const held = hold as Hold | null;
  if (!held) return;
  shell.screens.set("seats", w.api.seatMap());

  if (w.variant === "fragments") {
    await ctx.hop("e-seats-checkout", `seat held ${held.seat}`, { ms: 640, tone: "event", carry: `seat held ${held.seat}` });
    w.channel.emit("seat-held", held.seat);
    return;
  }

  await ctx.wait(500);
  const next = `/checkout?hold=${held.id}`;
  await ctx.hop("c-shell-seats", `navigate to ${next}`, { back: true, ms: 420, carry: next, tone: "read" });
  shell.path = next;
  if (w.variant === "one") {
    shell.clear();
    await renderOne(r);
  } else {
    await ctx.hop("c-shell-seats", "unmount", { ms: 260, carry: "unmount", tone: "read" });
    shell.clear();
    await load(r, "shell", false);
  }
  const id = new URLSearchParams(next.split("?")[1]).get("hold") ?? "";
  let seat: string | undefined;
  await call(r, "checkout", `hold ${id}`, () => {
    seat = w.api.readHold(id);
    return seat ? `seat ${seat}` : "no hold";
  });
  shell.screens.set("checkout", { held: seat ? [seat] : [] });
}

async function releasePart(r: Run, part: PartId, throws: boolean): Promise<void> {
  const { ctx, w } = r;
  const build = w.next(part, throws);
  const { version } = build;
  const name = `${part} ${version}`;
  w.fresh.add(`${part}@${version}`);
  w.job = { what: part, version };
  await ctx.hop("c-pipe-cdn", `upload ${fileName(part, version)}`, { ms: 420, tone: "write", carry: name });
  w.store(build);
  await ctx.hop("c-pipe-cdn", "stored", { back: true, ms: 300, tone: "write", carry: "stored" });
  await ctx.hop("c-pipe-manifest", `${part} is now ${version}`, { ms: 380, tone: "write", carry: name });
  w.manifest.set(part, { version, file: fileName(part, version) });
  w.released.get(part)!.push(version);
  await ctx.hop("c-pipe-manifest", "updated", { back: true, ms: 280, tone: "write", carry: "updated" });
}

async function rollbackPart(r: Run, part: PartId): Promise<void> {
  const { ctx, w } = r;
  const history = w.released.get(part)!;
  history.pop();
  const version = history[history.length - 1]!;
  w.fresh.clear();
  w.fresh.add(`${part}@${version}`);
  w.job = { what: part, version };
  await ctx.hop("c-pipe-manifest", `${part} back to ${version}`, { ms: 420, tone: "write", carry: `${part} ${version}` });
  w.manifest.set(part, { version, file: fileName(part, version) });
  await ctx.hop("c-pipe-manifest", "updated", { back: true, ms: 280, tone: "write", carry: "updated" });
}

async function releaseApp(r: Run, part: PartId, throws: boolean): Promise<void> {
  const { ctx, w } = r;
  const current = w.app();
  const version = bump(current.version);
  const modules = new Map(current.modules);
  const build = w.next(part, throws);
  modules.set(part, build);
  w.fresh.add(`app@${version}`);
  w.fresh.add(`${part}@${build.version}`);
  w.job = { what: "app", version };
  await ctx.hop("c-pipe-cdn", `app ${version}, ${modules.size} modules`, { ms: 460, tone: "write", carry: `${modules.size} modules` });
  w.bundles.push({ version, modules });
  w.live.push(version);
  await ctx.hop("c-pipe-cdn", "stored", { back: true, ms: 320, tone: "write", carry: "live" });
}

async function rollbackApp(r: Run): Promise<void> {
  const { ctx, w } = r;
  const back = w.live[w.live.length - 2]!;
  w.fresh.clear();
  w.fresh.add(`app@${back}`);
  w.job = { what: "app", version: back };
  await ctx.hop("c-pipe-cdn", `deploy app ${back} again`, { ms: 460, tone: "write", carry: `${w.app().modules.size} modules` });
  w.live.pop();
  await ctx.hop("c-pipe-cdn", "stored", { back: true, ms: 320, tone: "write", carry: "live" });
}

async function release(ctx: RunContext): Promise<void> {
  const r = begin(ctx);
  await showCheckout(unseen(r));
  await ctx.wait(200);
  if (r.w.variant === "one") await releaseApp(r, "checkout", false);
  else await releasePart(r, "checkout", false);
  await ctx.wait(500);
  await showCheckout(r);
}

async function broken(ctx: RunContext): Promise<void> {
  const r = begin(ctx);
  const one = r.w.variant === "one";
  await show(unseen(r));
  await ctx.wait(200);
  if (one) await releaseApp(r, "seats", true);
  else await releasePart(r, "seats", true);
  await ctx.wait(400);
  await show(r);
  await ctx.wait(1400);
  if (one) await rollbackApp(r);
  else await rollbackPart(r, "seats");
  await ctx.wait(400);
  await show(r);
}

export const runtime: BlueprintRuntime = {
  scenarios: { open: openScenario, pick, release, broken },
  view: (variant) => view(world(variant)),
};
