export interface Version {
  major: number;
  minor: number;
  patch: number;
}

type Op = "<" | "<=" | ">" | ">=" | "=";

interface Comparator {
  op: Op;
  at: Version;
}

interface Partial {
  major: number | null;
  minor: number | null;
  patch: number | null;
}

export function parse(text: string): Version {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(text.trim());
  if (!m) throw new Error(`Not a version: ${text}`);
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

export function compare(a: Version, b: Version): number {
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch;
}

const v = (major: number, minor: number, patch: number): Version => ({ major, minor, patch });

function partial(text: string): Partial {
  const parts = text.trim().replace(/^v/, "").split(".");
  if (parts.length > 3) throw new Error(`Not a version: ${text}`);
  const num = (s: string | undefined): number | null => {
    if (s === undefined || s === "" || s === "x" || s === "X" || s === "*") return null;
    if (!/^\d+$/.test(s)) throw new Error(`Not a version: ${text}`);
    return Number(s);
  };
  const major = num(parts[0]);
  const minor = major === null ? null : num(parts[1]);
  const patch = minor === null ? null : num(parts[2]);
  return { major, minor, patch };
}

const floor = (p: Partial): Version => v(p.major ?? 0, p.minor ?? 0, p.patch ?? 0);

function above(p: Partial): Version | null {
  if (p.major === null) return null;
  if (p.minor === null) return v(p.major + 1, 0, 0);
  if (p.patch === null) return v(p.major, p.minor + 1, 0);
  return null;
}

function caret(p: Partial): Comparator[] {
  const lo = floor(p);
  if (p.major === null) return [{ op: ">=", at: v(0, 0, 0) }];
  if (p.major > 0 || p.minor === null) return [{ op: ">=", at: lo }, { op: "<", at: v(p.major + 1, 0, 0) }];
  if (p.minor > 0 || p.patch === null) return [{ op: ">=", at: lo }, { op: "<", at: v(0, p.minor + 1, 0) }];
  return [{ op: ">=", at: lo }, { op: "<", at: v(0, 0, p.patch + 1) }];
}

function tilde(p: Partial): Comparator[] {
  if (p.major === null) return [{ op: ">=", at: v(0, 0, 0) }];
  if (p.minor === null) return [{ op: ">=", at: floor(p) }, { op: "<", at: v(p.major + 1, 0, 0) }];
  return [{ op: ">=", at: floor(p) }, { op: "<", at: v(p.major, p.minor + 1, 0) }];
}

function xrange(p: Partial): Comparator[] {
  if (p.major === null) return [{ op: ">=", at: v(0, 0, 0) }];
  const hi = above(p);
  if (!hi) return [{ op: "=", at: floor(p) }];
  return [{ op: ">=", at: floor(p) }, { op: "<", at: hi }];
}

function withOp(op: Op, p: Partial): Comparator[] {
  const hi = above(p);
  if (op === "=") return xrange(p);
  if (p.major === null) return op === "<" || op === ">" ? [{ op: "<", at: v(0, 0, 0) }] : [{ op: ">=", at: v(0, 0, 0) }];
  if (op === ">" && hi) return [{ op: ">=", at: hi }];
  if (op === "<=" && hi) return [{ op: "<", at: hi }];
  return [{ op, at: floor(p) }];
}

function comparators(alternative: string): Comparator[] {
  const text = alternative.trim();
  const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(text);
  if (hyphen) {
    const lo = partial(hyphen[1]!);
    const hi = partial(hyphen[2]!);
    const top = above(hi);
    return [{ op: ">=", at: floor(lo) }, top ? { op: "<", at: top } : { op: "<=", at: floor(hi) }];
  }
  const tokens = text.replace(/(<=|>=|<|>|=|\^|~)\s+/g, "$1").split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [{ op: ">=", at: v(0, 0, 0) }];
  return tokens.flatMap((token) => {
    const m = /^(<=|>=|<|>|=|\^|~)?(.*)$/.exec(token)!;
    const sign = m[1];
    const p = partial(m[2]!);
    if (sign === "^") return caret(p);
    if (sign === "~") return tilde(p);
    if (sign) return withOp(sign as Op, p);
    return xrange(p);
  });
}

function test(c: Comparator, version: Version): boolean {
  const d = compare(version, c.at);
  switch (c.op) {
    case "<":
      return d < 0;
    case "<=":
      return d <= 0;
    case ">":
      return d > 0;
    case ">=":
      return d >= 0;
    case "=":
      return d === 0;
  }
}

export function satisfies(version: string, range: string): boolean {
  const at = parse(version);
  return range.split("||").some((alt) => comparators(alt).every((c) => test(c, at)));
}

export function maxSatisfying(versions: readonly string[], range: string): string | null {
  let best: string | null = null;
  for (const candidate of versions) {
    if (!satisfies(candidate, range)) continue;
    if (best === null || compare(parse(candidate), parse(best)) > 0) best = candidate;
  }
  return best;
}

export function highest(versions: readonly string[]): string | null {
  return versions.reduce<string | null>((best, c) => (best === null || compare(parse(c), parse(best)) > 0 ? c : best), null);
}

export function bounds(range: string): { from: string; below: string } {
  const found = comparators(range);
  const text = (at: Version): string => `${at.major}.${at.minor}.${at.patch}`;
  const lower = found.find((c) => c.op === ">=");
  const upper = found.find((c) => c.op === "<");
  if (!lower || !upper) throw new Error(`Not a bounded range: ${range}`);
  return { from: text(lower.at), below: text(upper.at) };
}
