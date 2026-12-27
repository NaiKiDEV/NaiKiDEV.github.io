export type PartId = "events" | "seats" | "checkout" | "account";
export type ShellId = "shell" | "boxoffice";
export type VariantId = "one" | "vertical" | "fragments" | "shells";

export const PARTS: readonly PartId[] = ["events", "seats", "checkout", "account"];
export const VARIANTS: readonly VariantId[] = ["one", "vertical", "fragments", "shells"];
const FIRST: Readonly<Record<PartId, string>> = { events: "5.2.0", seats: "3.4.1", checkout: "2.8.0", account: "1.9.3" };
const FIRST_APP = "4.12.0";
const SEAT_ROWS = ["A", "B", "C", "D", "E"];
const PER_ROW = 8;

export class MountError extends Error {}

export interface Build {
  readonly part: PartId;
  readonly version: string;
  readonly throws: boolean;
  readonly form: readonly string[];
}

export interface Bundle {
  readonly version: string;
  readonly modules: ReadonlyMap<PartId, Build>;
}

interface Entry {
  readonly version: string;
  readonly file: string;
}

export interface Route {
  readonly prefix: string;
  readonly parts: readonly PartId[];
}

export interface Screen {
  readonly title?: string;
  readonly when?: string;
  readonly seats?: readonly string[];
  readonly free?: number;
  readonly held?: readonly string[];
}

export class Shell {
  readonly loaded = new Map<PartId, Build>();
  readonly loading = new Set<PartId>();
  readonly mounted = new Set<PartId>();
  readonly failed = new Map<PartId, { readonly version: string; readonly why: string }>();
  readonly screens = new Map<PartId, Screen>();
  path = "";
  ready = false;

  constructor(readonly routes: readonly Route[]) {}

  get route(): Route | undefined {
    return this.ready ? route(this.routes, this.path) : undefined;
  }

  visit(path: string): void {
    this.loaded.clear();
    this.loading.clear();
    this.clear();
    this.path = path;
    this.ready = false;
  }

  clear(): void {
    this.mounted.clear();
    this.failed.clear();
    this.screens.clear();
  }
}

type Listener = (detail: string) => void;

export class Channel {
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

  count(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }

  clear(): void {
    this.listeners.clear();
  }
}

export interface Hold {
  readonly id: string;
  readonly seat: string;
}

export class TicketsApi {
  private readonly seats = new Map<string, "free" | "held" | "sold">();
  private readonly holds = new Map<string, string>();
  private nextHold = 1;

  constructor() {
    SEAT_ROWS.forEach((row, r) => {
      for (let n = 1; n <= PER_ROW; n++) this.seats.set(`${row}${n}`, (r * PER_ROW + n) % 3 === 0 ? "sold" : "free");
    });
  }

  event(): Screen {
    return { title: "Night Trains", when: "21 March" };
  }

  seatMap(): Screen {
    const seats = SEAT_ROWS.map((row) => Array.from({ length: PER_ROW }, (_, i) => (this.seats.get(`${row}${i + 1}`) ?? "free").charAt(0)).join(""));
    return { seats, free: [...this.seats.values()].filter((s) => s === "free").length, held: [...this.holds.values()] };
  }

  hold(): Hold | null {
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

const segments = (path: string): string[] => (path.split("?")[0] ?? "").split("/").filter(Boolean);

function matches(prefix: string, path: string): boolean {
  const p = segments(prefix);
  const s = segments(path);
  return p.length <= s.length && p.every((seg, i) => seg.startsWith(":") || seg === s[i]);
}

function route(routes: readonly Route[], path: string): Route | undefined {
  return routes.filter((r) => matches(r.prefix, path)).sort((a, b) => segments(b.prefix).length - segments(a.prefix).length)[0];
}

export function matchedLength(r: Route, path: string): number {
  return segments(path)
    .slice(0, segments(r.prefix).length)
    .reduce((sum, s) => sum + s.length + 1, 0);
}

export function bump(version: string): string {
  const [major = 0, minor = 0] = version.split(".").map(Number);
  return `${major}.${minor + 1}.0`;
}

export function fileName(part: PartId, version: string): string {
  let h = 2166136261;
  for (const c of `${part}@${version}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return `${part}.${h.toString(16).padStart(8, "0")}.js`;
}

export interface Job {
  readonly what: string;
  readonly version: string;
}

export class World {
  readonly files = new Map<string, Build>();
  readonly manifest = new Map<PartId, Entry>();
  readonly released = new Map<PartId, string[]>();
  readonly bundles: Bundle[] = [];
  readonly live: string[] = [];
  readonly fresh = new Set<string>();
  readonly thrown = new Set<string>();
  readonly shells: Readonly<Record<ShellId, Shell>>;
  readonly api = new TicketsApi();
  readonly channel = new Channel();
  readonly basket: string[] = [];
  appLoaded: string | null = null;
  job: Job | null = null;

  constructor(readonly variant: VariantId) {
    const modules = new Map<PartId, Build>();
    for (const part of PARTS) {
      const build: Build = { part, version: FIRST[part], throws: false, form: part === "checkout" ? ["Name", "Card"] : [] };
      this.store(build);
      this.manifest.set(part, { version: build.version, file: fileName(part, build.version) });
      this.released.set(part, [build.version]);
      modules.set(part, build);
    }
    this.bundles.push({ version: FIRST_APP, modules });
    this.live.push(FIRST_APP);
    this.shells = { shell: new Shell(variant === "fragments" ? CUSTOMER_PAGE : CUSTOMER), boxoffice: new Shell(BOX_OFFICE) };
  }

  store(build: Build): void {
    this.files.set(fileName(build.part, build.version), build);
  }

  current(part: PartId): string {
    return this.variant === "one" ? this.app().modules.get(part)!.version : this.manifest.get(part)!.version;
  }

  next(part: PartId, throws: boolean): Build {
    const old = this.variant === "one" ? this.app().modules.get(part)! : this.files.get(this.manifest.get(part)!.file)!;
    return { part, version: bump(old.version), throws, form: part === "checkout" ? [...old.form, "Voucher"] : old.form };
  }

  versions(part: PartId): string[] {
    return [...this.files.values()].filter((b) => b.part === part).map((b) => b.version);
  }

  app(): Bundle {
    const version = this.live[this.live.length - 1];
    return this.bundles.find((b) => b.version === version)!;
  }

  isFresh(part: PartId | "app", version: string): boolean {
    return this.fresh.has(`${part}@${version}`);
  }
}

export function start(build: Build): void {
  if (build.throws) throw new MountError(`${build.part} ${build.version}`);
}
