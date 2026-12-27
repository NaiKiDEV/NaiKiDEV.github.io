import { driftOf, inspect, type Action, type AttrChange, type BlockInfo, type Change, type Inspection, type Plan, type State, type StateObject, type World } from "./model.ts";
import { DATA, RESOURCES, hasUnknown, isMap, type Attrs, type Value } from "./provider.ts";

type Level = "none" | "value" | "unknown" | "secret";
type Tone = "plain" | "new" | "next" | "forces" | "past" | "drift" | "recorded";
type Look = "solid" | "slot" | "free" | "doomed" | "stale";
export type Join = "none" | "same" | "change" | "moved" | "import" | "stale";
export type Bind = "none" | "same" | "drift" | "read" | "forget";

export interface Mark {
  readonly name: string;
  readonly level: Level;
  readonly tone: Tone;
}

export interface Cell {
  readonly look: Look;
  readonly object: string;
  readonly head: string;
  readonly body: string;
  readonly tag: string;
  readonly marks: readonly Mark[];
  readonly face: string;
  readonly sig: string;
}

interface Values {
  readonly config: Attrs | null;
  readonly state: Attrs | null;
  readonly real: Attrs | null;
}

export interface Row {
  readonly key: string;
  readonly band: number;
  readonly address: string;
  readonly type: string;
  readonly mode: "managed" | "data";
  readonly object: string;
  readonly action: Action | "none";
  readonly blocked: boolean;
  readonly change: Change | null;
  readonly drift: readonly AttrChange[];
  readonly lost: boolean;
  readonly deps: readonly string[];
  readonly configured: boolean;
  readonly config: Cell | null;
  readonly state: Cell | null;
  readonly real: Cell | null;
  readonly join: Join;
  readonly bind: Bind;
  readonly lines: readonly [number, number] | null;
  readonly values: Values;
}

export interface Stack {
  readonly name: string;
  readonly text: string;
  readonly state: State;
}

export interface Comparison {
  readonly rows: readonly Row[];
  readonly plan: Plan;
  readonly inspection: Inspection;
  readonly stale: boolean;
}

const names = new Map<string, readonly string[]>();

export function attributes(type: string, mode: "managed" | "data"): readonly string[] {
  const key = `${mode}:${type}`;
  const known = names.get(key);
  if (known) return known;
  const s = mode === "data" ? DATA[type] : RESOURCES[type];
  const list = s ? [...new Set([...s.args, ...(s.blocks ?? []), ...s.computed])] : [];
  names.set(key, list);
  return list;
}

export function objectKey(type: string, id: string): string {
  return `${type}:${id}`;
}

function levelOf(v: Value | undefined, secret: boolean): Level {
  if (v === undefined || v === null) return "none";
  if (hasUnknown(v)) return "unknown";
  if (isMap(v) && Object.keys(v).length === 0) return "none";
  return secret ? "secret" : "value";
}

export function cell(look: Look, object: string, head: string, body: string, tag: string, marks: readonly Mark[]): Cell {
  const face = `${look}|${object}|${head}|${body}|${tag}`;
  return { look, object, head, body, tag, marks, face, sig: `${face}|${marks.map((m) => `${m.level}${m.tone}`).join()}` };
}

export function slot(body: string, object = ""): Cell {
  return cell("slot", object, "", body, "", []);
}

function marksOf(type: string, mode: "managed" | "data", attrs: Attrs, tone: (name: string, level: Level) => Tone): Mark[] {
  const secret = RESOURCES[type]?.sensitive ?? [];
  return attributes(type, mode).map((name) => {
    const level = levelOf(attrs[name], secret.includes(name));
    return { name, level, tone: tone(name, level) };
  });
}

function configCell(b: BlockInfo, change: Change | null, stale: boolean): Cell {
  const changed = new Map((change?.attrs ?? []).map((a) => [a.name, a]));
  const marks = marksOf(b.type, b.mode, b.args, (name, level) => {
    if (stale || !change || change.action === "noop") return "plain";
    if (level === "none") return "plain";
    if (change.action === "create" || change.action === "read") return "new";
    const a = changed.get(name);
    return a ? (a.forces ? "forces" : "next") : "plain";
  });
  return cell(stale ? "stale" : "solid", "", b.type, b.name, b.mode === "data" ? "data" : "", marks);
}

interface Side {
  readonly state: Cell | null;
  readonly real: Cell | null;
  readonly bind: Bind;
  readonly drift: readonly AttrChange[];
  readonly lost: boolean;
  readonly found: Attrs | null;
}

function held(o: StateObject, change: Change | null, world: World): Side {
  const object = objectKey(o.type, o.id);
  const real = world.objects.find((x) => x.type === o.type && x.id === o.id);
  const drift = real ? driftOf(o.attrs, real.attrs, o.type) : [];
  const drifted = new Set(drift.map((d) => d.name));
  const changing = new Set((change?.attrs ?? []).map((a) => a.name));
  const over = change?.action === "update" || change?.action === "replace";
  const ends = change?.action === "delete";
  const leaves = change?.action === "forget";
  const state = cell(ends ? "doomed" : "solid", object, o.address, o.id, leaves ? "to be forgotten" : "", marksOf(o.type, "managed", o.attrs, (name) => (drifted.has(name) ? "recorded" : over && changing.has(name) ? "past" : "plain")));
  if (!real) return { state, real: slot("deleted outside", object), bind: "none", drift, lost: true, found: null };
  const goes = ends || change?.action === "replace";
  return {
    state,
    real: cell(goes ? "doomed" : "solid", object, o.type, o.id, "", marksOf(o.type, "managed", real.attrs, (name) => (drifted.has(name) ? "drift" : over && changing.has(name) ? "past" : "plain"))),
    bind: leaves ? "forget" : drift.length ? "drift" : "same",
    drift,
    lost: false,
    found: real.attrs,
  };
}

function freeCell(type: string, id: string, attrs: Attrs, tag: string): Cell {
  return cell("free", objectKey(type, id), type, id, tag, marksOf(type, RESOURCES[type] ? "managed" : "data", attrs, () => "plain"));
}

export function toBeMade(type: string): Cell {
  const computed = new Set(RESOURCES[type]?.computed ?? []);
  return cell("slot", "", type, "known after apply", "", attributes(type, "managed").map((name) => ({ name, level: computed.has(name) ? "unknown" : "none", tone: "plain" })));
}

export function compare(stack: Stack, world: World, band: number, elsewhere: ReadonlySet<string>, last: Inspection | null): Comparison {
  const fresh = inspect({ text: stack.text, state: stack.state, world });
  const stale = fresh.blocks === null;
  const blocks = fresh.blocks ?? last?.blocks ?? [];
  const removed = new Set(fresh.blocks ? fresh.removed : (last?.removed ?? []));
  const changes = new Map(fresh.plan.changes.map((c) => [c.address, c]));
  const inState = new Map(stack.state.resources.map((o) => [o.address, o]));
  const rows: Row[] = [];
  const used = new Set<string>();
  const shownObjects = new Set<string>();

  for (const b of blocks) {
    const change = changes.get(b.address) ?? null;
    const o = b.stateAddress ? inState.get(b.stateAddress) : undefined;
    if (o) used.add(o.address);
    const config = configCell(b, change, stale);
    const base = {
      key: `${band}:${b.address}`, band, address: b.address, type: b.type, mode: b.mode, change, deps: b.deps, configured: true, config,
      action: change?.action ?? ("none" as const), blocked: change?.blocked ?? false, lines: stale ? null : ([b.line, b.endLine] as const),
    };
    if (b.mode === "data") {
      const found = o ? world.objects.find((x) => x.type === b.type && x.id === o.id) : undefined;
      const object = found ? objectKey(found.type, found.id) : "";
      const own = found && !elsewhere.has(object);
      if (own) shownObjects.add(object);
      rows.push({
        ...base,
        object,
        drift: [],
        lost: false,
        state: o ? cell("solid", object, o.address, o.id, "", marksOf(b.type, "data", o.attrs, () => "plain")) : slot(change?.action === "read" ? "read during apply" : "not in state"),
        real: found && own ? freeCell(found.type, found.id, found.attrs, "read only") : null,
        values: { config: b.args, state: o?.attrs ?? null, real: found?.attrs ?? null },
        join: stale ? "stale" : o ? "same" : "none",
        bind: found ? "read" : "none",
      });
      continue;
    }
    if (o) {
      const side = held(o, change, world);
      shownObjects.add(objectKey(o.type, o.id));
      const differs = change?.action === "update" || change?.action === "replace";
      const lostState = side.lost && change?.action === "create";
      rows.push({
        ...base,
        object: objectKey(o.type, o.id),
        drift: side.drift,
        lost: side.lost,
        state: side.state,
        real: side.real,
        bind: side.bind,
        values: { config: b.args, state: o.attrs, real: side.found },
        join: stale ? "stale" : b.stateAddress !== b.address ? "moved" : differs || lostState ? "change" : "same",
      });
      continue;
    }
    const imported = b.importId ? world.objects.find((x) => x.type === b.type && x.id === b.importId) : undefined;
    const object = imported ? objectKey(imported.type, imported.id) : "";
    if (imported && change?.importing) {
      shownObjects.add(object);
      const changing = new Set(change.attrs.map((a) => a.name));
      rows.push({
        ...base, object, drift: [], lost: false, state: slot("not in state"),
        real: cell("free", object, imported.type, imported.id, "", marksOf(b.type, "managed", imported.attrs, (name) => (changing.has(name) ? "past" : "plain"))),
        join: "import", bind: "none", values: { config: b.args, state: null, real: imported.attrs },
      });
      continue;
    }
    rows.push({ ...base, object: "", drift: [], lost: false, state: slot("not in state"), real: toBeMade(b.type), join: stale ? "stale" : "none", bind: "none", values: { config: b.args, state: null, real: null } });
  }

  for (const o of stack.state.resources) {
    if (used.has(o.address)) continue;
    const change = changes.get(o.address) ?? null;
    const object = objectKey(o.type, o.id);
    const config = slot(removed.has(o.address) ? "removed block" : "no block");
    const base = {
      key: `${band}:${o.address}`, band, address: o.address, type: o.type, mode: o.mode, change, deps: [], configured: false, config, object,
      action: change?.action ?? ("none" as const), blocked: false, lines: change?.line ? ([change.line, change.endLine] as const) : null,
    };
    if (o.mode === "data") {
      const found = world.objects.find((x) => x.type === o.type && x.id === o.id);
      const own = found && !elsewhere.has(object) && !shownObjects.has(object);
      if (own) shownObjects.add(object);
      rows.push({
        ...base, drift: [], lost: false, join: "none", bind: found ? "read" : "none", values: { config: null, state: o.attrs, real: found?.attrs ?? null },
        state: cell("solid", object, o.address, o.id, "", marksOf(o.type, "data", o.attrs, () => "plain")),
        real: found && own ? freeCell(found.type, found.id, found.attrs, "read only") : null,
      });
      continue;
    }
    const side = held(o, change, world);
    shownObjects.add(object);
    rows.push({ ...base, drift: side.drift, lost: side.lost, state: side.state, real: side.real, bind: side.bind, join: "none", values: { config: null, state: o.attrs, real: side.found } });
  }

  if (band === 0) {
    for (const o of world.objects) {
      const object = objectKey(o.type, o.id);
      if (shownObjects.has(object) || elsewhere.has(object)) continue;
      shownObjects.add(object);
      rows.push({
        key: `${band}:${object}`, band, address: "", type: o.type, mode: "managed", object, action: "none", blocked: false, change: null, drift: [], lost: false, deps: [], configured: false,
        config: null, state: slot("not in state"), real: freeCell(o.type, o.id, o.attrs, ""), join: "none", bind: "none", lines: null, values: { config: null, state: null, real: o.attrs },
      });
    }
  }
  return { rows, plan: fresh.plan, inspection: fresh.blocks ? fresh : (last ?? fresh), stale };
}

export function owned(state: State | null): Set<string> {
  return new Set((state?.resources ?? []).filter((o) => o.mode === "managed").map((o) => objectKey(o.type, o.id)));
}
