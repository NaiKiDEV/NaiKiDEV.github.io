import { BOX_OFFICE, TIERS, type Mode, type Tier, type TokenSet, type TokenType, type TokenValue } from "./tokens.ts";

export type Overrides = Readonly<Record<string, TokenValue>>;

export interface ResolveOptions {
  readonly mode?: Mode;
  readonly overrides?: Overrides;
}

export interface ResolvedToken {
  readonly path: string;
  readonly tier: Tier;
  readonly type: TokenType;
  readonly value: string;
  readonly chain: readonly string[];
}

export type Resolved = ReadonlyMap<string, ResolvedToken>;

const ALIAS = /^\{([^{}]+)\}$/;

export function aliasOf(raw: string): string | null {
  return ALIAS.exec(raw.trim())?.[1] ?? null;
}

function pick(value: TokenValue, mode: Mode): string {
  return typeof value === "string" ? value : value[mode];
}

export function resolve(set: TokenSet = BOX_OFFICE, options: ResolveOptions = {}): Resolved {
  const mode = options.mode ?? "light";
  const overrides = options.overrides ?? {};
  const defs = new Map<string, { tier: Tier; type: TokenType; raw: string }>();
  for (const tier of TIERS) {
    for (const [path, def] of Object.entries(set[tier])) {
      if (defs.has(path)) throw new Error(`Token ${path} is defined twice`);
      const value = overrides[path] ?? def.value;
      defs.set(path, { tier, type: def.type, raw: pick(value, mode) });
    }
  }
  for (const path of Object.keys(overrides)) if (!defs.has(path)) throw new Error(`Override for unknown token ${path}`);

  const out = new Map<string, ResolvedToken>();
  const visit = (path: string, seen: readonly string[]): ResolvedToken => {
    const done = out.get(path);
    if (done) return done;
    const def = defs.get(path);
    if (!def) throw new Error(`Unknown token ${path}${seen.length ? ` (from ${seen[seen.length - 1]})` : ""}`);
    if (seen.includes(path)) throw new Error(`Alias cycle: ${[...seen, path].join(" to ")}`);
    const target = aliasOf(def.raw);
    const token: ResolvedToken = target
      ? (() => {
          const next = visit(target, [...seen, path]);
          return { path, tier: def.tier, type: def.type, value: next.value, chain: [path, ...next.chain] };
        })()
      : { path, tier: def.tier, type: def.type, value: def.raw, chain: [path] };
    out.set(path, token);
    return token;
  };
  for (const path of defs.keys()) visit(path, []);
  return out;
}

export function varName(path: string): string {
  return `--ds-${path.replaceAll(".", "-")}`;
}

export function cssName(path: string): string {
  return `--${path.replaceAll(".", "-")}`;
}

export function cssVars(resolved: Resolved): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const token of resolved.values()) vars[varName(token.path)] = token.value;
  return vars;
}

export function styleText(resolved: Resolved): string {
  return Object.entries(cssVars(resolved))
    .map(([name, value]) => `${name}:${value}`)
    .join(";");
}

export function applyTokens(el: HTMLElement, resolved: Resolved): void {
  for (const [name, value] of Object.entries(cssVars(resolved))) el.style.setProperty(name, value);
}

export function changed(before: Resolved, after: Resolved, paths: Iterable<string> = after.keys()): string[] {
  const out: string[] = [];
  for (const path of paths) {
    const a = before.get(path);
    const b = after.get(path);
    if (a?.value !== b?.value || a?.chain.join() !== b?.chain.join()) out.push(path);
  }
  return out;
}

export function tierOf(chain: readonly string[], resolved: Resolved, tier: Tier): string | null {
  return chain.find((path) => resolved.get(path)?.tier === tier) ?? null;
}
