import { NAMED_VALUES, ParseError, executeTraced, parseTemplates, unwrapChain, type GoErr } from "./template.ts";
import type { Trace } from "./trace.ts";
import { applySet, coalesce, fromValue, loadValues, mergeMaps, toV, ValuesError, type ANode, type Src } from "./values.ts";
import { ConvertError, Int, YamlError, isMap, parseFirst, toValue, type V, type VMap } from "./yaml.ts";

export const CHART = { name: "api", version: "0.4.0", appVersion: "1.4.2", description: "A small Node.js web service" } as const;
export const VALUE_FILES = ["values.yaml", "values-staging.yaml", "values-production.yaml"] as const;
export const TEMPLATE_FILES = ["deployment.yaml", "_helpers.tpl"] as const;
export const KUBE_VERSION = "v1.37.0";

const CHART_PATHS = new Set(["./api", "api", "./api/", "api/"]);
export type Tone = "hit" | "dim" | "warn" | "error";

export interface Release {
  name: string;
  namespace: string;
  revision: number;
  mode: "template" | "install" | "upgrade" | "rollback";
}

export interface Source {
  readonly label: string;
  readonly kind: "chart" | "file" | "set" | "previous";
  readonly root: ANode;
}

export interface Block {
  readonly line: number;
  readonly count: number;
  readonly trim: number;
  readonly tail: number;
}

export interface Past {
  readonly number: number;
  readonly status: string;
  readonly result: Result;
}

export interface Result {
  warnings: string[];
  release: Release | null;
  manifest: string;
  error: string;
  stage: "" | "command" | "values" | "template" | "yaml";
  problem: number;
  marks: Record<string, Record<number, Tone>>;
  kinds: string[];
  lines: Record<string, Map<string, number>>;
  files: Readonly<Record<string, string>>;
  command: Command | null;
  sources: Source[];
  values: Map<string, ANode>;
  supplied: Map<string, ANode>;
  trace: Trace | null;
  blocks: Block[];
  stop: { readonly file: string; readonly line: number } | null;
}

interface FlagDef {
  type: "bool" | "string" | "list" | "opt";
  short?: string;
  cmds: string;
  deprecated?: string;
}

const CHARTED = "template install upgrade";
const ALL = "template install upgrade rollback";
const FLAGS: Record<string, FlagDef> = {
  values: { type: "list", short: "f", cmds: CHARTED },
  set: { type: "list", cmds: CHARTED },
  "set-string": { type: "list", cmds: CHARTED },
  "set-json": { type: "list", cmds: CHARTED },
  "set-file": { type: "list", cmds: CHARTED },
  "set-literal": { type: "list", cmds: CHARTED },
  namespace: { type: "string", short: "n", cmds: ALL },
  "kube-context": { type: "string", cmds: ALL },
  kubeconfig: { type: "string", cmds: ALL },
  debug: { type: "bool", cmds: ALL },
  version: { type: "string", cmds: CHARTED },
  "dry-run": { type: "opt", cmds: ALL },
  wait: { type: "opt", cmds: ALL },
  "wait-for-jobs": { type: "bool", cmds: ALL },
  timeout: { type: "string", cmds: ALL },
  atomic: { type: "bool", cmds: CHARTED, deprecated: "use --rollback-on-failure instead" },
  "rollback-on-failure": { type: "bool", cmds: CHARTED },
  force: { type: "bool", cmds: ALL, deprecated: "use --force-replace instead" },
  "force-replace": { type: "bool", cmds: ALL },
  "create-namespace": { type: "bool", cmds: CHARTED },
  "generate-name": { type: "bool", short: "g", cmds: "template install" },
  description: { type: "string", cmds: CHARTED },
  "skip-crds": { type: "bool", cmds: CHARTED },
  "skip-schema-validation": { type: "bool", cmds: CHARTED },
  "take-ownership": { type: "bool", cmds: CHARTED },
  "server-side": { type: "string", cmds: ALL },
  "force-conflicts": { type: "bool", cmds: ALL },
  "no-hooks": { type: "bool", cmds: ALL },
  "disable-openapi-validation": { type: "bool", cmds: CHARTED },
  "dependency-update": { type: "bool", cmds: CHARTED },
  devel: { type: "bool", cmds: CHARTED },
  "hide-secret": { type: "bool", cmds: CHARTED },
  labels: { type: "string", short: "l", cmds: CHARTED },
  "show-only": { type: "list", short: "s", cmds: "template" },
  "include-crds": { type: "bool", cmds: "template" },
  "skip-tests": { type: "bool", cmds: "template" },
  "is-upgrade": { type: "bool", cmds: "template" },
  "kube-version": { type: "string", cmds: "template" },
  "api-versions": { type: "list", short: "a", cmds: "template" },
  validate: { type: "bool", cmds: "template", deprecated: "use '--dry-run=server' instead" },
  "output-dir": { type: "string", cmds: "template" },
  install: { type: "bool", short: "i", cmds: "upgrade" },
  "reuse-values": { type: "bool", cmds: "upgrade" },
  "reset-values": { type: "bool", cmds: "upgrade" },
  "reset-then-reuse-values": { type: "bool", cmds: "upgrade" },
  "history-max": { type: "string", cmds: "upgrade rollback" },
  "cleanup-on-fail": { type: "bool", cmds: "upgrade rollback" },
};

export interface ValueSource {
  flag: "values" | "set" | "set-string" | "set-json" | "set-file" | "set-literal";
  text: string;
}

export interface Command {
  sub: "template" | "install" | "upgrade" | "rollback";
  args: string[];
  flags: Map<string, string[]>;
  sources: ValueSource[];
  warnings: string[];
}

class CommandError extends Error {}

export function tokenize(text: string): string[] {
  const out: string[] = [];
  let cur = "";
  let has = false;
  let quote: "'" | '"' | null = null;
  const s = text.replace(/\\\r?\n/g, " ");
  for (let i = 0; i < s.length; i++) {
    const c = s[i] as string;
    if (quote === "'") {
      if (c === "'") quote = null;
      else cur += c;
      continue;
    }
    if (quote === '"') {
      if (c === '"') quote = null;
      else if (c === "\\" && i + 1 < s.length && '"\\$`'.includes(s[i + 1] as string)) cur += s[++i];
      else cur += c;
      continue;
    }
    if (c === "'" || c === '"') {
      quote = c;
      has = true;
      continue;
    }
    if (c === "\\" && i + 1 < s.length) {
      cur += s[++i];
      has = true;
      continue;
    }
    if (/\s/.test(c)) {
      if (has || cur) out.push(cur);
      cur = "";
      has = false;
      continue;
    }
    cur += c;
  }
  if (quote) throw new CommandError("unexpected EOF while looking for matching quote");
  if (has || cur) out.push(cur);
  return out;
}

export function parseCommand(text: string): Command {
  const words = tokenize(text);
  if (words.length === 0) throw new CommandError("no command");
  if (words[0] !== "helm") throw new CommandError(`${words[0]}: command not found`);
  const sub = words[1];
  if (!sub) throw new CommandError('"helm" requires a command');
  if (sub !== "template" && sub !== "install" && sub !== "upgrade" && sub !== "rollback") throw new CommandError(`unknown command "${sub}" for "helm"`);
  const flags = new Map<string, string[]>();
  const sources: ValueSource[] = [];
  const warnings: string[] = [];
  const args: string[] = [];
  const byShort = new Map(Object.entries(FLAGS).filter(([, d]) => d.short).map(([n, d]) => [d.short as string, n]));
  const add = (name: string, value: string): void => {
    const def = FLAGS[name] as FlagDef;
    if (def.deprecated && !flags.has(name)) warnings.push(`Flag --${name} has been deprecated, ${def.deprecated}`);
    if (def.type === "bool" && !/^(1|0|t|f|true|false|T|F|TRUE|FALSE|True|False)$/.test(value)) {
      throw new CommandError(`invalid argument "${value}" for "--${name}" flag: strconv.ParseBool: parsing "${value}": invalid syntax`);
    }
    const list = flags.get(name) ?? [];
    const values = def.type === "list" && name === "values" ? value.split(",") : [value];
    flags.set(name, [...list, ...values]);
    if (name === "values" || name.startsWith("set")) for (const v of values) sources.push({ flag: name as ValueSource["flag"], text: v });
  };
  for (let i = 2; i < words.length; i++) {
    const w = words[i] as string;
    if (w === "--") {
      args.push(...words.slice(i + 1));
      break;
    }
    if (w.startsWith("--")) {
      const eq = w.indexOf("=");
      const name = eq >= 0 ? w.slice(2, eq) : w.slice(2);
      const def = FLAGS[name];
      if (!def || !def.cmds.includes(sub)) throw new CommandError(`unknown flag: --${name}`);
      if (eq >= 0) add(name, w.slice(eq + 1));
      else if (def.type === "bool") add(name, "true");
      else if (def.type === "opt") add(name, "");
      else {
        const v = words[++i];
        if (v === undefined) throw new CommandError(`flag needs an argument: --${name}`);
        add(name, v);
      }
      continue;
    }
    if (w.startsWith("-") && w.length > 1) {
      let j = 1;
      while (j < w.length) {
        const ch = w[j] as string;
        const name = byShort.get(ch);
        const def = name ? FLAGS[name] : undefined;
        if (!name || !def || !def.cmds.includes(sub)) throw new CommandError(`unknown shorthand flag: '${ch}' in -${w.slice(1)}`);
        if (def.type === "bool") {
          add(name, "true");
          j++;
          continue;
        }
        let v = w.slice(j + 1);
        if (v.startsWith("=")) v = v.slice(1);
        if (!v) {
          const nextWord = words[++i];
          if (nextWord === undefined) throw new CommandError(`flag needs an argument: '${ch}' in -${ch}`);
          v = nextWord;
        }
        add(name, v);
        break;
      }
      continue;
    }
    args.push(w);
  }
  return { sub, args, flags, sources, warnings };
}

const NAME_RE = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$/;
const generated = `api-${Math.floor(Date.now() / 1000)}`;

function release(cmd: Command): { release: Release; chart: string } {
  const gen = cmd.flags.has("generate-name");
  let name: string;
  let chart: string;
  if (cmd.sub === "upgrade") {
    if (cmd.args.length !== 2) throw new CommandError('"helm upgrade" requires 2 arguments');
    [name, chart] = cmd.args as [string, string];
  } else {
    if (cmd.args.length === 0) throw new CommandError(`"helm ${cmd.sub}" requires at least 1 argument`);
    if (cmd.args.length > 2) throw new CommandError(`expected at most two arguments, unexpected arguments: ${cmd.args.slice(2).join(", ")}`);
    if (cmd.args.length === 2) {
      if (gen) throw new CommandError("cannot set --generate-name and also specify a name");
      [name, chart] = cmd.args as [string, string];
    } else {
      chart = cmd.args[0] as string;
      if (gen) name = generated;
      else if (cmd.sub === "template") name = "release-name";
      else throw new CommandError("INSTALLATION FAILED: must either provide a name or specify --generate-name");
    }
  }
  if (!NAME_RE.test(name) || name.length > 53) {
    throw new CommandError(
      `release name check failed: release name "${name}": invalid release name, must match regex ^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$ and the length must not be longer than 53`,
    );
  }
  if (!CHART_PATHS.has(chart)) {
    const oci = /^oci:\/\/([^/]+)\/(.+?)(?::([^@]+))?(@sha256:[0-9a-f]+)?$/.exec(chart);
    if (oci) {
      const version = cmd.flags.get("version")?.at(-1) ?? oci[3];
      const host = oci[1] as string;
      const where = version ? `manifests/${version}` : "tags/list";
      const get = `Get "https://${host}/v2/${oci[2]}/${where}": dial tcp: lookup ${host}: no such host`;
      throw new CommandError(version ? `failed to perform "FetchReference" on source: ${get}` : get);
    }
    throw new CommandError(`path "${chart}" not found`);
  }
  const mode = cmd.sub === "upgrade" ? "upgrade" : cmd.sub === "install" ? "install" : cmd.flags.has("is-upgrade") ? "upgrade" : "template";
  return {
    release: {
      name,
      namespace: cmd.flags.get("namespace")?.at(-1) ?? "default",
      revision: cmd.sub === "upgrade" ? 2 : 1,
      mode,
    },
    chart,
  };
}

function targetOf(cmd: Command, past: readonly Past[]): Past {
  const last = past[past.length - 1];
  if (!cmd.args[0]) throw new CommandError('"helm rollback" requires at least 1 argument');
  if (cmd.args.length > 2) throw new CommandError(`expected at most two arguments, unexpected arguments: ${cmd.args.slice(2).join(", ")}`);
  if (!last) throw new CommandError("release: not found");
  const wanted = cmd.args[1] ?? "0";
  if (!/^\d+$/.test(wanted)) throw new CommandError(`could not convert revision to a number: strconv.Atoi: parsing "${wanted}": invalid syntax`);
  const number = Number(wanted) || last.number - 1;
  const target = past.find((r) => r.number === number);
  if (!target) throw new CommandError(`release has no ${number} version`);
  return target;
}

function matches(past: Past, name: string, namespace: string): boolean {
  return past.result.release?.name === name && past.result.release.namespace === namespace;
}

function srcFor(flag: ValueSource["flag"], text: string): Src {
  if (flag === "values") {
    const file = text.replace(/^\.\//, "");
    const key = file === "api/values.yaml" ? "values.yaml" : file;
    return { label: file, file: VALUE_FILES.includes(key as (typeof VALUE_FILES)[number]) ? key : null, detail: `-f ${text}` };
  }
  return { label: `--${flag}`, file: null, detail: `--${flag} ${text}` };
}

function fileFor(path: string): string | null {
  const p = path.replace(/^\.\//, "");
  if (p === "api/values.yaml") return "values.yaml";
  if (p === "values-staging.yaml" || p === "values-production.yaml") return p;
  if (p === "api/templates/deployment.yaml") return "deployment.yaml";
  if (p === "api/templates/_helpers.tpl") return "_helpers.tpl";
  return null;
}

function relabel(n: ANode, src: Src): ANode {
  return { ...n, src, over: null, items: n.items.map((i) => relabel(i, src)), entries: new Map([...n.entries].map(([k, v]) => [k, relabel(v, src)])) };
}

function tree(entries: Map<string, ANode>, src: Src): ANode {
  return { kind: "map", value: null, items: [], entries, src, line: 0, over: null };
}

function markTree(n: ANode, tone: Tone, marks: Result["marks"]): void {
  const set = (t: Tone): void => {
    if (!n.src.file || !n.line) return;
    const file = (marks[n.src.file] ??= {});
    const prev = file[n.line];
    const rank: Record<Tone, number> = { error: 4, warn: 3, hit: 2, dim: 1 };
    if (!prev || rank[t] > rank[prev]) file[n.line] = t;
  };
  if (n.kind === "scalar") set(tone);
  else if (n.kind === "list") {
    set(tone);
    n.items.forEach((i) => markTree(i, tone, marks));
  } else n.entries.forEach((c) => markTree(c, tone, marks));
  if (n.over && tone !== "dim") markTree(n.over, "dim", marks);
}

interface Piece {
  text: string;
  line: number;
  trim: number;
}

function splitManifests(text: string): Piece[] {
  const body = text.trimStart();
  const lead = text.length - body.length;
  const out: Piece[] = [];
  let last = 0;
  const push = (from: number, to: number): void => {
    const segment = body.slice(from, to);
    if (segment.trim() === "") return;
    const piece = segment.trimStart();
    const at = lead + from + (segment.length - piece.length);
    const before = text.slice(0, at);
    out.push({ text: piece, line: before.split("\n").length - 1, trim: at - before.lastIndexOf("\n") - 1 });
  };
  for (const m of body.matchAll(/^---[ \t]*/gm)) {
    push(last, m.index);
    last = m.index + m[0].length;
  }
  push(last, body.length);
  return out;
}

interface Checked {
  error: string;
  problem: number;
  kinds: string[];
}

function checkManifest(file: string, pieces: Piece[]): Checked {
  const kinds: string[] = [];
  for (const piece of pieces) {
    let value: V;
    try {
      value = toValue(parseFirst(piece.text), new Map(), "", null);
    } catch (e) {
      if (e instanceof YamlError) {
        return { error: `YAML parse error on ${file}: error converting YAML to JSON: ${e.text}`, problem: piece.line + e.at, kinds };
      }
      if (e instanceof ConvertError) return { error: `YAML parse error on ${file}: ${e.message}`, problem: 0, kinds };
      throw e;
    }
    if (value === null) continue;
    if (!isMap(value)) {
      const kind = Array.isArray(value) ? "array" : typeof value === "string" ? "string" : typeof value === "boolean" ? "bool" : "number";
      return { error: `YAML parse error on ${file}: error unmarshaling JSON: while decoding JSON: json: cannot unmarshal ${kind} into Go value of type util.SimpleHead`, problem: 0, kinds };
    }
    const meta = value.get("metadata");
    const name = isMap(meta) ? meta.get("name") : undefined;
    const kind = value.get("kind");
    if (typeof kind === "string") kinds.push(typeof name === "string" ? `${kind} ${name}` : kind);
  }
  return { error: "", problem: 0, kinds };
}

function helmExecError(err: GoErr, file: string): string {
  const tokens = err.msg.split(": ");
  const location = tokens[1] ?? file;
  const rest = tokens.slice(2).join(": ");
  const warn = /HELM\[(.*)\]HELM/.exec(rest);
  if (warn) return `execution error at (${location}): ${warn[1]}`;
  const entries: string[] = [];
  let previous = "";
  for (const e of unwrapChain(err)) {
    const s = e.msg;
    if (!s.startsWith("template: ")) return err.msg;
    const remainder = s.slice("template: ".length);
    let entry: string;
    if (remainder.startsWith("no template ")) entry = `${s}\n`;
    else {
      const m = /^(.*?): executing "([^"]*)" at <(.*?)>: (.*)$/s.exec(remainder);
      if (m) {
        let msg = m[4] as string;
        const cut = msg.indexOf(" template:");
        if (cut !== -1) msg = msg.slice(0, cut);
        entry = `${m[1]}\n  executing "${m[2]}" at <${m[3]}>:\n    ${msg}\n`;
      } else {
        const sep = remainder.lastIndexOf(": ");
        if (sep === -1) return err.msg;
        let msg = remainder.slice(sep + 2);
        const cut = msg.indexOf(" template:");
        if (cut !== -1) msg = msg.slice(0, cut);
        entry = `${remainder.slice(0, sep)}\n  ${msg}\n`;
      }
    }
    if (entry !== previous) entries.push(entry);
    previous = entry;
  }
  return entries.join("").trimEnd();
}

export function run(files: Readonly<Record<string, string>>, commandText: string, history?: readonly Past[]): Result {
  const result: Result = {
    warnings: [],
    release: null,
    manifest: "",
    error: "",
    stage: "",
    problem: 0,
    marks: {},
    kinds: [],
    lines: {},
    files,
    command: null,
    sources: [],
    values: new Map(),
    supplied: new Map(),
    trace: null,
    blocks: [],
    stop: null,
  };
  const fail = (stage: Result["stage"], text: string): Result => {
    result.stage = stage;
    result.error = `Error: ${text}`;
    return result;
  };
  let cmd: Command;
  let rel: Release;
  let last: Past | undefined;
  try {
    cmd = parseCommand(commandText);
    result.command = cmd;
    result.warnings.push(...cmd.warnings);
    const namespace = cmd.flags.get("namespace")?.at(-1) ?? "default";
    const past = history?.filter((r) => matches(r, cmd.args[0] ?? "", namespace)) ?? [];
    last = past[past.length - 1];
    if (cmd.sub === "rollback") {
      const target = targetOf(cmd, past);
      const revision = (last?.number ?? 0) + 1;
      return { ...target.result, command: cmd, marks: {}, lines: {}, release: { name: cmd.args[0] ?? "", namespace, revision, mode: "rollback" } };
    }
    rel = release(cmd).release;
    if (history && cmd.sub !== "template") {
      if (cmd.sub === "install" && last) throw new CommandError("INSTALLATION FAILED: cannot reuse a name that is still in use");
      if (cmd.sub === "upgrade" && !last && !cmd.flags.has("install")) throw new CommandError(`UPGRADE FAILED: "${rel.name}" has no deployed releases`);
      rel = { ...rel, revision: (last?.number ?? 0) + 1, mode: last ? "upgrade" : "install" };
    }
  } catch (e) {
    if (e instanceof CommandError) return fail("command", e.message);
    throw e;
  }
  result.release = rel;
  const showOnly = cmd.flags.get("show-only") ?? [];
  for (const s of showOnly) {
    if (s !== "templates/deployment.yaml") return fail("command", `could not find template ${s} in chart`);
  }

  const parsed: Record<string, { value: VMap; lines: Map<string, number> }> = {};
  const load = (file: string): { value: VMap; lines: Map<string, number> } => {
    const cached = parsed[file];
    if (cached) return cached;
    const out = loadValues(files[file] ?? "");
    parsed[file] = out;
    result.lines[file] = out.lines;
    return out;
  };

  const carried = cmd.sub === "upgrade" && last && !cmd.flags.has("reset-values") && last.result.supplied.size > 0 ? last : undefined;
  const reuse = carried && (cmd.flags.has("reuse-values") || cmd.flags.has("reset-then-reuse-values") || cmd.sources.length === 0) ? carried : undefined;
  const oldChart = reuse && cmd.flags.has("reuse-values") ? reuse.result.files["values.yaml"] : undefined;
  let defaults: ANode;
  try {
    const d = oldChart === undefined ? load("values.yaml") : loadValues(oldChart);
    defaults = fromValue(d.value, { label: "values.yaml", file: oldChart === undefined ? "values.yaml" : null, detail: "the chart's values.yaml" }, d.lines, "");
  } catch (e) {
    if (e instanceof ValuesError) {
      result.marks["values.yaml"] = {};
      return fail("values", `cannot load values.yaml: ${e.message}`);
    }
    throw e;
  }
  result.sources.push({ label: "values.yaml", kind: "chart", root: defaults });

  let base = new Map<string, ANode>();
  if (reuse) {
    const src: Src = { label: `revision ${reuse.number}`, file: null, detail: `values of revision ${reuse.number}` };
    const node = relabel(tree(reuse.result.supplied, src), src);
    base = node.entries;
    result.sources.push({ label: src.label, kind: "previous", root: node });
  }
  const ordered: ValueSource[] = [
    ...cmd.sources.filter((s) => s.flag === "values"),
    ...cmd.sources.filter((s) => s.flag === "set-json"),
    ...cmd.sources.filter((s) => s.flag === "set"),
    ...cmd.sources.filter((s) => s.flag === "set-string"),
    ...cmd.sources.filter((s) => s.flag === "set-file"),
    ...cmd.sources.filter((s) => s.flag === "set-literal"),
  ];
  const readFile = (path: string): string | null => {
    const f = fileFor(path);
    return f ? (files[f] ?? "") : null;
  };
  for (const source of ordered) {
    const src = srcFor(source.flag, source.text);
    if (source.flag === "values") {
      const file = fileFor(source.text);
      if (!file || !VALUE_FILES.includes(file as (typeof VALUE_FILES)[number])) {
        return fail("values", `open ${source.text}: no such file or directory`);
      }
      let loaded: { value: VMap; lines: Map<string, number> };
      try {
        loaded = load(file);
      } catch (e) {
        if (e instanceof ValuesError) return fail("values", `failed to parse ${source.text}: ${e.message}`);
        throw e;
      }
      const node = fromValue(loaded.value, { ...src, file }, loaded.lines, "");
      base = mergeMaps(base, node.entries);
      result.sources.push({ label: src.label, kind: "file", root: node });
      continue;
    }
    try {
      base = applySet(base, source.text, source.flag === "set" ? "set" : (source.flag.slice(4) as "string" | "json" | "file" | "literal"), src, readFile);
    } catch (e) {
      if (e instanceof ValuesError) return fail("values", e.message);
      throw e;
    }
  }

  if (cmd.sources.some((s) => s.flag !== "values")) {
    result.sources.push({ label: "Command line", kind: "set", root: tree(base, { label: "--set", file: null, detail: "" }) });
  }
  result.supplied = base;

  const merged = coalesce(CHART.name, defaults.entries, base);
  result.values = merged.values;
  result.warnings.push(...merged.warnings);
  const finalRoot = tree(merged.values, defaults.src);
  markTree(finalRoot, "hit", result.marks);
  for (const r of merged.removed) {
    markTree(r.node, "dim", result.marks);
    if (r.by.src.file && r.by.line) (result.marks[r.by.src.file] ??= {})[r.by.line] = "warn";
  }
  const values = toV(finalRoot) as VMap;
  NAMED_VALUES.add(values);

  const top: VMap = new Map<string, V>([
    ["Values", values],
    [
      "Release",
      new Map<string, V>([
        ["Name", rel.name],
        ["Namespace", rel.namespace],
        ["Revision", new Int(rel.revision, "int")],
        ["IsInstall", rel.mode !== "upgrade"],
        ["IsUpgrade", rel.mode === "upgrade"],
        ["Service", "Helm"],
      ]),
    ],
    [
      "Chart",
      new Map<string, V>([
        ["Name", CHART.name],
        ["Version", CHART.version],
        ["AppVersion", CHART.appVersion],
        ["Description", CHART.description],
        ["APIVersion", "v2"],
        ["Type", "application"],
      ]),
    ],
    [
      "Capabilities",
      new Map<string, V>([
        ["KubeVersion", new Map<string, V>([["Version", cmd.flags.get("kube-version")?.at(-1) ?? KUBE_VERSION], ["Major", "1"], ["Minor", "37"]])],
        ["HelmVersion", new Map<string, V>([["Version", "v4.3.3"]])],
      ]),
    ],
    ["Files", new Map()],
  ]);

  const tplFiles = [
    { file: "api/templates/_helpers.tpl", text: files["_helpers.tpl"] ?? "" },
    { file: "api/templates/deployment.yaml", text: files["deployment.yaml"] ?? "" },
  ];
  const file = "api/templates/deployment.yaml";
  let rendered: string;
  try {
    const set = parseTemplates(tplFiles);
    const data: VMap = new Map(top);
    data.set("Template", new Map<string, V>([["Name", file], ["BasePath", "api/templates"]]));
    const { trace, panic } = executeTraced(set, file, data);
    result.trace = trace;
    if (panic) {
      const local = fileFor(panic.file);
      if (local) (result.marks[local] ??= {})[panic.line] = "error";
      if (local) result.stop = { file: local, line: panic.line };
      const lead = /^\s*\n/.exec(trace.text)?.[0] ?? "";
      const line = lead.split("\n").length - 1;
      result.blocks = [{ line, count: trace.text.split("\n").length - line, trim: 0, tail: Infinity }];
      return fail("template", helmExecError(panic.err, panic.file));
    }
    rendered = trace.text.replaceAll("<no value>", "");
  } catch (e) {
    if (e instanceof ParseError) {
      const local = fileFor(e.file);
      if (local) (result.marks[local] ??= {})[e.line] = "error";
      if (local) result.stop = { file: local, line: e.line };
      return fail("template", `parse error at (${e.file}:${e.line}): ${e.detail}`);
    }
    throw e;
  }
  const pieces = splitManifests(rendered);
  result.manifest = `${pieces.map((p) => `---\n# Source: ${file}\n${p.text}\n`).join("").trimEnd()}\n`;
  result.blocks = pieces.map((p) => ({ line: p.line, count: p.text.split("\n").length, trim: p.trim, tail: p.text.length - p.text.lastIndexOf("\n") - 1 }));
  const checked = checkManifest(file, pieces);
  result.kinds = checked.kinds;
  if (checked.error) {
    result.manifest = `---\n# Source: ${file}\n${rendered}`;
    result.problem = checked.problem ? checked.problem + 2 : 0;
    result.blocks = [{ line: 0, count: rendered.split("\n").length, trim: 0, tail: Infinity }];
    return fail("yaml", checked.error);
  }
  return result;
}
