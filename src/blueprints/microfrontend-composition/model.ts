export type PartId = "events" | "seats" | "checkout";
export type VariantId = "build" | "server" | "client" | "iframe";
type Policy = "immutable" | "no-cache";

export const PARTS: readonly PartId[] = ["events", "seats", "checkout"];
export const NAMES: Readonly<Record<PartId, string>> = { events: "Events", seats: "Seats", checkout: "Checkout" };

const FIRST: Readonly<Record<PartId, string>> = { events: "1.8.0", seats: "2.3.1", checkout: "3.1.2" };

export function hash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0").slice(0, 6);
}

type Semver = readonly [number, number, number];

export function parse(version: string): Semver {
  const [a = 0, b = 0, c = 0] = version.split(".").map(Number);
  return [a, b, c];
}

export function compare(a: string, b: string): number {
  const x = parse(a);
  const y = parse(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
  return 0;
}

export function satisfies(version: string, range: string): boolean {
  if (!range.startsWith("^")) return compare(version, range) === 0;
  const floor = range.slice(1);
  const [major] = parse(floor);
  return parse(version)[0] === major && compare(version, floor) >= 0;
}

function nextMinor(version: string): string {
  const [a, b] = parse(version);
  return `${a}.${b + 1}.0`;
}

export interface Route {
  readonly pattern: string;
  readonly page: string;
  readonly parts: readonly PartId[];
}

export const ROUTES: readonly Route[] = [
  { pattern: "/events/:id/seats", page: "seat page", parts: ["events", "seats"] },
  { pattern: "/events", page: "event list", parts: ["events"] },
  { pattern: "/checkout", page: "checkout", parts: ["checkout"] },
];

export const SEAT_PAGE = "/events/12/seats";
export const CHECKOUT = "/checkout";

export function match(path: string): Route {
  const segments = path.split("/").filter(Boolean);
  const found = ROUTES.find((r) => {
    const want = r.pattern.split("/").filter(Boolean);
    return want.length === segments.length && want.every((w, i) => w.startsWith(":") || w === segments[i]);
  });
  if (!found) throw new Error(`No route for ${path}`);
  return found;
}

export interface File {
  readonly path: string;
  readonly etag: string;
  readonly policy: Policy;
  readonly body: string;
}

export interface Origin {
  get(path: string): File | undefined;
}

class Cdn implements Origin {
  readonly files = new Map<string, File>();
  blocked: string | null = null;

  put(path: string, body: string, policy: Policy): File {
    const file = { path, body, policy, etag: hash(body) };
    this.files.set(path, file);
    return file;
  }

  get(path: string): File | undefined {
    if (this.blocked && path.startsWith(this.blocked)) return undefined;
    return this.files.get(path);
  }

  list(policy: Policy): File[] {
    return [...this.files.values()].filter((f) => f.policy === policy).sort((a, b) => (a.path < b.path ? -1 : 1));
  }
}

export const MANIFEST_PATH = "/manifest.json";

export class Manifest implements Origin {
  readonly current: Record<PartId, string> = { ...FIRST };
  readonly history: Record<PartId, string[]> = { events: [], seats: [], checkout: [] };

  point(part: PartId, version: string): void {
    this.history[part].push(this.current[part]);
    this.current[part] = version;
  }

  rollback(part: PartId): string | null {
    const previous = this.history[part].pop();
    if (!previous) return null;
    this.current[part] = previous;
    return previous;
  }

  snapshot(): Record<PartId, string> {
    return { ...this.current };
  }

  get(path: string): File | undefined {
    if (path !== MANIFEST_PATH) return undefined;
    const body = JSON.stringify(this.current);
    return { path, body, policy: "no-cache", etag: hash(body) };
  }
}

export type Outcome = "cached" | "not-modified" | "fetched" | "missing";

class HttpCache {
  private readonly entries = new Map<string, { etag: string; policy: Policy; body: string }>();

  lookup(path: string): string | null {
    const hit = this.entries.get(path);
    return hit && hit.policy === "immutable" ? hit.body : null;
  }

  request(origin: Origin, path: string): { outcome: Outcome; body: string | null } {
    const held = this.entries.get(path);
    const file = origin.get(path);
    if (!file) return { outcome: "missing", body: null };
    if (held && held.etag === file.etag) return { outcome: "not-modified", body: held.body };
    this.entries.set(path, { etag: file.etag, policy: file.policy, body: file.body });
    return { outcome: "fetched", body: file.body };
  }
}

export class Registry {
  readonly versions: Record<PartId, string[]> = { events: [FIRST.events], seats: [FIRST.seats], checkout: [FIRST.checkout] };

  publish(part: PartId, version: string): void {
    this.versions[part].push(version);
  }

  latest(part: PartId): string {
    return [...this.versions[part]].sort(compare).at(-1)!;
  }

  resolve(part: PartId, range: string): string | null {
    const fits = this.versions[part].filter((v) => satisfies(v, range)).sort(compare);
    return fits.at(-1) ?? null;
  }
}

export interface Bundle {
  readonly hash: string;
  readonly parts: Readonly<Record<PartId, string>>;
}

class ShellBuild {
  readonly ranges: Readonly<Record<PartId, string>> = { events: "^1.8.0", seats: "^2.3.0", checkout: "^3.1.0" };
  readonly bundles: Bundle[] = [];
  installed: Bundle | null = null;
  live = -1;

  build(registry: Registry): Bundle {
    const parts = {} as Record<PartId, string>;
    for (const p of PARTS) {
      const v = registry.resolve(p, this.ranges[p]);
      if (!v) throw new Error(`No version of ${p} matches ${this.ranges[p]}`);
      parts[p] = v;
    }
    const bundle = { hash: hash(JSON.stringify(parts)), parts };
    const known = this.bundles.findIndex((b) => b.hash === bundle.hash);
    if (known >= 0) return this.bundles[known]!;
    this.bundles.push(bundle);
    return bundle;
  }

  deploy(cdn: Cdn, bundle: Bundle): void {
    cdn.put(`/app.${bundle.hash}.js`, JSON.stringify(bundle.parts), "immutable");
    cdn.put("/index.html", bundle.hash, "no-cache");
    this.live = this.bundles.indexOf(bundle);
    this.installed ??= bundle;
  }
}

export function entryPath(variant: VariantId, part: PartId, version: string): string {
  const name = variant === "iframe" ? "index" : variant === "server" ? "client" : "entry";
  const ext = variant === "iframe" ? "html" : "js";
  return `/${part}/${version}/${name}.${hash(`${variant}:${part}@${version}`)}.${ext}`;
}

const SHELL_FILE = `/shell.${hash("shell@5.2.0")}.js`;

const HALL = ["ffsffsff", "sffsffsf", "fsffsffs", "ffsffsff", "sffsffsf"];

export interface Screen {
  readonly lines?: readonly string[];
  readonly seats?: readonly string[];
  readonly fields?: readonly string[];
}

export function render(part: PartId, version: string): Screen {
  if (part === "events") return { lines: ["Night Trains", "21 March"] };
  if (part === "checkout") return { fields: ["Name", "Card"] };
  const aisle = compare(version, "2.4.0") >= 0;
  return { seats: aisle ? HALL.map((row) => `${row.slice(0, 4)} ${row.slice(4)}`) : HALL };
}

export type Mounted = string | "fallback";

interface Calls {
  bootstrap: number;
  mount: number;
  unmount: number;
}

export class Tab {
  readonly mounted = new Map<PartId, Mounted>();
  readonly loading = new Set<PartId>();
  readonly calls = new Map<PartId, Calls>();
  manifest: Record<PartId, string> | null = null;
  bundle: Record<PartId, string> | null = null;
  ready = false;

  path: string;

  constructor(path: string) {
    this.path = path;
  }

  get route(): Route {
    return match(this.path);
  }

  count(part: PartId, call: keyof Calls): void {
    const calls = this.calls.get(part) ?? { bootstrap: 0, mount: 0, unmount: 0 };
    calls[call] += 1;
    this.calls.set(part, calls);
  }
}

interface Step {
  readonly name: string;
  done: boolean;
}

export interface Job {
  readonly title: string;
  readonly version: string;
  readonly steps: readonly Step[];
}

interface Response {
  readonly parts: readonly PartId[];
  readonly html: Map<PartId, Mounted>;
  sent: boolean;
}

export class World {
  readonly cdn = new Cdn();
  readonly manifest = new Manifest();
  readonly registry = new Registry();
  readonly shell = new ShellBuild();
  readonly services: Record<PartId, Set<string>> = { events: new Set([FIRST.events]), seats: new Set([FIRST.seats]), checkout: new Set([FIRST.checkout]) };
  readonly cache = new HttpCache();
  readonly tabs: Tab[] = [];
  readonly outcomes = new Map<string, Outcome>();
  readonly fresh = new Set<string>();
  response: Response | null = null;
  job: Job | null = null;
  down: PartId | null = null;

  constructor(readonly variant: VariantId) {
    if (variant === "build") {
      this.shell.deploy(this.cdn, this.shell.build(this.registry));
      return;
    }
    if (variant !== "server") {
      this.cdn.put("/index.html", SHELL_FILE, "no-cache");
      this.cdn.put(SHELL_FILE, "shell", "immutable");
    }
    for (const p of PARTS) this.upload(p, FIRST[p]);
  }

  get tab(): Tab | null {
    return this.tabs[this.tabs.length - 1] ?? null;
  }

  get release(): string {
    return nextMinor(FIRST.seats);
  }

  upload(part: PartId, version: string): File {
    return this.cdn.put(entryPath(this.variant, part, version), `${part}@${version}`, "immutable");
  }

  isFresh(part: PartId, version: string): boolean {
    return this.fresh.has(`${part}@${version}`);
  }
}
