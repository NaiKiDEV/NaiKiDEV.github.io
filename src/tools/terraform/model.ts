import { HclError, parse, refsOf, type Block, type Expr } from "./hcl.ts";
import { DATA, RESOURCES, UNKNOWN, Unknown, hasUnknown, hex, isMap, policyJson, type Attrs, type Value } from "./provider.ts";

export interface StateObject {
  readonly address: string;
  readonly type: string;
  readonly name: string;
  readonly mode: "managed" | "data";
  readonly id: string;
  readonly attrs: Attrs;
  readonly deps: readonly string[];
  readonly cbd: boolean;
}

export interface State {
  readonly serial: number;
  readonly lineage: string;
  readonly resources: readonly StateObject[];
  readonly outputs: Readonly<Record<string, Value>>;
}

export interface RealObject {
  readonly id: string;
  readonly type: string;
  readonly attrs: Attrs;
}

export interface World {
  readonly objects: readonly RealObject[];
  readonly generation: number;
}

export interface Diag {
  readonly summary: string;
  readonly detail: string;
  readonly line: number;
  readonly cycle?: readonly string[];
}

export type Action = "create" | "update" | "replace" | "delete" | "read" | "noop" | "forget";

export interface AttrChange {
  readonly name: string;
  readonly op: "+" | "-" | "~";
  readonly before?: Value;
  readonly after?: Value;
  readonly forces?: boolean;
  readonly sensitive?: boolean;
}

export interface Change {
  readonly address: string;
  readonly type: string;
  readonly mode: "managed" | "data";
  readonly action: Action;
  readonly cbd: boolean;
  readonly reason: string;
  readonly attrs: readonly AttrChange[];
  readonly hidden: number;
  readonly previous: string;
  readonly importing: string;
  readonly line: number;
  readonly endLine: number;
  readonly order: number;
  readonly blocked?: boolean;
}

export type StepKind = "create" | "update" | "destroy" | "read" | "forget" | "deposed" | "replacement" | "import";

export interface Step {
  readonly key: string;
  readonly after: readonly string[];
  readonly kind: StepKind;
  readonly change: Change;
}

export interface Drift {
  readonly address: string;
  readonly kind: "changed" | "deleted";
  readonly attrs: readonly AttrChange[];
  readonly hidden: number;
}

export interface OutputChange {
  readonly name: string;
  readonly op: "+" | "-" | "~";
  readonly before?: Value;
  readonly after?: Value;
}

export interface Plan {
  readonly errors: readonly Diag[];
  readonly drift: readonly Drift[];
  readonly changes: readonly Change[];
  readonly steps: readonly Step[];
  readonly moves: readonly Change[];
  readonly outputs: readonly OutputChange[];
  readonly add: number;
  readonly change: number;
  readonly destroy: number;
  readonly imports: number;
  readonly lines: Readonly<Record<string, readonly [number, number]>>;
}

interface Lifecycle {
  cbd: boolean;
  preventDestroy: boolean;
  ignore: readonly string[] | "all";
}

interface ResourceConfig {
  readonly address: string;
  readonly type: string;
  readonly name: string;
  readonly mode: "managed" | "data";
  readonly block: Block;
  readonly deps: readonly string[];
  readonly explicit: readonly string[];
  readonly lifecycle: Lifecycle;
  readonly order: number;
}

interface Config {
  readonly resources: readonly ResourceConfig[];
  readonly outputs: readonly { readonly name: string; readonly expr: Expr; readonly line: number }[];
  readonly moved: readonly { readonly from: string; readonly to: string; readonly line: number }[];
  readonly imports: readonly { readonly to: string; readonly id: string; readonly line: number }[];
  readonly removed: readonly { readonly from: string; readonly destroy: boolean; readonly line: number }[];
  readonly locals: ReadonlyMap<string, Expr>;
  readonly variables: ReadonlyMap<string, Value>;
}

class PlanError extends Error {
  readonly diag: Diag;

  constructor(diag: Diag) {
    super(diag.summary);
    this.diag = diag;
  }
}

function fail(summary: string, detail: string, line: number, cycle?: readonly string[]): never {
  throw new PlanError({ summary, detail, line, cycle });
}

export function emptyState(): State {
  return { serial: 0, lineage: "", resources: [], outputs: {} };
}

export function equal(a: Value | undefined, b: Value | undefined): boolean {
  if (a instanceof Unknown || b instanceof Unknown) return false;
  if ((a ?? null) === (b ?? null)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => equal(v, b[i]));
  if (isMap(a) && isMap(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) if (!equal(a[k], b[k])) return false;
    return true;
  }
  if (isMap(a) && Object.keys(a).length === 0 && (b ?? null) === null) return true;
  if (isMap(b) && Object.keys(b).length === 0 && (a ?? null) === null) return true;
  return false;
}

function literal(expr: Expr | undefined): Value | undefined {
  if (!expr) return undefined;
  if (expr.kind === "lit") return expr.value;
  return undefined;
}

function addressOf(expr: Expr, what: string): string {
  if (expr.kind !== "ref") fail("Invalid address", `The ${what} must be a resource address, such as aws_s3_bucket.uploads.`, expr.line);
  return expr.parts.join(".");
}

function refAddress(parts: readonly string[]): string | null {
  if (parts[0] === "data") return parts.length >= 3 ? `data.${parts[1]}.${parts[2]}` : null;
  if (parts[0] === "var" || parts[0] === "local") return null;
  return parts.length >= 2 ? `${parts[0]}.${parts[1]}` : null;
}

function readLifecycle(block: Block): Lifecycle {
  const out: Lifecycle = { cbd: false, preventDestroy: false, ignore: [] };
  for (const lc of block.blocks.filter((b) => b.type === "lifecycle")) {
    for (const a of lc.attrs) {
      if (a.name === "create_before_destroy" || a.name === "prevent_destroy") {
        const v = literal(a.expr);
        if (typeof v !== "boolean") fail("Variables not allowed", `The ${a.name} argument takes a literal true or false.`, a.line);
        if (a.name === "create_before_destroy") out.cbd = v;
        else out.preventDestroy = v;
      } else if (a.name === "ignore_changes") {
        if (a.expr.kind === "ref" && a.expr.parts.length === 1 && a.expr.parts[0] === "all") out.ignore = "all";
        else if (a.expr.kind === "list") {
          out.ignore = a.expr.items.map((i) => {
            if (i.kind !== "ref") fail("Invalid expression", "A static list expression is required.", i.line);
            return i.parts.join(".");
          });
        } else fail("Invalid ignore_changes", "The ignore_changes argument takes a list of attribute names or the keyword all.", a.line);
      } else if (a.name !== "replace_triggered_by") {
        fail("Unsupported argument", `An argument named "${a.name}" is not expected here.`, a.line);
      }
    }
  }
  return out;
}

function buildConfig(text: string): Config {
  let blocks: Block[];
  try {
    blocks = parse(text);
  } catch (e) {
    if (e instanceof HclError) fail(e.summary, e.detail, e.line);
    throw e;
  }
  const resources: ResourceConfig[] = [];
  const outputs: { name: string; expr: Expr; line: number }[] = [];
  const moved: { from: string; to: string; line: number }[] = [];
  const imports: { to: string; id: string; line: number }[] = [];
  const removed: { from: string; destroy: boolean; line: number }[] = [];
  const locals = new Map<string, Expr>();
  const variables = new Map<string, Value>();
  const seen = new Map<string, number>();

  for (const b of blocks) {
    switch (b.type) {
      case "terraform":
      case "provider":
        break;
      case "variable": {
        const name = b.labels[0] ?? "";
        const d = b.attrs.find((a) => a.name === "default");
        variables.set(name, d ? (literal(d.expr) ?? null) : null);
        break;
      }
      case "locals":
        for (const a of b.attrs) locals.set(a.name, a.expr);
        break;
      case "resource":
      case "data": {
        const [type = "", name = ""] = b.labels;
        const mode = b.type === "data" ? "data" : "managed";
        const schema = mode === "data" ? DATA[type] : RESOURCES[type];
        if (b.labels.length !== 2) fail("Missing name for resource", `A ${b.type} block needs a type and a name.`, b.line);
        if (!schema) fail(`Invalid ${mode === "data" ? "data source" : "resource type"}`, `The provider hashicorp/aws does not support ${mode === "data" ? "data source" : "resource type"} "${type}".`, b.line);
        const address = mode === "data" ? `data.${type}.${name}` : `${type}.${name}`;
        const prior = seen.get(address);
        if (prior !== undefined) fail(`Duplicate ${b.type} "${type}" configuration`, `A ${type} ${b.type} named "${name}" was already declared at main.tf:${prior}. Resource names must be unique per type in each module.`, b.line);
        seen.set(address, b.line);
        const allowed = new Set([...schema.args, "depends_on"]);
        for (const a of b.attrs) if (!allowed.has(a.name)) fail("Unsupported argument", `An argument named "${a.name}" is not expected here.`, a.line);
        const blockTypes = new Set([...(schema.blocks ?? []), ...(mode === "managed" ? ["lifecycle"] : [])]);
        for (const nb of b.blocks) if (!blockTypes.has(nb.type)) fail("Unsupported block type", `Blocks of type "${nb.type}" are not expected here.`, nb.line);
        if (mode === "managed") {
          for (const req of RESOURCES[type]?.required ?? []) {
            if (!b.attrs.some((a) => a.name === req)) fail("Missing required argument", `The argument "${req}" is required, but no definition was found.`, b.line);
          }
        }
        const dependsOn = b.attrs.find((a) => a.name === "depends_on");
        const explicit: string[] = [];
        if (dependsOn) {
          if (dependsOn.expr.kind !== "list") fail("Invalid depends_on", "The depends_on argument takes a list of references.", dependsOn.line);
          for (const item of dependsOn.expr.items) {
            const addr = item.kind === "ref" ? refAddress(item.parts) : null;
            if (!addr) fail("Invalid depends_on reference", "References in depends_on must be to a whole object, without further attribute access.", item.line);
            explicit.push(addr);
          }
        }
        resources.push({ address, type, name, mode, block: b, deps: [], explicit, lifecycle: mode === "managed" ? readLifecycle(b) : { cbd: false, preventDestroy: false, ignore: [] }, order: resources.length });
        break;
      }
      case "output": {
        const v = b.attrs.find((a) => a.name === "value");
        if (!v) fail("Missing required argument", 'The argument "value" is required, but no definition was found.', b.line);
        outputs.push({ name: b.labels[0] ?? "", expr: v.expr, line: b.line });
        break;
      }
      case "moved": {
        const from = b.attrs.find((a) => a.name === "from");
        const to = b.attrs.find((a) => a.name === "to");
        if (!from || !to) fail("Missing required argument", "A moved block needs both from and to.", b.line);
        moved.push({ from: addressOf(from.expr, "from address"), to: addressOf(to.expr, "to address"), line: b.line });
        break;
      }
      case "import": {
        const to = b.attrs.find((a) => a.name === "to");
        const id = b.attrs.find((a) => a.name === "id");
        if (!to || !id) fail("Missing required argument", "An import block needs both to and id.", b.line);
        const idValue = literal(id.expr);
        if (typeof idValue !== "string") fail("Invalid import id argument", "The import ID must be a known string.", id.line);
        imports.push({ to: addressOf(to.expr, "import target"), id: idValue, line: b.line });
        break;
      }
      case "removed": {
        const from = b.attrs.find((a) => a.name === "from");
        if (!from) fail("Missing required argument", 'The argument "from" is required, but no definition was found.', b.line);
        let destroy = true;
        for (const lc of b.blocks.filter((x) => x.type === "lifecycle")) {
          const d = lc.attrs.find((a) => a.name === "destroy");
          const v = literal(d?.expr);
          if (typeof v === "boolean") destroy = v;
        }
        removed.push({ from: addressOf(from.expr, "from address"), destroy, line: b.line });
        break;
      }
      default:
        fail("Unsupported block type", `Blocks of type "${b.type}" are not expected here.`, b.line);
    }
  }

  const byAddress = new Map(resources.map((r) => [r.address, r]));
  const localDeps = (name: string, trail: Set<string>): string[] => {
    if (trail.has(name)) fail("Cycle", `Cycle: local.${name}`, 0);
    const e = locals.get(name);
    if (!e) return [];
    return refsOf(e).flatMap((parts) => depsOfRef(parts, e.line, new Set([...trail, name])));
  };
  const depsOfRef = (parts: readonly string[], line: number, trail: Set<string>): string[] => {
    const root = parts[0] ?? "";
    if (root === "var") {
      if (!variables.has(parts[1] ?? "")) fail("Reference to undeclared input variable", `An input variable with the name "${parts[1] ?? ""}" has not been declared.`, line);
      return [];
    }
    if (root === "local") {
      if (!locals.has(parts[1] ?? "")) fail("Reference to undeclared local value", `A local value with the name "${parts[1] ?? ""}" has not been declared.`, line);
      return localDeps(parts[1] ?? "", trail);
    }
    if (["path", "terraform", "count", "each", "self", "module"].includes(root)) fail("Unsupported reference", `References to ${root} are not supported here.`, line);
    const addr = refAddress(parts);
    if (!addr) fail("Invalid reference", "A reference to a resource type must be followed by at least one attribute access, specifying the resource name.", line);
    const target = byAddress.get(addr);
    if (!target) {
      if (root === "data") fail("Reference to undeclared resource", `A data resource "${parts[1] ?? ""}" "${parts[2] ?? ""}" has not been declared in the root module.`, line);
      fail("Reference to undeclared resource", `A managed resource "${parts[0] ?? ""}" "${parts[1] ?? ""}" has not been declared in the root module.`, line);
    }
    const attr = parts[root === "data" ? 3 : 2];
    if (attr !== undefined) {
      const schema = target.mode === "data" ? DATA[target.type] : RESOURCES[target.type];
      const known = new Set([...(schema?.args ?? []), ...(schema?.computed ?? []), ...(schema?.blocks ?? [])]);
      if (!known.has(attr)) fail("Unsupported attribute", `This object has no argument, nested block, or exported attribute named "${attr}".`, line);
    }
    return [addr];
  };

  const withDeps = resources.map((r) => {
    const deps = new Set<string>(r.explicit);
    for (const e of r.explicit) if (!byAddress.has(e)) fail("Reference to undeclared resource", `A resource "${e}" has not been declared in the root module.`, r.block.line);
    const walk = (b: Block): void => {
      for (const a of b.attrs) {
        if (a.name === "depends_on") continue;
        for (const parts of refsOf(a.expr)) for (const d of depsOfRef(parts, a.line, new Set())) deps.add(d);
      }
      for (const nb of b.blocks) if (nb.type !== "lifecycle") walk(nb);
    };
    walk(r.block);
    deps.delete(r.address);
    return { ...r, deps: [...deps] };
  });
  for (const o of outputs) for (const parts of refsOf(o.expr)) depsOfRef(parts, o.line, new Set());
  return { resources: withDeps, outputs, moved, imports, removed, locals, variables };
}

function topo(resources: readonly ResourceConfig[]): ResourceConfig[] {
  const byAddress = new Map(resources.map((r) => [r.address, r]));
  const out: ResourceConfig[] = [];
  const state = new Map<string, 1 | 2>();
  const visit = (r: ResourceConfig, path: string[]): void => {
    const s = state.get(r.address);
    if (s === 2) return;
    if (s === 1) {
      const from = path.indexOf(r.address);
      fail("Cycle", `Cycle: ${[...path.slice(from), r.address].join(", ")}`, r.block.line, path.slice(from));
    }
    state.set(r.address, 1);
    for (const d of r.deps) {
      const dep = byAddress.get(d);
      if (dep) visit(dep, [...path, r.address]);
    }
    state.set(r.address, 2);
    out.push(r);
  };
  for (const r of resources) visit(r, []);
  return out;
}

type Scope = (parts: readonly string[], line: number) => Value;

function dig(v: Value, path: readonly string[]): Value {
  let cur: Value = v;
  for (const p of path) {
    if (cur instanceof Unknown) return UNKNOWN;
    if (Array.isArray(cur)) cur = (cur as Value[])[Number(p)] ?? null;
    else if (isMap(cur)) cur = cur[p] ?? null;
    else return null;
  }
  return cur;
}

function evaluate(expr: Expr, scope: Scope): Value {
  switch (expr.kind) {
    case "lit":
      return expr.value;
    case "ref":
      return scope(expr.parts, expr.line);
    case "tmpl": {
      let out = "";
      for (const p of expr.parts) {
        if (typeof p === "string") {
          out += p;
          continue;
        }
        const v = evaluate(p, scope);
        if (v instanceof Unknown) return UNKNOWN;
        if (v === null || typeof v === "object") fail("Invalid template interpolation value", "Cannot include a value of this type in a string template.", expr.line);
        out += String(v);
      }
      return out;
    }
    case "list":
      return expr.items.map((i) => evaluate(i, scope));
    case "map": {
      const out: Record<string, Value> = {};
      for (const [k, e] of expr.entries) out[k] = evaluate(e, scope);
      return out;
    }
  }
}

function evaluateBlock(b: Block, scope: Scope): Record<string, Value> {
  const out: Record<string, Value> = {};
  for (const a of b.attrs) if (a.name !== "depends_on") out[a.name] = evaluate(a.expr, scope);
  const groups = new Map<string, Value[]>();
  for (const nb of b.blocks) {
    if (nb.type === "lifecycle") continue;
    const list = groups.get(nb.type) ?? [];
    list.push(evaluateBlock(nb, scope));
    groups.set(nb.type, list);
  }
  for (const [k, list] of groups) out[k] = list;
  return out;
}

function makeScope(config: Config, values: ReadonlyMap<string, Attrs>): Scope {
  const scope: Scope = (parts, line) => {
    const root = parts[0] ?? "";
    if (root === "var") return dig(config.variables.get(parts[1] ?? "") ?? null, parts.slice(2));
    if (root === "local") {
      const e = config.locals.get(parts[1] ?? "");
      return e ? dig(evaluate(e, scope), parts.slice(2)) : null;
    }
    const addr = refAddress(parts);
    if (!addr) fail("Invalid reference", "A reference to a resource type must be followed by at least one attribute access.", line);
    const v = values.get(addr);
    if (!v) return UNKNOWN;
    return dig(v as Value, parts.slice(root === "data" ? 3 : 2));
  };
  return scope;
}

function readData(type: string, args: Attrs, world: World, line: number): Attrs {
  if (type === "aws_vpc") {
    const match = world.objects.filter((o) => {
      if (o.type !== "aws_vpc") return false;
      if (typeof args.id === "string" && o.id !== args.id) return false;
      if (typeof args.default === "boolean" && (o.attrs.default ?? false) !== args.default) return false;
      if (typeof args.cidr_block === "string" && o.attrs.cidr_block !== args.cidr_block) return false;
      if (isMap(args.tags)) {
        const tags = isMap(o.attrs.tags) ? o.attrs.tags : {};
        for (const [k, v] of Object.entries(args.tags)) if (tags[k] !== v) return false;
      }
      return true;
    });
    const found = match[0];
    if (match.length !== 1 || !found) fail(match.length ? "multiple EC2 VPCs matched" : "no matching EC2 VPC found", "", line);
    return { ...args, ...found.attrs, id: found.id };
  }
  const json = policyJson(args);
  return { ...args, json, id: hex(json, 10) };
}

function schemaAttrs(type: string): string[] {
  const s = RESOURCES[type];
  return s ? [...s.args, ...(s.blocks ?? [])] : [];
}

function shown(v: Value | undefined): boolean {
  if (v === undefined || v === null) return false;
  if (isMap(v) && Object.keys(v).length === 0) return false;
  return true;
}

export function driftOf(prior: Attrs, real: Attrs, type: string): AttrChange[] {
  const out: AttrChange[] = [];
  const s = RESOURCES[type];
  const keys = [...schemaAttrs(type), ...(s?.computed ?? [])];
  for (const k of keys) {
    if (!equal(prior[k], real[k])) out.push({ name: k, op: "~", before: prior[k] ?? null, after: real[k] ?? null, sensitive: s?.sensitive?.includes(k) });
  }
  return out;
}

export interface Inputs {
  readonly text: string;
  readonly state: State;
  readonly world: World;
}

interface Planned {
  readonly plan: Plan;
  readonly config: Config | null;
  readonly prior: ReadonlyMap<string, StateObject>;
  readonly cbd: ReadonlySet<string>;
  readonly args: ReadonlyMap<string, Attrs>;
}

function failedPlan(diag: Diag): Plan {
  return { errors: [diag], drift: [], changes: [], steps: [], moves: [], outputs: [], add: 0, change: 0, destroy: 0, imports: 0, lines: {} };
}

function run(inputs: Inputs): Planned {
  const { state, world } = inputs;
  const args = new Map<string, Attrs>();
  let config: Config;
  try {
    config = buildConfig(inputs.text);
  } catch (e) {
    if (e instanceof PlanError) return { plan: failedPlan(e.diag), config: null, prior: new Map(), cbd: new Set(), args };
    throw e;
  }
  try {
    return planWith(config, state, world, args);
  } catch (e) {
    if (e instanceof PlanError) return { plan: failedPlan(e.diag), config, prior: new Map(), cbd: new Set(), args };
    throw e;
  }
}

function matchState(config: Config, state: State): { prior: Map<string, StateObject>; previous: Map<string, string> } {
  const prior = new Map<string, StateObject>();
  const previous = new Map<string, string>();
  for (const o of state.resources) if (o.mode === "managed") prior.set(o.address, o);
  for (const m of config.moved) {
    const obj = prior.get(m.from);
    if (!obj || prior.has(m.to)) continue;
    const [type = "", name = ""] = m.to.split(".");
    if (type !== obj.type) fail("Resource type mismatch", `This statement declares a move from an object of type ${obj.type} to an object of type ${type}.`, m.line);
    prior.delete(m.from);
    prior.set(m.to, { ...obj, address: m.to, name });
    previous.set(m.to, previous.get(m.from) ?? m.from);
  }
  return { prior, previous };
}

function planWith(config: Config, state: State, world: World, argsOf: Map<string, Attrs>): Planned {
  const configured = new Map(config.resources.map((r) => [r.address, r]));
  const { prior, previous } = matchState(config, state);
  const blocked: Diag[] = [];

  const drift: Drift[] = [];
  const refreshed = new Map<string, StateObject>();
  for (const [addr, obj] of prior) {
    const real = world.objects.find((o) => o.type === obj.type && o.id === obj.id);
    if (!real) {
      drift.push({ address: addr, kind: "deleted", attrs: [], hidden: 0 });
      continue;
    }
    const diff = driftOf(obj.attrs, real.attrs, obj.type);
    if (diff.length) drift.push({ address: addr, kind: "changed", attrs: diff, hidden: Object.keys(real.attrs).length - diff.length });
    refreshed.set(addr, { ...obj, attrs: real.attrs });
  }

  const cbd = new Set<string>();
  const markCbd = (addr: string): void => {
    const r = configured.get(addr);
    if (!r || cbd.has(addr)) return;
    cbd.add(addr);
    for (const d of r.deps) markCbd(d);
  };
  for (const r of config.resources) if (r.lifecycle.cbd) markCbd(r.address);

  const values = new Map<string, Attrs>();
  const scope = makeScope(config, values);
  const changes: Change[] = [];
  const pending = new Set<string>();
  const ordered = topo(config.resources);

  for (const r of ordered) {
    const line = r.block.line;
    const endLine = r.block.endLine;
    const args = evaluateBlock(r.block, scope);
    argsOf.set(r.address, args);
    if (r.mode === "data") {
      const deferred = hasUnknown(args) ? "config" : r.explicit.some((d) => pending.has(d)) ? "depends" : "";
      if (deferred) {
        const schema = DATA[r.type];
        const attrs: AttrChange[] = [];
        for (const [k, v] of Object.entries(args)) if (shown(v)) attrs.push({ name: k, op: "+", after: v });
        for (const k of schema?.computed ?? []) if (!(k in args)) attrs.push({ name: k, op: "+", after: UNKNOWN });
        values.set(r.address, Object.fromEntries([...Object.entries(args), ...(schema?.computed ?? []).map((k) => [k, UNKNOWN] as const)]));
        changes.push({
          address: r.address, type: r.type, mode: "data", action: "read", cbd: false,
          reason: deferred === "config" ? "(config refers to values not yet known)" : "(depends on a resource or a module with changes pending)",
          attrs, hidden: 0, previous: "", importing: "", line, endLine, order: r.order,
        });
        pending.add(r.address);
      } else {
        values.set(r.address, readData(r.type, args, world, line));
      }
      continue;
    }

    const schema = RESOURCES[r.type];
    if (!schema) continue;
    let before = refreshed.get(r.address);
    let importing = "";
    const imp = config.imports.find((i) => i.to === r.address);
    if (!before && !prior.has(r.address) && imp) {
      const real = world.objects.find((o) => o.type === r.type && o.id === imp.id);
      if (!real) {
        fail(
          "Cannot import non-existent remote object",
          `While attempting to import an existing object to "${r.address}", the provider detected that no object exists with the given id. Only pre-existing objects can be imported; check that the id is correct and that it is associated with the provider's configured region or endpoint, or use "terraform apply" to create a new remote object for this resource.`,
          imp.line,
        );
      }
      if (state.resources.some((o) => o.mode === "managed" && o.id === real.id && o.type === real.type)) {
        fail("Resource already managed by Terraform", `Terraform is already managing a remote object for ${r.address}. To import to this address you must first remove the existing object from the state.`, imp.line);
      }
      before = { address: r.address, type: r.type, name: r.name, mode: "managed", id: real.id, attrs: real.attrs, deps: [], cbd: false };
      importing = imp.id;
    }
    const keys = schemaAttrs(r.type);
    const ignored = (k: string): boolean => r.lifecycle.ignore === "all" || r.lifecycle.ignore.includes(k);
    const prev = previous.get(r.address) ?? "";

    if (!before) {
      const planned: Record<string, Value> = {};
      const attrs: AttrChange[] = [];
      for (const k of keys) {
        const v = k in args ? (args[k] ?? null) : schema.optionalComputed.includes(k) ? UNKNOWN : (schema.defaults?.[k] ?? null);
        planned[k] = v;
        if (k in args ? shown(v) : v instanceof Unknown) attrs.push({ name: k, op: "+", after: v, sensitive: schema.sensitive?.includes(k) });
      }
      for (const k of schema.computed) {
        planned[k] = UNKNOWN;
        attrs.push({ name: k, op: "+", after: UNKNOWN });
      }
      attrs.sort((a, b) => a.name.localeCompare(b.name));
      values.set(r.address, planned);
      pending.add(r.address);
      changes.push({ address: r.address, type: r.type, mode: "managed", action: "create", cbd: cbd.has(r.address), reason: "", attrs, hidden: 0, previous: "", importing: "", line, endLine, order: r.order });
      continue;
    }

    const was: StateObject = before;
    const effective: Record<string, Value> = {};
    for (const k of keys) {
      let v: Value;
      if (k in args) v = args[k] ?? null;
      else if (schema.optionalComputed.includes(k)) v = was.attrs[k] ?? null;
      else v = schema.defaults?.[k] ?? null;
      if (ignored(k)) v = was.attrs[k] ?? null;
      effective[k] = v;
    }
    const diffs = keys.filter((k) => !equal(effective[k], was.attrs[k]));
    const forces = diffs.filter((k) => schema.forceNew.includes(k));
    let action: Action = "noop";
    const attrs: AttrChange[] = [];
    const planned: Record<string, Value> = { ...before.attrs, ...effective };
    if (forces.length) {
      action = "replace";
      for (const k of keys) {
        if (!(k in args) && schema.optionalComputed.includes(k) && !ignored(k)) planned[k] = UNKNOWN;
      }
      for (const k of schema.computed) planned[k] = UNKNOWN;
      for (const k of keys) {
        if (diffs.includes(k) || planned[k] instanceof Unknown) {
          attrs.push({ name: k, op: "~", before: before.attrs[k] ?? null, after: planned[k] ?? null, forces: forces.includes(k), sensitive: schema.sensitive?.includes(k) });
        }
      }
      for (const k of schema.computed) attrs.push({ name: k, op: "~", before: before.attrs[k] ?? null, after: UNKNOWN });
    } else if (diffs.length) {
      action = "update";
      for (const k of diffs) attrs.push({ name: k, op: shown(before.attrs[k]) ? (shown(effective[k]) ? "~" : "-") : "+", before: before.attrs[k] ?? null, after: effective[k] ?? null, sensitive: schema.sensitive?.includes(k) });
    }
    attrs.sort((a, b) => a.name.localeCompare(b.name));
    const stopped = action === "replace" && r.lifecycle.preventDestroy;
    if (stopped) {
      blocked.push({
        summary: "Instance cannot be destroyed",
        detail: `Resource ${r.address} has lifecycle.prevent_destroy set, but the plan calls for this resource to be destroyed. To avoid this error and continue with the plan, either disable lifecycle.prevent_destroy or reduce the scope of the plan using the -target option.`,
        line,
      });
    }
    values.set(r.address, planned);
    if (action !== "noop") pending.add(r.address);
    const total = Object.entries(before.attrs).filter(([, v]) => shown(v)).length;
    const shownNames = new Set(attrs.map((a) => a.name));
    const hidden = Object.entries(before.attrs).filter(([k, v]) => shown(v) && !shownNames.has(k)).length;
    changes.push({
      address: r.address, type: r.type, mode: "managed", action, cbd: cbd.has(r.address), reason: "",
      attrs, hidden: action === "noop" ? total : hidden, previous: prev, importing, line, endLine, order: r.order, blocked: stopped,
    });
  }

  for (const [addr, obj] of prior) {
    if (configured.has(addr)) continue;
    const rm = config.removed.find((x) => x.from === addr);
    const prev = previous.get(addr) ?? "";
    const exists = refreshed.has(addr);
    if (!exists) continue;
    const order = config.resources.length + [...prior.keys()].indexOf(addr);
    if (rm && !rm.destroy) {
      changes.push({ address: addr, type: obj.type, mode: "managed", action: "forget", cbd: false, reason: "(destroy = false is set in the configuration)", attrs: [], hidden: 0, previous: "", importing: "", line: rm.line, endLine: rm.line, order });
      continue;
    }
    const reason = prev ? `(because ${prev} was moved to ${addr}, which is not in configuration)` : rm ? "" : `(because ${addr} is not in configuration)`;
    changes.push({
      address: addr, type: obj.type, mode: "managed", action: "delete", cbd: false, reason,
      attrs: [{ name: "id", op: "-", before: obj.id, after: null }],
      hidden: Object.values(obj.attrs).filter(shown).length - 1, previous: "", importing: "", line: rm?.line ?? 0, endLine: rm?.line ?? 0, order,
    });
  }

  const relevant = new Set<string>();
  for (const c of changes) {
    if (c.action === "noop") continue;
    relevant.add(c.address);
    for (const d of configured.get(c.address)?.deps ?? []) relevant.add(d);
  }
  const shownDrift = drift.filter((d) => d.kind === "deleted" || relevant.has(d.address));

  const outputs: OutputChange[] = [];
  for (const o of config.outputs) {
    const after = evaluate(o.expr, scope);
    const had = o.name in state.outputs;
    const before = state.outputs[o.name];
    if (!had) outputs.push({ name: o.name, op: "+", after });
    else if (!equal(before, after)) outputs.push({ name: o.name, op: "~", before, after });
  }
  for (const name of Object.keys(state.outputs)) {
    if (!config.outputs.some((o) => o.name === name)) outputs.push({ name, op: "-", before: state.outputs[name] });
  }

  const steps = order(changes, configured, prior);
  const add = changes.filter((c) => c.action === "create" || c.action === "replace").length;
  const lines: Record<string, [number, number]> = {};
  for (const r of config.resources) lines[r.address] = [r.block.line, r.block.endLine];
  const plan: Plan = {
    errors: blocked,
    drift: shownDrift,
    changes,
    steps,
    moves: changes.filter((c) => c.previous && c.action === "noop"),
    outputs,
    add,
    change: changes.filter((c) => c.action === "update").length,
    destroy: changes.filter((c) => c.action === "delete" || c.action === "replace").length,
    imports: changes.filter((c) => c.importing).length,
    lines,
  };
  return { plan, config, prior: refreshed, cbd, args: argsOf };
}

interface Node {
  readonly key: string;
  readonly kind: StepKind;
  readonly change: Change;
}

function order(changes: readonly Change[], configured: ReadonlyMap<string, ResourceConfig>, prior: ReadonlyMap<string, StateObject>): Step[] {
  const nodes: Node[] = [];
  const applyNode = new Map<string, string>();
  const destroyNode = new Map<string, string>();
  for (const c of changes) {
    const a = c.address;
    switch (c.action) {
      case "create":
        nodes.push({ key: `c:${a}`, kind: "create", change: c });
        applyNode.set(a, `c:${a}`);
        break;
      case "update":
        nodes.push({ key: `u:${a}`, kind: "update", change: c });
        applyNode.set(a, `u:${a}`);
        break;
      case "read":
        nodes.push({ key: `r:${a}`, kind: "read", change: c });
        applyNode.set(a, `r:${a}`);
        break;
      case "delete":
        nodes.push({ key: `d:${a}`, kind: "destroy", change: c });
        destroyNode.set(a, `d:${a}`);
        break;
      case "forget":
        nodes.push({ key: `f:${a}`, kind: "forget", change: c });
        break;
      case "replace":
        if (c.cbd) {
          nodes.push({ key: `c:${a}`, kind: "create", change: c });
          nodes.push({ key: `d:${a}`, kind: "deposed", change: c });
        } else {
          nodes.push({ key: `d:${a}`, kind: "destroy", change: c });
          nodes.push({ key: `c:${a}`, kind: "replacement", change: c });
        }
        applyNode.set(a, `c:${a}`);
        destroyNode.set(a, `d:${a}`);
        break;
      default:
        if (c.importing) {
          nodes.push({ key: `i:${a}`, kind: "import", change: c });
          applyNode.set(a, `i:${a}`);
        }
        break;
    }
  }
  const edges = new Map<string, Set<string>>();
  const edge = (from: string | undefined, to: string | undefined): void => {
    if (!from || !to || from === to) return;
    const set = edges.get(to) ?? new Set<string>();
    set.add(from);
    edges.set(to, set);
  };
  const byAddress = new Map(changes.map((c) => [c.address, c]));
  for (const c of changes) {
    const a = c.address;
    if (c.action === "replace") {
      if (c.cbd) edge(`c:${a}`, `d:${a}`);
      else edge(`d:${a}`, `c:${a}`);
    }
    const deps = configured.get(a)?.deps ?? [];
    for (const d of deps) {
      edge(applyNode.get(d), applyNode.get(a));
      const dc = byAddress.get(d);
      if (dc?.action === "replace" && dc.cbd) edge(applyNode.get(a), destroyNode.get(d));
    }
    const stateDeps = prior.get(a)?.deps ?? [];
    for (const d of stateDeps) {
      const dc = byAddress.get(d);
      if (!dc) continue;
      if (destroyNode.has(a) && !(c.action === "replace" && c.cbd)) edge(destroyNode.get(a), destroyNode.get(d));
      if (dc.action === "delete") edge(applyNode.get(a), destroyNode.get(d));
    }
  }
  const level = new Map<string, number>();
  const depth = (key: string, trail: Set<string>): number => {
    const known = level.get(key);
    if (known !== undefined) return known;
    if (trail.has(key)) return 0;
    const next = new Set(trail).add(key);
    let lv = 0;
    for (const from of edges.get(key) ?? []) lv = Math.max(lv, depth(from, next) + 1);
    level.set(key, lv);
    return lv;
  };
  for (const n of nodes) depth(n.key, new Set());
  return nodes
    .map((n, i) => ({ n, i, lv: level.get(n.key) ?? 0 }))
    .sort((x, y) => x.lv - y.lv || x.n.change.order - y.n.change.order || x.i - y.i)
    .map(({ n, lv }) => ({ key: n.key, after: [...(edges.get(n.key) ?? [])], kind: n.kind, change: n.change }));
}

export function plan(inputs: Inputs): Plan {
  return run(inputs).plan;
}

export interface BlockInfo {
  readonly address: string;
  readonly type: string;
  readonly name: string;
  readonly mode: "managed" | "data";
  readonly deps: readonly string[];
  readonly line: number;
  readonly endLine: number;
  readonly args: Attrs;
  readonly stateAddress: string;
  readonly importId: string;
}

export interface Inspection {
  readonly plan: Plan;
  readonly blocks: readonly BlockInfo[] | null;
  readonly removed: readonly string[];
}

export function inspect(inputs: Inputs): Inspection {
  const { plan: p, config, args } = run(inputs);
  if (!config) return { plan: p, blocks: null, removed: [] };
  let previous = new Map<string, string>();
  try {
    previous = matchState(config, inputs.state).previous;
  } catch (e) {
    if (!(e instanceof PlanError)) throw e;
  }
  const taken = new Set(previous.values());
  const held = new Set(inputs.state.resources.map((o) => o.address));
  const blind = makeScope(config, new Map());
  const argsFor = (r: ResourceConfig): Attrs => {
    const known = args.get(r.address);
    if (known) return known;
    try {
      return evaluateBlock(r.block, blind);
    } catch (e) {
      if (e instanceof PlanError) return {};
      throw e;
    }
  };
  const blocks = config.resources.map((r) => ({
    address: r.address, type: r.type, name: r.name, mode: r.mode, deps: r.deps, line: r.block.line, endLine: r.block.endLine,
    args: argsFor(r),
    stateAddress: previous.get(r.address) ?? (held.has(r.address) && !taken.has(r.address) ? r.address : ""),
    importId: config.imports.find((i) => i.to === r.address)?.id ?? "",
  }));
  return { plan: p, blocks, removed: config.removed.map((r) => r.from) };
}

interface Failure {
  readonly address: string;
  readonly summary: string;
}

export interface Applied {
  readonly state: State;
  readonly world: World;
  readonly message: string;
  readonly failed: readonly Failure[];
  readonly skipped: readonly string[];
}

export function apply(inputs: Inputs): Applied | null {
  const { plan: p, config, prior, cbd } = run(inputs);
  if (p.errors.length || !config) return null;
  const { state } = inputs;
  let objects = [...inputs.world.objects];
  let generation = inputs.world.generation;
  const values = new Map<string, Attrs>();
  const scope = makeScope(config, values);
  const next: StateObject[] = [];
  const byAddress = new Map(p.changes.map((c) => [c.address, c]));
  const failed: Failure[] = [];
  const skipped: string[] = [];
  const stopped = new Set<string>();
  const keep = (address: string): void => {
    const old = prior.get(address);
    stopped.add(address);
    if (!old) return;
    values.set(address, old.attrs);
    next.push(old);
  };

  for (const r of topo(config.resources)) {
    if (r.deps.some((d) => stopped.has(d))) {
      skipped.push(r.address);
      keep(r.address);
      continue;
    }
    let args: Record<string, Value>;
    let result: Attrs = {};
    try {
      args = evaluateBlock(r.block, scope);
      if (r.mode === "data") result = readData(r.type, args, { objects, generation }, r.block.line);
    } catch (e) {
      if (!(e instanceof PlanError)) throw e;
      failed.push({ address: r.address, summary: e.diag.summary });
      keep(r.address);
      continue;
    }
    if (r.mode === "data") {
      values.set(r.address, result);
      next.push({ address: r.address, type: r.type, name: r.name, mode: "data", id: String(result.id ?? ""), attrs: result, deps: r.deps, cbd: false });
      continue;
    }
    const schema = RESOURCES[r.type];
    if (!schema) continue;
    const c = byAddress.get(r.address);
    const keys = schemaAttrs(r.type);
    let before = prior.get(r.address);
    if (!before && c?.importing) {
      const real = objects.find((o) => o.type === r.type && o.id === c.importing);
      if (real) before = { address: r.address, type: r.type, name: r.name, mode: "managed", id: real.id, attrs: real.attrs, deps: [], cbd: false };
    }
    const ignored = (k: string): boolean => r.lifecycle.ignore === "all" || r.lifecycle.ignore.includes(k);
    let attrs: Record<string, Value>;
    let id: string;
    if (!before || c?.action === "replace") {
      generation += 1;
      const base: Record<string, Value> = {};
      for (const k of keys) base[k] = k in args ? (args[k] ?? null) : (schema.defaults?.[k] ?? null);
      const made = schema.create(args, `${r.address}#${generation}`);
      attrs = { ...base, ...made };
      for (const k of keys) if (!(k in args) && k in made) attrs[k] = made[k] ?? null;
      id = String(made.id ?? "");
      const old = before?.id;
      const without = old === undefined ? objects : objects.filter((o) => !(o.type === r.type && o.id === old));
      const taken = (c?.cbd ? objects : without).some((o) => o.type === r.type && o.id === id);
      if (taken) {
        failed.push({ address: r.address, summary: `creating ${r.type} (${id}): already exists` });
        if (c?.cbd) keep(r.address);
        else {
          objects = without;
          stopped.add(r.address);
        }
        continue;
      }
      objects = [...without];
      objects.push({ id, type: r.type, attrs });
    } else {
      attrs = { ...before.attrs };
      for (const k of keys) {
        if (ignored(k)) continue;
        if (k in args) attrs[k] = args[k] ?? null;
        else if (!schema.optionalComputed.includes(k)) attrs[k] = schema.defaults?.[k] ?? null;
      }
      id = before.id;
      objects = objects.map((o) => (o.type === r.type && o.id === id ? { ...o, attrs } : o));
    }
    values.set(r.address, attrs);
    next.push({ address: r.address, type: r.type, name: r.name, mode: "managed", id, attrs, deps: r.deps, cbd: cbd.has(r.address) });
  }

  for (const c of p.changes) {
    if (c.action !== "delete") continue;
    const obj = prior.get(c.address);
    const waits = p.steps.find((x) => x.key === `d:${c.address}`)?.after ?? [];
    if (obj && waits.some((key) => stopped.has(key.slice(2)))) {
      skipped.push(c.address);
      next.push(obj);
      continue;
    }
    if (obj) objects = objects.filter((o) => !(o.type === obj.type && o.id === obj.id));
  }

  const outputs: Record<string, Value> = {};
  for (const o of config.outputs) {
    const v = evaluate(o.expr, scope);
    if (!hasUnknown(v)) outputs[o.name] = v;
  }

  const imported = p.imports ? `${p.imports} imported, ` : "";
  const message = failed.length ? `Error: ${failed[0]?.summary ?? ""}` : `Apply complete! Resources: ${imported}${p.add} added, ${p.change} changed, ${p.destroy} destroyed.`;
  const same = state.serial > 0 && JSON.stringify([next, outputs]) === JSON.stringify([state.resources, state.outputs]);
  const lineage = state.lineage || `${hex(`lineage${generation}`, 8)}-${hex(`l2${generation}`, 4)}-${hex(`l3${generation}`, 4)}`;
  return {
    state: same ? state : { serial: state.serial + 1, lineage, resources: next, outputs },
    world: { objects, generation },
    message,
    failed,
    skipped,
  };
}

export function refreshOnly(state: State, world: World): { state: State; changed: number } {
  let changed = 0;
  const resources: StateObject[] = [];
  for (const o of state.resources) {
    if (o.mode === "data") {
      resources.push(o);
      continue;
    }
    const real = world.objects.find((x) => x.type === o.type && x.id === o.id);
    if (!real) {
      changed++;
      continue;
    }
    if (driftOf(o.attrs, real.attrs, o.type).length) changed++;
    resources.push({ ...o, attrs: real.attrs });
  }
  return { state: changed ? { ...state, serial: state.serial + 1, resources } : state, changed };
}

export function managedBy(state: State, obj: RealObject): string {
  return state.resources.find((o) => o.mode === "managed" && o.type === obj.type && o.id === obj.id)?.address ?? "";
}
