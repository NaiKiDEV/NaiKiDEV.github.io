import type { BlueprintRuntime, RunContext, Tone } from "../kit/types";
import { compare, highest, maxSatisfying, parse, satisfies } from "./semver";

type Variant = "own" | "shared" | "singleton" | "importmap";
type Part = "shell" | "seats" | "checkout";
type Remote = Exclude<Part, "shell">;
type Change = "none" | "seats19" | "shell19";

const REMOTES: readonly Remote[] = ["seats", "checkout"];
const PARTS: readonly Part[] = ["shell", ...REMOTES];
const COPY: Record<Part, string> = { shell: "fw-shell", seats: "fw-seats", checkout: "fw-checkout" };
const BASE: Record<Part, string> = { shell: "/shell/", seats: "/seats/", checkout: "/checkout/" };

interface Build {
  version: string;
  range: string;
  strict: boolean;
}

function builds(v: Variant, change: Change): Record<Part, Build> {
  const out: Record<Part, Build> = {
    shell: { version: "18.3.1", range: "^18.3.1", strict: false },
    seats: { version: "18.2.0", range: "^18.2.0", strict: false },
    checkout: { version: "18.3.1", range: "^18.3.0", strict: v === "singleton" },
  };
  if (change === "seats19") out.seats = { version: "19.1.0", range: "^19.0.0", strict: false };
  if (change === "shell19") out.shell = { version: "19.1.0", range: "^19.1.0", strict: false };
  return out;
}

class UnsatisfiedSingleton extends Error {}

interface Provided {
  version: string;
  from: Part;
  loaded: boolean;
  users: Set<Part>;
}

class ShareScope {
  private readonly versions = new Map<string, Provided>();

  register(version: string, from: Part): void {
    parse(version);
    const current = this.versions.get(version);
    if (!current || (!current.loaded && from > current.from)) {
      this.versions.set(version, { version, from, loaded: false, users: new Set() });
    }
  }

  list(): string[] {
    return [...this.versions.keys()].sort((a, b) => compare(parse(a), parse(b)));
  }

  inRange(range: string): Provided {
    const version = maxSatisfying(this.list(), range);
    if (!version) throw new Error(`No version of react in ${range}`);
    return this.versions.get(version)!;
  }

  singleton(): Provided {
    const loaded = [...this.versions.values()].find((p) => p.loaded);
    if (loaded) return loaded;
    return this.versions.get(highest(this.list())!)!;
  }

  loadedCount(): number {
    return [...this.versions.values()].filter((p) => p.loaded).length;
  }

  all(): Provided[] {
    return [...this.versions.values()];
  }
}

interface ImportMap {
  imports: Record<string, string>;
  scopes: Record<string, Record<string, string>>;
}

const fileOf = (version: string): string => `/libs/react@${version}/index.js`;
const versionOf = (url: string): string => /react@([^/]+)\//.exec(url)![1]!;

function writeMap(b: Record<Part, Build>): ImportMap {
  const available = PARTS.map((p) => b[p].version);
  const top = b.shell.version;
  const map: ImportMap = { imports: { react: fileOf(top) }, scopes: {} };
  for (const part of REMOTES) {
    if (satisfies(top, b[part].range)) continue;
    const pick = maxSatisfying(available, b[part].range);
    if (!pick) throw new Error(`No version of react in ${b[part].range}`);
    map.scopes[BASE[part]] = { react: fileOf(pick) };
  }
  return map;
}

function resolve(map: ImportMap, specifier: string, referrer: string): string {
  const prefixes = Object.keys(map.scopes)
    .filter((prefix) => referrer.startsWith(prefix))
    .sort((a, b) => b.length - a.length);
  for (const prefix of prefixes) {
    const hit = map.scopes[prefix]![specifier];
    if (hit) return hit;
  }
  const hit = map.imports[specifier];
  if (!hit) throw new TypeError(`Failed to resolve module specifier "${specifier}"`);
  return hit;
}

const scopeCount = (map: ImportMap): number => Object.keys(map.scopes).length;
const mapMark = (map: ImportMap): string => {
  const n = scopeCount(map);
  const top = `react ${versionOf(map.imports.react!)}`;
  return n === 0 ? top : `${top}, ${n} scope${n === 1 ? "" : "s"}`;
};

const copies = (n: number): string => `${n} ${n === 1 ? "copy" : "copies"} of React`;
const needs = (b: Build): string => `needs ${b.range}${b.strict ? ", strict" : ""}`;

async function loadOwn(ctx: RunContext, b: Record<Part, Build>): Promise<void> {
  for (const p of PARTS) ctx.mark(COPY[p], `${b[p].version}, not loaded`);
  await ctx.hop("c-browser-shell", "GET shell", { ms: 380 });
  let loaded = 0;
  const own = async (part: Part, arrow: string): Promise<void> => {
    await ctx.hop(arrow, "import react from its bundle", { ms: 320 });
    loaded += 1;
    ctx.mark(COPY[part], `${b[part].version}, loaded`, "write");
    ctx.mark(part, `${b[part].version}, own copy`, "ok");
  };
  await own("shell", "c-shell-fwshell");
  await Promise.all(
    REMOTES.map(async (part) => {
      await ctx.hop(`c-shell-${part}`, `load ${part}`, { ms: 340 });
      await own(part, `c-${part}-fw${part}`);
    }),
  );
  ctx.mark("browser", copies(loaded), loaded > 1 ? "write" : "ok");
}

function copyMark(p: Provided): string {
  return p.loaded ? `${p.version}, used by ${p.users.size}` : `${p.version}, not loaded`;
}

async function loadShared(ctx: RunContext, v: Variant, b: Record<Part, Build>): Promise<void> {
  const scope = new ShareScope();
  for (const p of PARTS) ctx.mark(COPY[p], `${b[p].version}, not loaded`);
  ctx.mark("scope", "empty");
  await ctx.hop("c-browser-shell", "GET shell", { ms: 380 });

  await ctx.hop("c-shell-scope", `provide ${b.shell.version}`, { ms: 300 });
  scope.register(b.shell.version, "shell");
  ctx.mark("scope", `has ${scope.list().join(", ")}`, "event");
  await Promise.all(
    REMOTES.map(async (part) => {
      await ctx.hop(`c-shell-${part}`, `load ${part} entry`, { ms: 340 });
      await ctx.hop(`c-${part}-scope`, `provide ${b[part].version}`, { ms: 300 });
      scope.register(b[part].version, part);
      ctx.mark("scope", `has ${scope.list().join(", ")}`, "event");
    }),
  );

  const failed: Part[] = [];
  const consume = async (part: Part): Promise<void> => {
    const build = b[part];
    const arrow = `c-${part}-scope`;
    await ctx.hop(arrow, `react ${build.range}`, { ms: 300 });
    const chosen = v === "singleton" ? scope.singleton() : scope.inRange(build.range);
    const fits = satisfies(chosen.version, build.range);
    if (!fits && build.strict) {
      await ctx.hop(arrow, `unsatisfied ${chosen.version}, strict`, { back: true, ms: 300, tone: "fail" });
      throw new UnsatisfiedSingleton(part);
    }
    const tone: Tone = fits ? "ok" : "write";
    await ctx.hop(arrow, chosen.version, { back: true, ms: 300, tone });
    if (!chosen.loaded) {
      chosen.loaded = true;
      await ctx.hop(`c-scope-fw${chosen.from}`, `load ${chosen.version}`, { ms: 300 });
    }
    chosen.users.add(part);
    ctx.mark(COPY[chosen.from], copyMark(chosen), "write");
    if (!fits) ctx.mark(part, `${chosen.version}, not ${build.range}`, "write");
    else ctx.mark(part, `${chosen.version}, ${chosen.from === part ? "own copy" : `from ${chosen.from}`}`, "ok");
  };

  await consume("shell");
  await Promise.all(
    REMOTES.map(async (part) => {
      await ctx.hop(`c-shell-${part}`, `mount ${part}`, { ms: 300 });
      try {
        await consume(part);
      } catch (err) {
        if (!(err instanceof UnsatisfiedSingleton)) throw err;
        failed.push(part);
        ctx.mark(part, `error, needs ${b[part].range}`, "fail");
        await ctx.hop(`c-shell-${part}`, "failed, fallback shown", { back: true, ms: 300, tone: "fail" });
      }
    }),
  );

  for (const p of scope.all()) ctx.mark(COPY[p.from], copyMark(p), p.loaded ? "write" : undefined);
  const n = scope.loadedCount();
  const summary = failed.length ? `${copies(n)}, ${failed.length} failed` : copies(n);
  ctx.mark("browser", summary, failed.length ? "fail" : n > 1 ? "write" : "ok");
}

async function loadMapped(ctx: RunContext, b: Record<Part, Build>): Promise<void> {
  const map = writeMap(b);
  const fetched = new Set<string>();
  ctx.mark("map", mapMark(map), "event");
  ctx.mark("cdn", "nothing fetched");
  await ctx.hop("c-browser-shell", "GET shell with import map", { ms: 380 });

  const importReact = async (part: Part): Promise<void> => {
    const arrow = `c-${part}-map`;
    await ctx.hop(arrow, `import "react"`, { ms: 300 });
    const url = resolve(map, "react", `${BASE[part]}main.js`);
    const scoped = url !== map.imports.react;
    await ctx.hop(arrow, url, { back: true, ms: 300 });
    if (!fetched.has(url)) {
      fetched.add(url);
      await ctx.hop("c-map-cdn", `GET ${url}`, { ms: 320 });
      ctx.mark("cdn", `fetched ${[...fetched].map(versionOf).join(", ")}`, "write");
    }
    ctx.mark(part, `${versionOf(url)}, ${scoped ? "scoped" : "shared"}`, scoped ? "write" : "ok");
  };

  await importReact("shell");
  await Promise.all(
    REMOTES.map(async (part) => {
      await ctx.hop(`c-shell-${part}`, `import ${part}`, { ms: 340 });
      await importReact(part);
    }),
  );
  ctx.mark("browser", copies(fetched.size), fetched.size > 1 ? "write" : "ok");
}

function load(change: Change) {
  return async (ctx: RunContext): Promise<void> => {
    const v = ctx.variant as Variant;
    const b = builds(v, change);
    if (v === "own") return loadOwn(ctx, b);
    if (v === "importmap") return loadMapped(ctx, b);
    return loadShared(ctx, v, b);
  };
}

export const runtime: BlueprintRuntime = {
  scenarios: { load: load("none"), seats19: load("seats19"), shell19: load("shell19") },
  marks: (variant) => {
    const v = variant as Variant;
    const b = builds(v, "none");
    const out: Record<string, string> = {};
    for (const p of PARTS) out[COPY[p]] = b[p].version;
    if (v === "own") return out;
    for (const p of PARTS) out[p] = needs(b[p]);
    if (v === "importmap") out.map = mapMark(writeMap(b));
    return out;
  },
};
