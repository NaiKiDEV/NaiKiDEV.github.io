import type { BlueprintRuntime, RunContext } from "../kit/types";
import { BASE, REMOTES, UnsatisfiedSingleton, World, resolve, sizeOf, type Change, type Copy, type PartId, type VariantId } from "./model";
import { satisfies } from "./semver";
import { view } from "./view";

interface Run {
  readonly ctx: RunContext;
  readonly w: World;
  readonly arriving: Map<Copy, Promise<void>>;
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

async function fetchCopy(r: Run, copy: Copy, arrow: string, label: string): Promise<void> {
  copy.loading = true;
  await r.ctx.hop(arrow, label, { ms: 340, tone: "read", carry: `${sizeOf(copy.version)} kB, ${copy.version}` });
  copy.loading = false;
  copy.loaded = true;
}

function download(r: Run, copy: Copy, arrow: string, label: string): Promise<void> {
  const known = r.arriving.get(copy);
  if (known) return known;
  const arrival = fetchCopy(r, copy, arrow, label);
  r.arriving.set(copy, arrival);
  return arrival;
}

async function loadOwn(r: Run): Promise<void> {
  const { ctx, w } = r;
  await ctx.hop("c-browser-shell", "GET shell", { ms: 380, tone: "read", carry: "GET shell" });
  w.ready = true;
  const own = async (part: PartId, arrow: string): Promise<void> => {
    const copy = w.copies[part];
    await download(r, copy, arrow, `react ${copy.version} from its own bundle`);
    copy.users.push(part);
    w.results.set(part, { version: copy.version, from: part, fits: true, failed: false });
    w.mounted.add(part);
  };
  await own("shell", "c-shell-fwshell");
  await Promise.all(
    REMOTES.map(async (part) => {
      await ctx.hop(`c-shell-${part}`, `load ${part}`, { ms: 340, tone: "read", carry: `load ${part}` });
      await own(part, `c-${part}-fw${part}`);
    }),
  );
}

async function loadShared(r: Run): Promise<void> {
  const { ctx, w } = r;
  const { builds: b, scope } = w;
  await ctx.hop("c-browser-shell", "GET shell", { ms: 380, tone: "read", carry: "GET shell" });
  w.ready = true;
  await ctx.hop("c-shell-scope", `provide ${b.shell.version}`, { ms: 340, tone: "event", carry: `has ${b.shell.version}` });
  scope.register(b.shell.version, "shell");
  await Promise.all(
    REMOTES.map(async (part) => {
      await ctx.hop(`c-shell-${part}`, `load the entry file of ${part}`, { ms: 340, tone: "read", carry: "entry file" });
      await ctx.hop(`c-${part}-scope`, `provide ${b[part].version}`, { ms: 340, tone: "event", carry: `has ${b[part].version}` });
      scope.register(b[part].version, part);
    }),
  );

  const consume = async (part: PartId): Promise<void> => {
    const build = b[part];
    const arrow = `c-${part}-scope`;
    await ctx.hop(arrow, `react ${build.range}`, { ms: 320, tone: "read", carry: `react ${build.range}` });
    const chosen = w.variant === "singleton" ? scope.singleton() : scope.inRange(build.range);
    const fits = satisfies(chosen.version, build.range);
    const failed = !fits && build.strict;
    const result = { version: chosen.version, from: chosen.from, fits, failed };
    w.picks.set(part, result);
    if (failed) {
      ctx.mark(part, "", "fail");
      await ctx.hop(arrow, `only ${chosen.version}, strict`, { back: true, ms: 320, tone: "fail", carry: `only ${chosen.version}` });
      w.results.set(part, result);
      throw new UnsatisfiedSingleton(part);
    }
    await ctx.hop(arrow, fits ? chosen.version : `${chosen.version}, with a warning`, { back: true, ms: 320, tone: fits ? "ok" : "write", carry: fits ? chosen.version : `${chosen.version}, warning` });
    w.results.set(part, result);
    const copy = w.copies[chosen.from];
    chosen.loaded = true;
    await download(r, copy, `c-scope-fw${chosen.from}`, `load ${chosen.version}`);
    copy.users.push(part);
    w.mounted.add(part);
  };

  await consume("shell");
  await Promise.all(
    REMOTES.map(async (part) => {
      await ctx.hop(`c-shell-${part}`, `mount ${part}`, { ms: 300, tone: "read", carry: "mount" });
      try {
        await consume(part);
      } catch (err) {
        if (!(err instanceof UnsatisfiedSingleton)) throw err;
        await ctx.hop(`c-shell-${part}`, "failed, fallback shown", { back: true, ms: 300, tone: "fail", carry: "failed" });
        w.fallbacks.add(part);
      }
    }),
  );
}

async function loadMapped(r: Run): Promise<void> {
  const { ctx, w } = r;
  await ctx.hop("c-browser-shell", "GET shell with its import map", { ms: 380, tone: "read", carry: "GET shell" });
  w.ready = true;
  const importReact = async (part: PartId): Promise<void> => {
    const arrow = `c-${part}-map`;
    await ctx.hop(arrow, `import "react"`, { ms: 320, tone: "read", carry: `import "react"` });
    const url = resolve(w.map, "react", `${BASE[part]}main.js`);
    const file = w.files.get(url)!;
    const result = { version: file.version, from: "map", fits: satisfies(file.version, w.builds[part].range), failed: false } as const;
    w.picks.set(part, result);
    await ctx.hop(arrow, url, { back: true, ms: 320, tone: "ok", carry: `react@${file.version}` });
    w.results.set(part, result);
    await download(r, file, "c-map-cdn", `GET ${url}`);
    file.users.push(part);
    w.mounted.add(part);
  };
  await importReact("shell");
  await Promise.all(
    REMOTES.map(async (part) => {
      await ctx.hop(`c-shell-${part}`, `import ${part}`, { ms: 340, tone: "read", carry: `load ${part}` });
      await importReact(part);
    }),
  );
}

function load(change: Change) {
  return async (ctx: RunContext): Promise<void> => {
    const w = new World(ctx.variant as VariantId, change);
    worlds.set(ctx.variant, w);
    const r: Run = { ctx, w, arriving: new Map() };
    if (w.variant === "own") return loadOwn(r);
    if (w.variant === "importmap") return loadMapped(r);
    return loadShared(r);
  };
}

export const runtime: BlueprintRuntime = {
  scenarios: { load: load("none"), seats19: load("seats19"), shell19: load("shell19") },
  view: (variant) => view(world(variant)),
};
