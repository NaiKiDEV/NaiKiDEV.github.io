import { compare, highest, maxSatisfying, parse, satisfies } from "./semver";

export type VariantId = "own" | "shared" | "singleton" | "importmap";
export type PartId = "shell" | "seats" | "checkout";
export type Remote = Exclude<PartId, "shell">;
export type Change = "none" | "seats19" | "shell19";

export const REMOTES: readonly Remote[] = ["seats", "checkout"];
export const PARTS: readonly PartId[] = ["shell", ...REMOTES];
export const NAMES: Readonly<Record<PartId, string>> = { shell: "Shell", seats: "Seats", checkout: "Checkout" };
export const BASE: Readonly<Record<PartId, string>> = { shell: "/shell/", seats: "/seats/", checkout: "/checkout/" };
export const CELL_KB = 3;
const SIZE_KB: Readonly<Record<string, number>> = { "18.2.0": 45, "18.3.1": 45, "19.1.0": 57 };

export function sizeOf(version: string): number {
  const size = SIZE_KB[version];
  if (size === undefined) throw new Error(`No size for react ${version}`);
  return size;
}

export interface Build {
  readonly version: string;
  readonly range: string;
  readonly strict: boolean;
}

export type Builds = Readonly<Record<PartId, Build>>;

function builds(v: VariantId, change: Change): Builds {
  return {
    shell: change === "shell19" ? { version: "19.1.0", range: "^19.1.0", strict: false } : { version: "18.3.1", range: "^18.3.1", strict: false },
    seats: change === "seats19" ? { version: "19.1.0", range: "^19.0.0", strict: false } : { version: "18.2.0", range: "^18.2.0", strict: false },
    checkout: { version: "18.3.1", range: "^18.3.0", strict: v === "singleton" },
  };
}

export class UnsatisfiedSingleton extends Error {}

interface Provided {
  readonly version: string;
  readonly from: PartId;
  loaded: boolean;
}

class ShareScope {
  private readonly versions = new Map<string, Provided>();

  register(version: string, from: PartId): void {
    parse(version);
    const current = this.versions.get(version);
    if (!current || (!current.loaded && from > current.from)) this.versions.set(version, { version, from, loaded: false });
  }

  all(): Provided[] {
    return [...this.versions.values()].sort((a, b) => compare(parse(a.version), parse(b.version)));
  }

  inRange(range: string): Provided {
    const version = maxSatisfying([...this.versions.keys()], range);
    if (!version) throw new Error(`No version of react in ${range}`);
    return this.versions.get(version)!;
  }

  singleton(): Provided {
    return this.all().find((p) => p.loaded) ?? this.versions.get(highest([...this.versions.keys()])!)!;
  }
}

interface ImportMap {
  readonly imports: Record<string, string>;
  readonly scopes: Record<string, Record<string, string>>;
}

const fileOf = (version: string): string => `/libs/react@${version}/index.js`;
export const versionOf = (url: string): string => /react@([^/]+)\//.exec(url)![1]!;

function writeMap(b: Builds): ImportMap {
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

export function resolve(map: ImportMap, specifier: string, referrer: string): string {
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

export interface Copy {
  readonly version: string;
  loading: boolean;
  loaded: boolean;
  readonly users: PartId[];
}

export interface Result {
  readonly version: string;
  readonly from: PartId | "map";
  readonly fits: boolean;
  readonly failed: boolean;
}

export class World {
  readonly builds: Builds;
  readonly scope = new ShareScope();
  readonly copies: Readonly<Record<PartId, Copy>>;
  readonly picks = new Map<PartId, Result>();
  readonly results = new Map<PartId, Result>();
  readonly fallbacks = new Set<PartId>();
  readonly map: ImportMap;
  readonly files = new Map<string, Copy>();
  readonly mounted = new Set<PartId>();
  readonly changed: PartId | null;
  ready = false;

  constructor(
    readonly variant: VariantId,
    change: Change = "none",
  ) {
    this.builds = builds(variant, change);
    this.changed = change === "none" ? null : change === "seats19" ? "seats" : "shell";
    const copy = (version: string): Copy => ({ version, loading: false, loaded: false, users: [] });
    this.copies = { shell: copy(this.builds.shell.version), seats: copy(this.builds.seats.version), checkout: copy(this.builds.checkout.version) };
    this.map = writeMap(this.builds);
    for (const url of [this.map.imports.react!, ...Object.values(this.map.scopes).map((s) => s.react!)]) this.files.set(url, copy(versionOf(url)));
  }

  downloaded(): Copy[] {
    const all = this.variant === "importmap" ? [...this.files.values()] : PARTS.map((p) => this.copies[p]);
    return all.filter((c) => c.loaded);
  }
}
