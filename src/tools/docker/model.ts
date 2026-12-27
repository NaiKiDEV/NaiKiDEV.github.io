import { sha256 } from "./sha256.ts";

export interface ContextFile {
  path: string;
  size: number;
}

export interface World {
  files: readonly ContextFile[];
  versions: Readonly<Record<string, number>>;
  registry: Readonly<Record<string, number>>;
  texts: Readonly<Record<string, string>>;
}

export type OpKind = "from" | "run" | "copy" | "link" | "workdir";

export interface CacheEntry {
  key: string;
  parent: string;
  kind: OpKind;
  def: string;
  inputs: Readonly<Record<string, string>>;
  at: number;
  slot: string;
  bytes: number;
}

export interface Cache {
  entries: ReadonlyMap<string, CacheEntry>;
  mounts: ReadonlySet<string>;
  builds: number;
}

export type StepState = "cached" | "run" | "shared" | "config" | "stage" | "skip" | "error" | "blocked";

export interface Step {
  stage: number;
  line: number;
  endLine: number;
  keyword: string;
  text: string;
  state: StepState;
  reason: string;
  seconds: number;
  start: number;
  slot: string;
  key: string;
  parent: number;
  same: number;
  waits: readonly number[];
  takes: readonly number[];
  bytes: number;
  files: readonly string[];
  mounts: readonly string[];
  image: string;
}

export interface StagePlan {
  index: number;
  name: string;
  line: number;
  needed: boolean;
  deps: readonly number[];
  state: "run" | "cached" | "skip" | "error";
  finish: number;
  base: number;
  tip: number;
  bytes: number;
}

export interface Plan {
  stages: readonly StagePlan[];
  steps: readonly Step[];
  target: number;
  error: string;
  run: number;
  cached: number;
  work: number;
  wall: number;
  contextBytes: number;
  ignored: ReadonlySet<string>;
  image: string;
  layers: number;
  bytes: number;
  base: string;
  bases: readonly string[];
  entries: readonly CacheEntry[];
  mounts: readonly string[];
  finalKeys: readonly string[];
}

export interface Instruction {
  line: number;
  endLine: number;
  keyword: string;
  args: string;
  flags: readonly { name: string; value: string }[];
  raw: string;
}

const KNOWN = new Set([
  "FROM", "RUN", "COPY", "ADD", "WORKDIR", "ENV", "ARG", "USER", "SHELL", "LABEL", "EXPOSE", "CMD", "ENTRYPOINT",
  "HEALTHCHECK", "STOPSIGNAL", "VOLUME", "ONBUILD", "MAINTAINER",
]);

const IMAGE_MB: readonly [RegExp, number][] = [
  [/alpine/, 50],
  [/slim/, 75],
  [/distroless/, 45],
  [/^(docker\.io\/library\/)?node(:|$)/, 390],
  [/dotnet\/sdk/, 300],
  [/dotnet\/(aspnet|runtime)/, 90],
  [/^golang/, 290],
  [/^python/, 370],
  [/^(ubuntu|debian)/, 30],
];

interface RunCost {
  readonly re: RegExp;
  readonly download: number;
  readonly work: number;
  readonly packages: number;
  readonly archives: number;
  readonly output: number;
}

const MB = 1_000_000;

const RUN_COST: readonly RunCost[] = [
  { re: /\bnpm (ci|install)\b.*--omit=dev|--production\b/, download: 16, work: 5, packages: 18 * MB, archives: 12 * MB, output: 0 },
  { re: /\b(npm (ci|install)|pnpm install|yarn( install)?$|yarn install|bun install)\b/, download: 28, work: 9, packages: 62 * MB, archives: 40 * MB, output: 0 },
  { re: /\b(npm (run )?test|vitest|jest|dotnet test|go test|pytest)\b/, download: 0, work: 18, packages: 0, archives: 0, output: 0 },
  { re: /\b(npm run build|tsc|vite build|next build)\b/, download: 0, work: 14, packages: 0, archives: 0, output: 24_000 },
  { re: /\bapk add\b/, download: 3, work: 1, packages: 8 * MB, archives: 2 * MB, output: 0 },
  { re: /\bapt-get (update|install)\b|\bapt (update|install)\b/, download: 16, work: 6, packages: 45 * MB, archives: 20 * MB, output: 0 },
  { re: /\bpip install\b|\buv sync\b/, download: 20, work: 6, packages: 55 * MB, archives: 45 * MB, output: 0 },
  { re: /\bgo mod download\b/, download: 14, work: 2, packages: 0, archives: 70 * MB, output: 0 },
  { re: /\bgo build\b/, download: 0, work: 26, packages: 0, archives: 0, output: 12 * MB },
  { re: /\bdotnet restore\b/, download: 22, work: 4, packages: 1 * MB, archives: 80 * MB, output: 0 },
  { re: /\bdotnet (publish|build)\b/, download: 0, work: 30, packages: 0, archives: 0, output: 20 * MB },
  { re: /\bcargo build\b/, download: 30, work: 60, packages: 0, archives: 40 * MB, output: 90 * MB },
  { re: /\b(mvn|gradle)\b/, download: 40, work: 30, packages: 0, archives: 90 * MB, output: 30 * MB },
];

const OTHER_RUN: RunCost = { re: /^/, download: 0, work: 1.5, packages: 0, archives: 0, output: 100_000 };
const FROM_IMAGE = 2 * MB;

function short(hex: string): string {
  return hex.slice(0, 12);
}

function hash(...parts: unknown[]): string {
  return sha256(JSON.stringify(parts));
}

export function digestOf(ref: string, generation: number): string {
  return `sha256:${sha256(`${imageName(ref)}#${generation}`)}`;
}

export function imageName(ref: string): string {
  const at = ref.indexOf("@");
  const bare = at >= 0 ? ref.slice(0, at) : ref;
  const lastSlash = bare.lastIndexOf("/");
  const colon = bare.lastIndexOf(":");
  return colon > lastSlash ? bare : `${bare}:latest`;
}

export function fileDigest(world: World, path: string): string {
  const text = world.texts[path];
  if (text !== undefined) return sha256(`text:${text}`);
  return sha256(`${path}@${world.versions[path] ?? 0}`);
}

function cleanPath(p: string): string {
  const parts: string[] = [];
  for (const seg of p.trim().replace(/\\/g, "/").split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") parts.pop();
    else parts.push(seg);
  }
  return parts.join("/");
}

function globToRegex(pattern: string, deep: boolean): RegExp {
  let out = "";
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i] ?? "";
    if (deep && c === "*" && pattern[i + 1] === "*") {
      if (pattern[i + 2] === "/") {
        out += "(?:.*/)?";
        i += 2;
      } else {
        out += ".*";
        i += 1;
      }
    } else if (c === "*") out += "[^/]*";
    else if (c === "?") out += "[^/]";
    else if (c === "[") {
      const end = pattern.indexOf("]", i + 1);
      if (end < 0) out += "\\[";
      else {
        const body = pattern.slice(i + 1, end).replace(/^\^/, "!");
        out += `[${body.startsWith("!") ? "^" + body.slice(1) : body}]`;
        i = end;
      }
    } else if (c === "\\" && i + 1 < pattern.length) {
      out += (pattern[i + 1] ?? "").replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
      i += 1;
    } else out += c.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  }
  return new RegExp(`^${out}$`);
}

interface IgnoreRule {
  re: RegExp;
  exclude: boolean;
}

export function ignoreRules(text: string): IgnoreRule[] {
  const rules: IgnoreRule[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    if (rawLine.startsWith("#")) continue;
    let line = rawLine.trim();
    if (!line) continue;
    let exclude = true;
    if (line.startsWith("!")) {
      exclude = false;
      line = line.slice(1).trim();
    }
    const pattern = cleanPath(line);
    if (!pattern) continue;
    rules.push({ re: globToRegex(pattern, true), exclude });
  }
  return rules;
}

function prefixes(path: string): string[] {
  const parts = path.split("/");
  return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
}

export function isIgnored(rules: readonly IgnoreRule[], path: string): boolean {
  let ignored = false;
  const candidates = prefixes(path);
  for (const rule of rules) {
    if (candidates.some((p) => rule.re.test(p))) ignored = rule.exclude;
  }
  return ignored;
}

export function parseDockerfile(text: string): Instruction[] {
  const lines = text.split(/\r?\n/);
  const out: Instruction[] = [];
  let i = 0;
  while (i < lines.length) {
    const first = lines[i] ?? "";
    const trimmed = first.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      i++;
      continue;
    }
    const start = i;
    let joined = "";
    let line = first;
    for (;;) {
      const body = line.trimEnd();
      if (body.endsWith("\\")) {
        joined += body.slice(0, -1) + " ";
        i++;
        while (i < lines.length && /^\s*#/.test(lines[i] ?? "")) i++;
        if (i >= lines.length) break;
        line = lines[i] ?? "";
      } else {
        joined += body;
        break;
      }
    }
    const end = i;
    i++;
    const m = /^\s*(\S+)\s*([\s\S]*)$/.exec(joined);
    if (!m) continue;
    const keyword = (m[1] ?? "").toUpperCase();
    let rest = (m[2] ?? "").trim();
    const flags: { name: string; value: string }[] = [];
    if (keyword !== "CMD" && keyword !== "ENTRYPOINT" && keyword !== "ENV" && keyword !== "LABEL") {
      for (;;) {
        const f = /^--([a-zA-Z-]+)(?:=(\S*))?\s*/.exec(rest);
        if (!f) break;
        flags.push({ name: (f[1] ?? "").toLowerCase(), value: f[2] ?? "true" });
        rest = rest.slice(f[0].length);
      }
    }
    out.push({ line: start + 1, endLine: end + 1, keyword, args: rest.trim(), flags, raw: joined.replace(/\s+/g, " ").trim() });
  }
  return out;
}

function expand(text: string, vars: ReadonlyMap<string, string>): string {
  return text.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::([-+])([^}]*))?\}|\$([A-Za-z_][A-Za-z0-9_]*)/g, (_, a: string, op: string, word: string, b: string) => {
    const name = a ?? b;
    const value = vars.get(name);
    if (op === "-") return value ? value : word;
    if (op === "+") return value ? word : "";
    return value ?? "";
  });
}

function splitWords(text: string): string[] {
  const out: string[] = [];
  const re = /"((?:[^"\\]|\\.)*)"|'([^']*)'|(\S+)/g;
  for (const m of text.matchAll(re)) out.push(m[1] ?? m[2] ?? m[3] ?? "");
  return out;
}

function parsePairs(args: string, legacy: boolean): [string, string][] {
  if (legacy && !args.includes("=")) {
    const m = /^(\S+)\s+([\s\S]*)$/.exec(args);
    return m ? [[m[1] ?? "", (m[2] ?? "").trim()]] : [];
  }
  const out: [string, string][] = [];
  const re = /([A-Za-z_][A-Za-z0-9_.-]*)(?:=("(?:[^"\\]|\\.)*"|'[^']*'|\S*))?/g;
  for (const m of args.matchAll(re)) {
    let value = m[2];
    if (value === undefined) {
      out.push([m[1] ?? "", "\u0000"]);
      continue;
    }
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    out.push([m[1] ?? "", value]);
  }
  return out;
}

function copyArgs(args: string): { srcs: string[]; dest: string } {
  const trimmed = args.trim();
  let words: string[];
  if (trimmed.startsWith("[")) {
    try {
      words = (JSON.parse(trimmed) as unknown[]).map(String);
    } catch {
      words = splitWords(trimmed);
    }
  } else words = splitWords(trimmed);
  const dest = words.pop() ?? "";
  return { srcs: words, dest };
}

interface Mount {
  type: string;
  target: string;
  id: string;
  from: string;
  source: string;
  raw: string;
}

function parseMount(value: string): Mount {
  const fields: Record<string, string> = {};
  for (const part of value.split(",")) {
    const [k, ...v] = part.split("=");
    if (k) fields[k.trim().toLowerCase()] = v.join("=") || "true";
  }
  const type = fields.type ?? "bind";
  const target = fields.target ?? fields.dst ?? fields.destination ?? "";
  return { type, target, id: fields.id ?? target, from: fields.from ?? "", source: fields.source ?? fields.src ?? "", raw: value };
}

function imageMb(ref: string): number {
  for (const [re, mb] of IMAGE_MB) if (re.test(ref)) return mb;
  return 60;
}

function costOf(cmd: string): RunCost {
  return RUN_COST.find((c) => c.re.test(cmd)) ?? OTHER_RUN;
}

function runCost(cmd: string, warmMount: boolean): number {
  const { download, work } = costOf(cmd);
  return work + (warmMount ? download * 0.1 : download);
}

export function mountBytes(cmd: string): number {
  return costOf(cmd).archives;
}

function matchSources(src: string, files: readonly string[]): string[] | null {
  const clean = cleanPath(src);
  if (!clean) return [...files];
  const wild = /[*?[]/.test(clean);
  const re = globToRegex(clean, false);
  const hits = files.filter((f) => prefixes(f).some((p) => re.test(p)));
  if (hits.length === 0 && !wild) return null;
  return hits;
}

interface StageDef {
  index: number;
  name: string;
  from: Instruction;
  body: Instruction[];
}

interface Supply {
  readonly bytes: number;
  readonly step: number;
}

interface Made {
  packages: Supply;
  output: Supply;
  copied: Supply;
}

const NOTHING: Supply = { bytes: 0, step: -1 };

function takeFrom(made: Made, workdir: string, srcs: readonly string[]): Supply[] {
  const out = new Set<Supply>();
  for (const src of srcs) {
    const path = cleanPath(src);
    if (/(^|\/)(node_modules|site-packages|vendor|\.?venv)(\/|$)/.test(path)) out.add(made.packages);
    else if (!path || path === cleanPath(workdir)) [made.packages, made.output, made.copied].forEach((x) => out.add(x));
    else out.add([made.output, made.copied, made.packages].find((x) => x.bytes > 0) ?? NOTHING);
  }
  return [...out].filter((x) => x.step >= 0);
}

interface State {
  key: string;
  env: Map<string, string>;
  args: Map<string, string>;
  user: string;
  workdir: string;
  shell: string;
  config: Record<string, string>;
  baseRef: string;
  failed: boolean;
  layers: number;
  ran: boolean;
  tip: number;
  bytes: number;
  made: Made;
}

export interface PlanOptions {
  target?: string;
}

function rel(changed: string[], word: string): string {
  if (changed.length === 0) return "";
  const head = changed.slice(0, 1).join(", ");
  return changed.length > 1 ? `${word}: ${head} +${changed.length - 1}` : `${word}: ${head}`;
}

function diffInputs(prev: Readonly<Record<string, string>>, next: Readonly<Record<string, string>>, prefix: string): { changed: string[]; added: string[]; removed: string[] } {
  const changed: string[] = [];
  const added: string[] = [];
  const removed: string[] = [];
  for (const [k, v] of Object.entries(next)) {
    if (!k.startsWith(prefix)) continue;
    const name = k.slice(prefix.length);
    if (!(k in prev)) added.push(name);
    else if (prev[k] !== v) changed.push(name);
  }
  for (const k of Object.keys(prev)) if (k.startsWith(prefix) && !(k in next)) removed.push(k.slice(prefix.length));
  return { changed, added, removed };
}

const blank = { reason: "", seconds: 0, start: 0, slot: "", key: "", parent: -1, same: -1, waits: [], takes: [], bytes: 0, files: [], mounts: [], image: "" } as const;

export function plan(dockerfile: string, ignoreText: string, world: World, cache: Cache, options: PlanOptions = {}): Plan {
  const instructions = parseDockerfile(dockerfile);
  const rules = ignoreRules(ignoreText);
  const allPaths = world.files.map((f) => f.path);
  const ignored = new Set(allPaths.filter((p) => isIgnored(rules, p)));
  const contextPaths = allPaths.filter((p) => !ignored.has(p));
  const sizes = new Map(world.files.map((f) => [f.path, f.size]));
  const contextBytes = contextPaths.reduce((sum, p) => sum + (sizes.get(p) ?? 0), 0);

  const globalArgs = new Map<string, string>();
  const stages: StageDef[] = [];
  const steps: Step[] = [];
  let error = "";
  for (const ins of instructions) {
    if (ins.keyword === "FROM") {
      const words = splitWords(ins.args);
      const as = words.findIndex((w) => w.toLowerCase() === "as");
      const name = as >= 0 ? (words[as + 1] ?? "").toLowerCase() : "";
      stages.push({ index: stages.length, name, from: ins, body: [] });
    } else if (stages.length === 0) {
      if (ins.keyword === "ARG") {
        for (const [k, v] of parsePairs(ins.args, false)) globalArgs.set(k, v === "\u0000" ? "" : v);
      } else if (!error) error = `line ${ins.line}: ${ins.keyword} before the first FROM`;
    } else stages[stages.length - 1]?.body.push(ins);
  }
  if (stages.length === 0 && !error) error = "no FROM line";

  const stageIndex = (ref: string): number => {
    const lower = ref.toLowerCase();
    const named = stages.findIndex((s) => s.name && s.name === lower);
    if (named >= 0) return named;
    if (/^\d+$/.test(ref)) return Number(ref);
    return -1;
  };

  const fromRef = (s: StageDef): string => expand(splitWords(s.from.args)[0] ?? "", globalArgs);

  const depsOf = (s: StageDef): number[] => {
    const deps = new Set<number>();
    const base = stageIndex(fromRef(s));
    if (base >= 0 && base < s.index) deps.add(base);
    for (const ins of s.body) {
      for (const f of ins.flags) {
        if (f.name === "from") {
          const d = stageIndex(f.value);
          if (d >= 0 && d < s.index) deps.add(d);
        }
        if (f.name === "mount") {
          const m = parseMount(f.value);
          const d = m.from ? stageIndex(m.from) : -1;
          if (d >= 0 && d < s.index) deps.add(d);
        }
      }
    }
    return [...deps];
  };

  const targetName = (options.target ?? "").toLowerCase();
  let target = stages.length - 1;
  if (targetName) {
    const t = stages.findIndex((s) => (s.name || String(s.index)) === targetName);
    if (t >= 0) target = t;
  }

  const needed = new Set<number>();
  const visit = (i: number): void => {
    if (needed.has(i)) return;
    needed.add(i);
    const s = stages[i];
    if (s) for (const d of depsOf(s)) visit(d);
  };
  if (target >= 0) visit(target);

  const entries: CacheEntry[] = [];
  const stageKeys: [number, string][] = [];
  const mountsUsed: string[] = [];
  const finals = new Map<number, State>();
  const at = cache.builds + 1;
  const stagePlans: StagePlan[] = [];
  const bases = new Set<string>();
  const planned = new Map<string, { stage: string; step: number; ran: boolean }>();
  const pulls: number[] = [];
  const links = new Set<number>();

  const siblingsOf = (kind: OpKind, parent: string | null): CacheEntry[] => {
    const out: CacheEntry[] = [];
    for (const e of cache.entries.values()) if (e.kind === kind && (parent === null || e.parent === parent)) out.push(e);
    return out;
  };

  const explain = (siblings: readonly CacheEntry[], slot: string, def: string, inputs: Readonly<Record<string, string>>, argNames: ReadonlySet<string>): string => {
    const same = siblings.filter((e) => e.def === def).sort((a, b) => b.at - a.at)[0];
    if (!same) return siblings.some((e) => e.slot === slot) ? "instruction changed" : "not in cache";
    const files = diffInputs(same.inputs, inputs, "file:");
    const fileReason = rel(files.changed, "changed") || rel(files.added, "added") || rel(files.removed, "removed");
    if (fileReason) return fileReason;
    const stage = diffInputs(same.inputs, inputs, "stage:");
    if (stage.changed.length || stage.added.length) return `files from ${[...stage.changed, ...stage.added][0]} changed`;
    const env = diffInputs(same.inputs, inputs, "env:");
    const names = [...env.changed, ...env.added, ...env.removed];
    if (names.length) {
      const name = names[0] ?? "";
      return argNames.has(name) ? `build arg changed: ${name}` : `environment changed: ${name}`;
    }
    const others = diffInputs(same.inputs, inputs, "");
    const other = [...others.changed, ...others.added, ...others.removed][0];
    if (other === "user") return "user changed";
    if (other === "shell") return "shell changed";
    if (other === "workdir") return "working directory changed";
    return "not in cache";
  };

  for (const s of stages) {
    const isNeeded = needed.has(s.index);
    const deps = depsOf(s);
    const sp: StagePlan = { index: s.index, name: s.name || `stage ${s.index}`, line: s.from.line, needed: isNeeded, deps, state: "cached", finish: 0, base: -1, tip: -1, bytes: 0 };
    stagePlans.push(sp);
    const all = [s.from, ...s.body];
    if (!isNeeded) {
      sp.state = "skip";
      const base = stageIndex(fromRef(s));
      if (base >= 0 && base < s.index) sp.base = base;
      for (const ins of all) steps.push({ ...blank, stage: s.index, line: ins.line, endLine: ins.endLine, keyword: ins.keyword, text: ins.raw, state: "skip" });
      continue;
    }

    const st: State = {
      key: "",
      env: new Map(),
      args: new Map(),
      user: "",
      workdir: "/",
      shell: '["/bin/sh","-c"]',
      config: {},
      baseRef: "",
      failed: false,
      layers: 0,
      ran: false,
      tip: -1,
      bytes: 0,
      made: { packages: NOTHING, output: NOTHING, copied: NOTHING },
    };
    let ordinal = 0;

    const push = (ins: Instruction, state: StepState, reason: string, seconds: number, more: Partial<Step> = {}): number =>
      steps.push({ ...blank, ...more, stage: s.index, line: ins.line, endLine: ins.endLine, keyword: ins.keyword, text: ins.raw, state, reason, seconds }) - 1;

    const fail = (ins: Instruction, reason: string): void => {
      push(ins, "error", reason, 0);
      st.failed = true;
      if (!error) error = `line ${ins.line}: ${reason}`;
    };

    interface Op {
      kind: OpKind;
      key: string;
      parent: string;
      def: string;
      inputs: Record<string, string>;
      cost: number;
      reason: () => string;
      hitReason?: string;
      pull?: number;
      more?: Partial<Step>;
    }

    const settle = (ins: Instruction, op: Op): number => {
      ordinal += 1;
      const slot = `${sp.name}#${ordinal}`;
      const seen = planned.get(op.key);
      stageKeys.push([s.index, op.key]);
      const more = { ...op.more, slot, key: op.key, parent: st.tip };
      st.bytes += more.bytes ?? 0;
      if (seen) {
        st.tip = push(ins, "shared", `same step as ${seen.stage}`, 0, { ...more, same: seen.step });
        st.ran = seen.ran;
        return st.tip;
      }
      const hit = cache.entries.has(op.key);
      const reason = hit ? (op.hitReason ?? "") : op.reason();
      const step = push(ins, hit ? "cached" : "run", reason, hit ? 0 : op.cost, more);
      pulls[step] = op.pull ?? 0;
      if (op.kind === "link") links.add(step);
      st.tip = step;
      entries.push({ key: op.key, parent: op.parent, kind: op.kind, def: op.def, inputs: op.inputs, at, slot, bytes: more.bytes ?? 0 });
      st.ran = st.ran || !hit;
      planned.set(op.key, { stage: sp.name, step, ran: st.ran });
      return step;
    };

    const fromWords = splitWords(s.from.args);
    const ref = expand(fromWords[0] ?? "", globalArgs);
    const platform = s.from.flags.find((f) => f.name === "platform")?.value ?? "";
    const baseStage = stageIndex(ref);
    if (!ref) fail(s.from, "FROM needs an image");
    else if (baseStage >= 0) {
      const prev = finals.get(baseStage);
      if (baseStage >= s.index || !prev) fail(s.from, `stage ${ref} is not defined before this one`);
      else if (prev.failed) {
        push(s.from, "blocked", "", 0);
        st.failed = true;
      } else {
        st.key = prev.key;
        st.env = new Map(prev.env);
        st.user = prev.user;
        st.workdir = prev.workdir;
        st.shell = prev.shell;
        st.config = { ...prev.config };
        st.baseRef = prev.baseRef;
        st.layers = prev.layers;
        st.ran = prev.ran;
        st.tip = prev.tip;
        st.bytes = prev.bytes;
        st.made = { ...prev.made };
        sp.base = baseStage;
        push(s.from, "stage", `continues ${stagePlans[baseStage]?.name ?? ref}`, 0);
      }
    } else {
      const at = ref.indexOf("@");
      const name = imageName(ref);
      let digest = digestOf(name, world.registry[name] ?? 0);
      if (at >= 0) {
        digest = ref.slice(at + 1);
        const gen = world.registry[name] ?? 0;
        let found = false;
        for (let g = 0; g <= gen; g++) if (digestOf(name, g) === digest) found = true;
        if (!found) fail(s.from, "digest not found in the registry");
      }
      bases.add(name);
      if (!st.failed) {
        const def = JSON.stringify({ image: name, platform });
        const key = hash("from", def, digest);
        settle(s.from, {
          kind: "from",
          key,
          parent: "",
          def,
          inputs: { image: digest },
          cost: Math.round((imageMb(name) / 40 + 0.5) * 10) / 10,
          more: { bytes: imageMb(name) * MB, image: name },
          reason: () => (siblingsOf("from", null).some((e) => e.def === def) ? "base image changed" : "not pulled yet"),
        });
        st.key = key;
        st.baseRef = name;
        st.layers = 0;
      }
    }

    for (const ins of s.body) {
      if (st.failed) {
        push(ins, "blocked", "", 0);
        continue;
      }
      if (!KNOWN.has(ins.keyword)) {
        fail(ins, `unknown instruction ${ins.keyword}`);
        continue;
      }
      const vars = new Map([...st.args, ...st.env]);
      const argNames = new Set(st.args.keys());
      const parentRan = st.ran;
      switch (ins.keyword) {
        case "ARG": {
          for (const [k, v] of parsePairs(ins.args, false)) {
            const value = v === "\u0000" ? (globalArgs.get(k) ?? "") : expand(v, vars);
            st.args.set(k, value);
          }
          push(ins, "config", "", 0);
          break;
        }
        case "ENV": {
          for (const [k, v] of parsePairs(ins.args, true)) st.env.set(k, v === "\u0000" ? "" : expand(v, vars));
          push(ins, "config", "", 0);
          break;
        }
        case "USER":
          st.user = expand(ins.args, vars);
          push(ins, "config", "", 0);
          break;
        case "SHELL":
          st.shell = ins.args;
          push(ins, "config", "", 0);
          break;
        case "WORKDIR": {
          const dir = expand(ins.args, vars);
          const next = dir.startsWith("/") ? "/" + cleanPath(dir) : "/" + cleanPath(`${st.workdir}/${dir}`);
          const def = JSON.stringify({ mkdir: next });
          const parent = st.key;
          const key = hash("workdir", parent, def);
          const slot = `${sp.name}#${ordinal + 1}`;
          settle(ins, {
            kind: "workdir",
            key,
            parent,
            def,
            inputs: {},
            cost: 0.1,
            reason: () => (parentRan ? "previous step rebuilt" : explain(siblingsOf("workdir", parent), slot, def, {}, argNames)),
          });
          st.key = key;
          st.workdir = next;
          st.layers += 1;
          break;
        }
        case "RUN": {
          const mounts = ins.flags.filter((f) => f.name === "mount").map((f) => parseMount(f.value));
          const network = ins.flags.find((f) => f.name === "network")?.value ?? "default";
          const envPairs = [...st.args, ...st.env].sort(([a], [b]) => a.localeCompare(b));
          const inputs: Record<string, string> = { user: st.user, shell: st.shell, workdir: st.workdir };
          for (const [k, v] of envPairs) inputs[`env:${k}`] = v;
          const waits: number[] = [];
          let mountFailed = false;
          for (const m of mounts) {
            if (!m.from) continue;
            const d = stageIndex(m.from);
            const src = d >= 0 ? finals.get(d) : undefined;
            if (d >= 0 && (!src || src.failed)) mountFailed = true;
            else if (src) {
              inputs[`stage:${stagePlans[d]?.name ?? m.from}`] = src.key;
              if (src.tip >= 0) waits.push(src.tip);
            } else {
              const name = imageName(m.from);
              bases.add(name);
              inputs[`stage:${name}`] = digestOf(name, world.registry[name] ?? 0);
            }
          }
          if (mountFailed) {
            push(ins, "blocked", "", 0);
            st.failed = true;
            break;
          }
          const def = JSON.stringify({ cmd: ins.args, mounts: mounts.map((m) => [m.type, m.target, m.id, m.from, m.source]), network });
          const parent = st.key;
          const key = hash("run", parent, def, inputs);
          const cacheMounts = mounts.filter((m) => m.type === "cache");
          const warm = cacheMounts.length > 0 && cacheMounts.every((m) => cache.mounts.has(m.id));
          const slot = `${sp.name}#${ordinal + 1}`;
          const made = costOf(ins.args);
          const step = settle(ins, {
            kind: "run",
            key,
            parent,
            def,
            inputs,
            cost: Math.round(runCost(ins.args, warm) * 10) / 10,
            more: { bytes: made.packages + made.output + (cacheMounts.length ? 0 : made.archives), waits, mounts: cacheMounts.map((m) => m.id) },
            reason: () => {
              const base = parentRan ? "previous step rebuilt" : explain(siblingsOf("run", parent), slot, def, inputs, argNames);
              return cacheMounts.length ? `${base}, cache mount ${warm ? "warm" : "empty"}` : base;
            },
          });
          if (made.packages) st.made.packages = { bytes: made.packages, step };
          if (made.output && (made !== OTHER_RUN || !st.made.output.bytes)) st.made.output = { bytes: made.output, step };
          st.key = key;
          st.layers += 1;
          break;
        }
        case "COPY":
        case "ADD": {
          const { srcs, dest } = copyArgs(expand(ins.args, vars));
          const fromFlag = ins.flags.find((f) => f.name === "from")?.value ?? "";
          const link = ins.flags.some((f) => f.name === "link" && f.value !== "false");
          const owner = ins.flags.filter((f) => f.name === "chown" || f.name === "chmod").map((f) => `${f.name}=${f.value}`);
          const inputs: Record<string, string> = {};
          const waits: number[] = [];
          let supplies: Supply[] = [];
          let pull = 0;
          let missing = "";
          let blocked = false;
          if (fromFlag) {
            const d = stageIndex(fromFlag);
            if (d >= 0) {
              const src = finals.get(d);
              if (!src || d >= s.index) {
                fail(ins, `stage ${fromFlag} is not defined before this one`);
                break;
              }
              if (src.failed) blocked = true;
              else {
                inputs[`stage:${stagePlans[d]?.name ?? fromFlag}`] = hash(src.key, srcs);
                if (src.tip >= 0) waits.push(src.tip);
                supplies = takeFrom(src.made, src.workdir, srcs);
              }
            } else {
              const name = imageName(fromFlag);
              bases.add(name);
              inputs[`stage:${name}`] = hash(digestOf(name, world.registry[name] ?? 0), srcs);
              pull = imageMb(name) / 40;
              supplies = [{ bytes: FROM_IMAGE, step: -1 }];
            }
          } else {
            for (const src of srcs) {
              if (/^https?:\/\//.test(src) || /^git@/.test(src)) {
                inputs[`file:${src}`] = ins.flags.find((f) => f.name === "checksum")?.value ?? src;
                continue;
              }
              const hits = matchSources(src, contextPaths);
              if (hits === null) {
                missing = cleanPath(src) || src;
                break;
              }
              for (const p of hits) inputs[`file:${p}`] = fileDigest(world, p);
            }
          }
          if (blocked) {
            push(ins, "blocked", "", 0);
            st.failed = true;
            break;
          }
          if (missing) {
            const excluded = ignored.has(missing) || allPaths.some((p) => p.startsWith(`${missing}/`) && ignored.has(p));
            fail(ins, excluded ? `${missing} is excluded by .dockerignore` : `${missing} not found in the context`);
            break;
          }
          const bytes = Object.keys(inputs).reduce((sum, k) => sum + (sizes.get(k.slice(5)) ?? 0), 0);
          const cost = Math.round((0.2 + bytes / 80_000_000 + (fromFlag ? 0.5 : 0)) * 10) / 10;
          const def = JSON.stringify({ op: ins.keyword, srcs, dest, from: fromFlag, owner, link, cwd: st.workdir });
          const more: Partial<Step> = {
            bytes: bytes + supplies.reduce((sum, x) => sum + x.bytes, 0),
            waits,
            takes: supplies.map((x) => x.step).filter((x) => x >= 0),
            files: Object.keys(inputs).map((k) => k.slice(5)).filter((p) => sizes.has(p)),
          };
          let step: number;
          const parent = st.key;
          const slot = `${sp.name}#${ordinal + 1}`;
          if (link) {
            const linkKey = hash("link", def, inputs);
            step = settle(ins, {
              kind: "link",
              key: linkKey,
              parent: "",
              def,
              inputs,
              cost,
              pull,
              more,
              hitReason: parentRan ? "layer reused on the new parent" : "",
              reason: () => explain(siblingsOf("link", null), slot, def, inputs, argNames),
            });
            st.key = hash("merge", parent, linkKey);
          } else {
            const key = hash("copy", parent, def, inputs);
            step = settle(ins, {
              kind: "copy",
              key,
              parent,
              def,
              inputs,
              cost,
              pull,
              more,
              reason: () => (parentRan ? "previous step rebuilt" : explain(siblingsOf("copy", parent), slot, def, inputs, argNames)),
            });
            st.key = key;
          }
          if (bytes) st.made.copied = { bytes: st.made.copied.bytes + bytes, step };
          st.layers += 1;
          break;
        }
        default: {
          st.config[ins.keyword] = ins.args;
          push(ins, "config", "", 0);
        }
      }
    }
    finals.set(s.index, st);
    sp.tip = st.tip;
    sp.bytes = st.bytes;
    if (st.failed) sp.state = "error";
  }

  const used = new Set<number>();
  const use = (i: number): void => {
    const step = steps[i];
    if (!step || used.has(i)) return;
    used.add(i);
    if (step.same >= 0) use(step.same);
    else if (step.state === "run" || links.has(i)) {
      use(step.parent);
      if (step.state === "run") step.waits.forEach(use);
    }
  };
  if (!error) use(stagePlans[target]?.tip ?? -1);
  const finish: number[] = [];
  steps.forEach((step, i) => {
    finish[i] = 0;
    if (!step.key) return;
    if (!error && !used.has(i) && (step.state === "run" || steps[step.same]?.state === "skip")) {
      steps[i] = { ...step, state: "skip", reason: "a later copy is cached", seconds: 0 };
      return;
    }
    const parent = finish[step.parent] ?? 0;
    if (step.same >= 0) {
      finish[i] = finish[step.same] ?? 0;
      steps[i] = { ...step, start: steps[step.same]?.start ?? 0 };
    } else if (step.state === "run") {
      const start = Math.max(parent, pulls[i] ?? 0, ...step.waits.map((w) => finish[w] ?? 0));
      finish[i] = start + step.seconds;
      steps[i] = { ...step, start };
      mountsUsed.push(...step.mounts);
    } else if (links.has(i)) finish[i] = parent;
  });
  for (const sp of stagePlans) {
    if (!sp.needed) continue;
    const own = steps.filter((x) => x.stage === sp.index);
    sp.finish = finish[sp.tip] ?? 0;
    if (sp.state !== "error" && own.some((x) => x.state === "run")) sp.state = "run";
  }
  const dropped = new Set(steps.filter((x) => x.key && x.state === "skip").map((x) => x.key));

  const counted = steps.filter((x) => stagePlans[x.stage]?.needed);
  const run = counted.filter((x) => x.state === "run").length;
  const cached = counted.filter((x) => x.state === "cached").length;
  const work = Math.round(counted.reduce((sum, x) => sum + (x.state === "run" ? x.seconds : 0), 0) * 10) / 10;
  const wall = Math.round(Math.max(0, ...stagePlans.filter((p) => p.needed).map((p) => p.finish)) * 10) / 10;
  const final = finals.get(target);
  const image =
    final && !final.failed && !error
      ? `sha256:${short(hash("image", final.key, final.config, [...final.env].sort(), final.user, final.workdir))}`
      : "";
  const chain = new Set<number>();
  let cur = target;
  while (cur >= 0 && !chain.has(cur)) {
    chain.add(cur);
    const s = stages[cur];
    cur = s ? stageIndex(fromRef(s)) : -1;
  }
  const finalKeys = stageKeys.filter(([i]) => chain.has(i)).map(([, k]) => k);

  return {
    stages: stagePlans,
    steps,
    target,
    error,
    run,
    cached,
    work,
    wall,
    contextBytes,
    ignored,
    image,
    layers: final?.layers ?? 0,
    bytes: final?.bytes ?? 0,
    base: final?.baseRef ?? "",
    bases: [...bases],
    entries: entries.filter((e) => !dropped.has(e.key)),
    mounts: [...new Set(mountsUsed)],
    finalKeys,
  };
}

export function emptyCache(): Cache {
  return { entries: new Map(), mounts: new Set(), builds: 0 };
}

export function commit(cache: Cache, p: Plan): Cache {
  if (p.error) return cache;
  const entries = new Map(cache.entries);
  for (const e of p.entries) {
    const old = entries.get(e.key);
    entries.set(e.key, old ? { ...old, at: e.at } : e);
  }
  const mounts = new Set(cache.mounts);
  for (const m of p.mounts) mounts.add(m);
  return { entries, mounts, builds: cache.builds + 1 };
}

export function exported(cache: Cache, p: Plan, mode: "min" | "max"): Cache {
  const keep = mode === "max" ? new Set(p.entries.map((e) => e.key)) : new Set(p.finalKeys);
  const entries = new Map<string, CacheEntry>();
  for (const [k, e] of cache.entries) if (keep.has(k)) entries.set(k, e);
  return { entries, mounts: new Set(), builds: cache.builds };
}
