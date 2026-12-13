import type { BlueprintRuntime, RunContext } from "../kit/types";

type PartId = "events" | "seats" | "checkout" | "account";
type ShellId = "shell" | "boxoffice";
type Variant = "one" | "vertical" | "fragments" | "shells";

const PARTS: readonly PartId[] = ["events", "seats", "checkout", "account"];
const FIRST: Readonly<Record<PartId, string>> = { events: "5.2.0", seats: "3.4.1", checkout: "2.8.0", account: "1.9.3" };
const FIRST_APP = "4.12.0";
const SEAT_ROWS = ["A", "B", "C", "D", "E"];
const PER_ROW = 8;

class MountError extends Error {}

interface Build {
  part: PartId;
  version: string;
  throws: boolean;
}

interface Bundle {
  version: string;
  modules: ReadonlyMap<PartId, Build>;
}

interface Entry {
  version: string;
  file: string;
}

interface Route {
  prefix: string;
  parts: readonly PartId[];
}

interface Shell {
  routes: readonly Route[];
  loaded: Map<PartId, Build>;
  mounted: Set<PartId>;
  path: string;
}

type Listener = (detail: string) => void;

class Channel {
  private readonly listeners = new Map<string, Set<Listener>>();

  on(type: string, fn: Listener): () => void {
    const set = this.listeners.get(type) ?? new Set<Listener>();
    set.add(fn);
    this.listeners.set(type, set);
    return () => set.delete(fn);
  }

  emit(type: string, detail: string): number {
    const set = this.listeners.get(type);
    if (!set) return 0;
    for (const fn of set) fn(detail);
    return set.size;
  }

  clear(): void {
    this.listeners.clear();
  }
}

class TicketsApi {
  private readonly seats = new Map<string, "free" | "held" | "sold">();
  private readonly holds = new Map<string, string>();
  private nextHold = 1;

  constructor() {
    SEAT_ROWS.forEach((row, r) => {
      for (let n = 1; n <= PER_ROW; n++) this.seats.set(`${row}${n}`, (r * PER_ROW + n) % 3 === 0 ? "sold" : "free");
    });
  }

  free(): number {
    return [...this.seats.values()].filter((s) => s === "free").length;
  }

  hold(): { id: string; seat: string } | null {
    const seat = [...this.seats.entries()].find(([, s]) => s === "free")?.[0];
    if (!seat) return null;
    this.seats.set(seat, "held");
    const id = `H${this.nextHold++}`;
    this.holds.set(id, seat);
    return { id, seat };
  }

  readHold(id: string): string | undefined {
    return this.holds.get(id);
  }
}

interface World {
  files: Map<string, Build>;
  manifest: Map<PartId, Entry>;
  released: Map<PartId, string[]>;
  latest: Map<PartId, string>;
  bundles: Map<string, Bundle>;
  live: string[];
  latestApp: string;
  appLoaded: string | null;
  shells: Map<ShellId, Shell>;
  api: TicketsApi;
  channel: Channel;
  basket: string[];
}

const CUSTOMER: readonly Route[] = [
  { prefix: "/events", parts: ["events"] },
  { prefix: "/events/:id/seats", parts: ["seats"] },
  { prefix: "/checkout", parts: ["checkout"] },
  { prefix: "/account", parts: ["account"] },
];

const CUSTOMER_PAGE: readonly Route[] = [
  { prefix: "/events", parts: ["events"] },
  { prefix: "/events/:id", parts: ["account", "events", "seats", "checkout"] },
  { prefix: "/checkout", parts: ["account", "checkout"] },
  { prefix: "/account", parts: ["account"] },
];

const BOX_OFFICE: readonly Route[] = [
  { prefix: "/sell/:id", parts: ["seats"] },
  { prefix: "/sell/:id/pay", parts: ["checkout"] },
];

const segments = (path: string): string[] => path.split("?")[0].split("/").filter(Boolean);

function matches(prefix: string, path: string): boolean {
  const p = segments(prefix);
  const s = segments(path);
  return p.length <= s.length && p.every((seg, i) => seg.startsWith(":") || seg === s[i]);
}

function route(routes: readonly Route[], path: string): Route | undefined {
  return routes
    .filter((r) => matches(r.prefix, path))
    .sort((a, b) => segments(b.prefix).length - segments(a.prefix).length)[0];
}

function bump(version: string): string {
  const [major, minor] = version.split(".").map(Number);
  return `${major}.${minor + 1}.0`;
}

function fileName(part: PartId, version: string): string {
  let h = 2166136261;
  for (const c of `${part}@${version}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return `${part}.${h.toString(16).padStart(8, "0")}.js`;
}

function seed(variant: Variant): World {
  const files = new Map<string, Build>();
  const manifest = new Map<PartId, Entry>();
  const modules = new Map<PartId, Build>();
  for (const part of PARTS) {
    const build: Build = { part, version: FIRST[part], throws: false };
    const file = fileName(part, build.version);
    files.set(file, build);
    manifest.set(part, { version: build.version, file });
    modules.set(part, build);
  }
  const shellFor = (routes: readonly Route[]): Shell => ({ routes, loaded: new Map(), mounted: new Set(), path: "" });
  return {
    files,
    manifest,
    released: new Map(PARTS.map((p) => [p, [FIRST[p]]])),
    latest: new Map(PARTS.map((p) => [p, FIRST[p]])),
    bundles: new Map([[FIRST_APP, { version: FIRST_APP, modules }]]),
    live: [FIRST_APP],
    latestApp: FIRST_APP,
    appLoaded: null,
    shells: new Map<ShellId, Shell>([
      ["shell", shellFor(variant === "fragments" ? CUSTOMER_PAGE : CUSTOMER)],
      ["boxoffice", shellFor(BOX_OFFICE)],
    ]),
    api: new TicketsApi(),
    channel: new Channel(),
    basket: [],
  };
}

const worlds = new Map<Variant, World>();
function world(variant: Variant): World {
  let w = worlds.get(variant);
  if (!w) {
    w = seed(variant);
    worlds.set(variant, w);
  }
  return w;
}

const liveApp = (w: World): Bundle => w.bundles.get(w.live[w.live.length - 1])!;

const ARROWS: Readonly<Record<ShellId, { enter: string; manifest: string; cdn: string; part: (p: PartId) => string; screen: string }>> = {
  shell: { enter: "c-browser-shell", manifest: "c-shell-manifest", cdn: "c-shell-cdn", part: (p) => `c-shell-${p}`, screen: "browser" },
  boxoffice: { enter: "c-clerk-box", manifest: "c-box-manifest", cdn: "c-box-cdn", part: (p) => `c-box-${p}`, screen: "clerk" },
};

function start(build: Build): void {
  if (build.throws) throw new MountError(`${build.part} ${build.version}`);
}

async function call(ctx: RunContext, part: PartId, label: string, answer: () => string): Promise<string> {
  if (ctx.variant === "vertical") {
    await ctx.hop(`c-${part}-bff`, label, { ms: 200 });
    await ctx.hop(`c-bff-${part}-api`, label, { ms: 300 });
    const result = answer();
    await ctx.hop(`c-bff-${part}-api`, result, { back: true, ms: 300 });
    await ctx.hop(`c-${part}-bff`, result, { back: true, ms: 200 });
    return result;
  }
  await ctx.hop(`c-${part}-api`, label, { ms: 360 });
  const result = answer();
  await ctx.hop(`c-${part}-api`, result, { back: true, ms: 360 });
  return result;
}

async function resolve(ctx: RunContext, w: World, id: ShellId, parts: readonly PartId[]): Promise<Map<PartId, Build | null>> {
  const shell = w.shells.get(id)!;
  const a = ARROWS[id];
  const entries = parts.map((p) => [p, w.manifest.get(p)!] as const);
  await ctx.hop(a.manifest, parts.length === 1 ? `where is ${parts[0]}` : `${parts.length} parts`, { ms: 260 });
  await ctx.hop(a.manifest, entries.map(([p, e]) => `${p} ${e.version}`).join(", "), { back: true, ms: 260 });
  const missing = entries.filter(([p, e]) => shell.loaded.get(p)?.version !== e.version);
  if (missing.length > 0) {
    await ctx.hop(a.cdn, missing.map(([, e]) => e.file).join(", "), { ms: 300 });
    let failed = 0;
    for (const [p, e] of missing) {
      const build = w.files.get(e.file);
      if (build) shell.loaded.set(p, build);
      else {
        shell.loaded.delete(p);
        failed += 1;
      }
    }
    await ctx.hop(a.cdn, failed ? `${failed} not found` : "200", { back: true, ms: 300, tone: failed ? "fail" : undefined });
  }
  return new Map(entries.map(([p, e]) => [p, shell.loaded.get(p)?.version === e.version ? shell.loaded.get(p)! : null]));
}

async function mount(ctx: RunContext, w: World, id: ShellId, part: PartId, build: Build | null): Promise<string | null> {
  const shell = w.shells.get(id)!;
  const arrow = ARROWS[id].part(part);
  if (!build) return `${part} did not load`;
  await ctx.hop(arrow, "mount", { ms: 240 });
  try {
    start(build);
  } catch (err) {
    if (!(err instanceof MountError)) throw err;
    shell.mounted.delete(part);
    await ctx.hop(arrow, "threw", { back: true, ms: 240, tone: "fail" });
    return `${part} ${build.version} threw`;
  }
  shell.mounted.add(part);
  if (part === "checkout" && ctx.variant === "fragments") {
    w.channel.on("seat-held", (seat) => w.basket.push(seat));
  }
  return null;
}

async function load(ctx: RunContext, w: World, id: ShellId, data: boolean, report?: PartId): Promise<void> {
  const shell = w.shells.get(id)!;
  const screen = ARROWS[id].screen;
  const r = route(shell.routes, shell.path);
  if (!r) {
    ctx.mark(screen, "no such route", "fail");
    return;
  }
  const builds = await resolve(ctx, w, id, r.parts);
  const failures = (await Promise.all(r.parts.map((p) => mount(ctx, w, id, p, builds.get(p) ?? null)))).filter((f): f is string => f !== null);
  const shown = r.parts.filter((p) => shell.mounted.has(p));
  const fallbacks = r.parts.filter((p) => !shell.mounted.has(p));
  if (r.parts.length === 1) {
    const p = r.parts[0];
    ctx.mark(id, failures[0] ?? `${p} ${builds.get(p)!.version}`, failures.length ? "fail" : "ok");
  } else {
    const reported = report && builds.get(report) ? `${report} ${builds.get(report)!.version}` : `${shown.length} parts loaded`;
    ctx.mark(id, failures[0] ?? reported, failures.length ? "fail" : "ok");
  }
  const seen = { free: null as number | null };
  if (data) {
    await Promise.all(
      shown
        .filter((p) => p === "seats" || p === "events")
        .map((p) =>
          call(ctx, p, p === "seats" ? "seat map" : "event", () => {
            if (p !== "seats") return "details";
            seen.free = w.api.free();
            return `${seen.free} free`;
          }),
        ),
    );
  }
  if (r.parts.length === 1) {
    const p = r.parts[0];
    if (fallbacks.length) ctx.mark(screen, `${p} fallback`, "fail");
    else ctx.mark(screen, p === "seats" && seen.free !== null ? `${seen.free} seats free` : `${p} shown`, "ok");
  } else {
    const text = fallbacks.length ? `${shown.length} parts, ${fallbacks.map((p) => p).join(", ")} fallback` : `${shown.length} parts shown`;
    ctx.mark(screen, text, fallbacks.length ? "fail" : "ok");
  }
}

async function open(ctx: RunContext, w: World, id: ShellId, path: string, report?: PartId): Promise<void> {
  const shell = w.shells.get(id)!;
  shell.loaded.clear();
  shell.mounted.clear();
  shell.path = path;
  if (id === "shell") {
    w.channel.clear();
    w.basket = [];
  }
  await ctx.hop(ARROWS[id].enter, `GET ${path}`, { ms: 360 });
  await load(ctx, w, id, true, report);
}

async function openOne(ctx: RunContext, w: World, path: string): Promise<void> {
  const shell = w.shells.get("shell")!;
  shell.mounted.clear();
  shell.path = path;
  w.appLoaded = null;
  await ctx.hop("c-browser-shell", `GET ${path}`, { ms: 360 });
  await renderOne(ctx, w);
}

async function renderOne(ctx: RunContext, w: World): Promise<void> {
  const shell = w.shells.get("shell")!;
  const bundle = liveApp(w);
  if (w.appLoaded !== bundle.version) {
    await ctx.hop("c-shell-cdn", `app ${bundle.version}`, { ms: 320 });
    await ctx.hop("c-shell-cdn", `${bundle.modules.size} modules`, { back: true, ms: 320 });
    w.appLoaded = bundle.version;
  }
  const part = route(shell.routes, shell.path)!.parts[0];
  const build = bundle.modules.get(part)!;
  await ctx.hop(`c-shell-${part}`, "render", { ms: 200 });
  try {
    start(build);
  } catch (err) {
    if (!(err instanceof MountError)) throw err;
    shell.mounted.delete(part);
    await ctx.hop(`c-shell-${part}`, "threw", { back: true, ms: 200, tone: "fail" });
    ctx.mark("shell", `app ${bundle.version}, ${part} threw`, "fail");
    ctx.mark("browser", `${part} fallback`, "fail");
    return;
  }
  shell.mounted.add(part);
  ctx.mark("shell", `app ${bundle.version}`, "ok");
  if (part === "seats") {
    const free = await call(ctx, "seats", "seat map", () => `${w.api.free()} free`);
    ctx.mark("browser", `${free.split(" ")[0]} seats free`, "ok");
  } else {
    ctx.mark("browser", `${part} shown`, "ok");
  }
}

const SEATS_PATH = "/events/41/seats";

async function openScenario(ctx: RunContext): Promise<void> {
  const v = ctx.variant as Variant;
  const w = world(v);
  if (v === "one") return openOne(ctx, w, SEATS_PATH);
  if (v === "fragments") return open(ctx, w, "shell", "/events/41");
  if (v === "shells") {
    await Promise.all([open(ctx, w, "shell", SEATS_PATH), open(ctx, w, "boxoffice", "/sell/41")]);
    return;
  }
  return open(ctx, w, "shell", SEATS_PATH);
}

async function pick(ctx: RunContext): Promise<void> {
  const v = ctx.variant as Variant;
  const w = world(v);
  const shell = w.shells.get("shell")!;
  if (!shell.mounted.has("seats")) {
    await openScenario(ctx);
    if (!shell.mounted.has("seats")) return;
    await ctx.wait(500);
  }
  let held: { id: string; seat: string } | null = null;
  await call(ctx, "seats", "hold a seat", () => {
    held = w.api.hold();
    return held ? `${held.seat} held` : "sold out";
  });
  const hold = held as { id: string; seat: string } | null;
  if (!hold) {
    ctx.mark("browser", "sold out", "fail");
    return;
  }

  if (v === "fragments") {
    await ctx.hop("e-seats-checkout", `seat held ${hold.seat}`, { ms: 420, tone: "event" });
    const delivered = w.channel.emit("seat-held", hold.seat);
    ctx.mark("browser", delivered ? `basket: ${w.basket.join(", ")}` : "basket not listening", delivered ? "ok" : "fail");
    return;
  }

  const next = `/checkout?hold=${hold.id}`;
  await ctx.hop("c-shell-seats", `navigate ${next}`, { back: true, ms: 240 });
  shell.path = next;
  if (v === "one") {
    shell.mounted.delete("seats");
    await renderOne(ctx, w);
  } else {
    await ctx.hop("c-shell-seats", "unmount", { ms: 240 });
    shell.mounted.delete("seats");
    await load(ctx, w, "shell", false);
  }
  if (!shell.mounted.has("checkout")) return;
  const id = new URLSearchParams(next.split("?")[1]).get("hold") ?? "";
  const seat = await call(ctx, "checkout", `read hold ${id}`, () => w.api.readHold(id) ?? "no hold");
  ctx.mark("browser", `checkout, seat ${seat}`, "ok");
}

async function releasePart(ctx: RunContext, w: World, part: PartId, throws: boolean): Promise<Entry> {
  const version = bump(w.latest.get(part)!);
  w.latest.set(part, version);
  const file = fileName(part, version);
  await ctx.hop("c-pipe-cdn", `upload ${file}`, { ms: 360, tone: "write" });
  w.files.set(file, { part, version, throws });
  await ctx.hop("c-pipe-cdn", "stored", { back: true, ms: 300, tone: "write" });
  await ctx.hop("c-pipe-manifest", `${part} ${version}`, { ms: 300, tone: "write" });
  const entry = { version, file };
  w.manifest.set(part, entry);
  w.released.get(part)!.push(version);
  await ctx.hop("c-pipe-manifest", "updated", { back: true, ms: 260, tone: "write" });
  return entry;
}

async function rollbackPart(ctx: RunContext, w: World, part: PartId): Promise<void> {
  const history = w.released.get(part)!;
  if (history.length < 2) return;
  history.pop();
  const version = history[history.length - 1];
  const file = fileName(part, version);
  if (!w.files.has(file)) return;
  await ctx.hop("c-pipe-manifest", `${part} back to ${version}`, { ms: 300, tone: "write" });
  w.manifest.set(part, { version, file });
  await ctx.hop("c-pipe-manifest", "updated", { back: true, ms: 260, tone: "write" });
}

async function releaseApp(ctx: RunContext, w: World, part: PartId, throws: boolean): Promise<void> {
  const current = liveApp(w);
  const version = bump(w.latestApp);
  w.latestApp = version;
  const modules = new Map(current.modules);
  const old = current.modules.get(part)!;
  modules.set(part, { part, version: bump(old.version), throws });
  await ctx.hop("c-pipe-cdn", `app ${version}, ${modules.size} modules`, { ms: 420, tone: "write" });
  w.bundles.set(version, { version, modules });
  w.live.push(version);
  await ctx.hop("c-pipe-cdn", "stored", { back: true, ms: 320, tone: "write" });
  ctx.mark("pipeline", `app ${version} live`, "write");
}

async function release(ctx: RunContext): Promise<void> {
  const v = ctx.variant as Variant;
  const w = world(v);
  if (v === "one") {
    await releaseApp(ctx, w, "checkout", false);
    await openOne(ctx, w, "/checkout");
    return;
  }
  await releasePart(ctx, w, "checkout", false);
  if (v === "fragments") return open(ctx, w, "shell", "/events/41", "checkout");
  if (v === "shells") {
    await Promise.all([open(ctx, w, "shell", "/checkout"), open(ctx, w, "boxoffice", "/sell/41/pay")]);
    return;
  }
  await open(ctx, w, "shell", "/checkout");
}

async function broken(ctx: RunContext): Promise<void> {
  const v = ctx.variant as Variant;
  const w = world(v);
  if (v === "one") {
    await releaseApp(ctx, w, "seats", true);
    await openOne(ctx, w, SEATS_PATH);
    await ctx.wait(1800);
    w.live.pop();
    const back = w.live[w.live.length - 1];
    await ctx.hop("c-pipe-cdn", `redeploy app ${back}`, { ms: 420, tone: "write" });
    await ctx.hop("c-pipe-cdn", "stored", { back: true, ms: 320, tone: "write" });
    ctx.mark("pipeline", `back to ${back}`, "write");
    await openOne(ctx, w, SEATS_PATH);
    return;
  }
  await releasePart(ctx, w, "seats", true);
  await openScenario(ctx);
  await ctx.wait(1800);
  await rollbackPart(ctx, w, "seats");
  await openScenario(ctx);
}

export const runtime: BlueprintRuntime = {
  scenarios: { open: openScenario, pick, release, broken },
  marks: (variant): Record<string, string> => (variant === "one" ? { pipeline: `app ${liveApp(world("one")).version} live` } : {}),
};
