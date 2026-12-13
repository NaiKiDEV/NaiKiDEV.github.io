import "./instrument.css";
import type { GutterMark, Instrument, InstrumentHost, Token } from "../kit/types";
import { apply as applyPlan, equal, managedBy, plan, refreshOnly, type AttrChange, type Change, type Plan, type RealObject, type State, type Step, type World } from "./model";
import { editObject, seed, type TerraformPreset } from "./project";
import { RESOURCES, Unknown, isMap, type Attrs, type Value } from "./provider";

const FILE = "main.tf";

const SYMBOL: Record<Change["action"], string> = {
  create: "+",
  update: "~",
  replace: "-/+",
  delete: "-",
  read: "<=",
  noop: "",
  forget: ".",
};

const VERB: Record<Step["kind"], string> = {
  create: "create",
  update: "modify",
  destroy: "destroy",
  read: "read",
  forget: "forget",
  deposed: "destroy",
  replacement: "create",
  import: "import",
};

const TONE: Partial<Record<Change["action"], GutterMark["tone"]>> = {
  create: "hit",
  update: "warn",
  replace: "error",
  delete: "error",
  read: "run",
  forget: "dim",
};

const KEY_ATTRS: Readonly<Record<string, readonly string[]>> = {
  aws_vpc: ["cidr_block", "tags"],
  aws_security_group: ["name", "description", "vpc_id"],
  aws_db_parameter_group: ["name", "family"],
  aws_db_instance: ["identifier", "engine_version", "instance_class", "allocated_storage", "parameter_group_name", "vpc_security_group_ids"],
  aws_s3_bucket: ["bucket", "tags"],
  aws_cloudwatch_log_group: ["name", "retention_in_days"],
  aws_iam_policy: ["name", "arn"],
  aws_iam_policy_document: ["json"],
};

const BLOCK_WORDS = new Set(["resource", "data", "output", "moved", "import", "removed", "provider", "variable", "locals", "terraform", "lifecycle", "parameter", "statement", "principals", "backend", "required_providers"]);

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function fmt(v: Value | undefined, sensitive = false): string {
  if (sensitive && v !== null && v !== undefined && !(v instanceof Unknown)) return "(sensitive value)";
  if (v === undefined || v === null) return "null";
  if (v instanceof Unknown) return "(known after apply)";
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return `[${v.map((x) => fmt(x)).join(", ")}]`;
  if (isMap(v)) {
    const entries = Object.entries(v);
    return entries.length ? `{ ${entries.map(([k, x]) => `${k} = ${fmt(x)}`).join(", ")} }` : "{}";
  }
  return String(v);
}

function attrLine(a: AttrChange, width: number): string {
  const name = a.name.padEnd(width);
  const tail = a.forces ? " # forces replacement" : "";
  if (a.op === "+") return `+ ${name} = ${fmt(a.after, a.sensitive)}`;
  if (a.op === "-") return `- ${name} = ${fmt(a.before, a.sensitive)} -> null`;
  return `~ ${name} = ${fmt(a.before, a.sensitive)} -> ${fmt(a.after, a.sensitive)}${tail}`;
}

function header(c: Change): string {
  if (c.mode === "data") return `# ${c.address} will be read during apply`;
  switch (c.action) {
    case "create":
      return `# ${c.address} will be created`;
    case "update":
      return `# ${c.address} will be updated in-place`;
    case "replace":
      return `# ${c.address} must be replaced`;
    case "delete":
      return `# ${c.address} will be destroyed`;
    case "forget":
      return `# ${c.address} will no longer be managed by Terraform, but will not be destroyed`;
    default:
      return c.importing ? `# ${c.address} will be imported` : c.previous ? `# ${c.previous} has moved to ${c.address}` : `# ${c.address}`;
  }
}

function symbolOf(c: Change): string {
  if (c.action === "replace") return c.cbd ? "+/-" : "-/+";
  return SYMBOL[c.action];
}

function paintHcl(text: string): Token[][] {
  return text.split("\n").map((line) => {
    const tokens: Token[] = [];
    const hash = line.search(/(^|\s)(#|\/\/)/);
    const code = hash >= 0 ? line.slice(0, hash) : line;
    const comment = hash >= 0 ? line.slice(hash) : "";
    const re = /("(?:[^"\\]|\\.)*"?)|\b((?:data|var|local)\.[A-Za-z0-9_.\-[\]]+|aws_[a-z0-9_]+\.[A-Za-z0-9_.\-[\]]+)|\b(true|false|null|\d+(?:\.\d+)?)\b|^(\s*)([a-z_]+)(?=\s*(?:"|\{))/g;
    let last = 0;
    for (const m of code.matchAll(re)) {
      const at = m.index ?? 0;
      if (at > last) tokens.push({ text: code.slice(last, at) });
      if (m[1]) tokens.push({ text: m[1], kind: "str" });
      else if (m[2]) tokens.push({ text: m[2], kind: "var" });
      else if (m[3]) tokens.push({ text: m[3], kind: "flag" });
      else if (m[5] !== undefined) {
        if (m[4]) tokens.push({ text: m[4] });
        tokens.push({ text: m[5], kind: BLOCK_WORDS.has(m[5]) ? "key" : undefined });
      }
      last = at + m[0].length;
    }
    if (last < code.length) tokens.push({ text: code.slice(last) });
    if (comment) tokens.push({ text: comment, kind: "comment" });
    return tokens;
  });
}

function summary(p: Plan): string {
  if (p.errors.length) return `Error: ${p.errors[0]?.summary ?? ""}`;
  const any = p.steps.length || p.moves.length || p.outputs.length;
  if (!any) return "No changes.";
  const imports = p.imports ? `${p.imports} to import, ` : "";
  return `Plan: ${imports}${p.add} to add, ${p.change} to change, ${p.destroy} to destroy.`;
}

function createInstrument(): Instrument<TerraformPreset> {
  let host: InstrumentHost | null = null;
  let text = "";
  let state: State = { serial: 0, lineage: "", resources: [], outputs: {} };
  let world: World = { objects: [], generation: 0 };
  let gone: RealObject[] = [];
  let last = "none";
  let current: Plan | null = null;
  let focusIds: string[] = [];

  const head = el("div", "tf-head");
  const label = el("span", "tf-label", "Plan, in apply order");
  const actions = el("div", "tf-actions");
  const applyBtn = el("button", "tl-btn", "Apply");
  applyBtn.type = "button";
  const refreshBtn = el("button", "tl-btn", "Refresh only");
  refreshBtn.type = "button";
  actions.append(applyBtn, refreshBtn);
  head.append(label, actions);

  const rows = el("div", "tf-rows");
  rows.setAttribute("aria-label", "Plan");

  const foot = el("dl", "tl-readouts tf-foot");
  const readout = (name: string): HTMLElement => {
    foot.append(el("dt", "", name), el("dd"));
    return foot.lastElementChild as HTMLElement;
  };
  const planOut = readout("Plan");
  const refreshOut = readout("Refresh");
  const stateOut = readout("State");
  const lastOut = readout("Last apply");

  const statePanel = el("div", "tf-panel");
  const infraPanel = el("div", "tf-panel");

  function lines(parent: HTMLElement, items: readonly string[], cls = "tf-line"): void {
    for (const t of items) parent.append(el("div", cls, t));
  }

  function attrBlock(c: { attrs: readonly AttrChange[]; hidden: number }): string[] {
    const width = Math.min(24, Math.max(0, ...c.attrs.map((a) => a.name.length)));
    const out = c.attrs.map((a) => attrLine(a, width));
    if (c.hidden > 0) out.push(`# (${c.hidden} unchanged ${c.hidden === 1 ? "attribute" : "attributes"} hidden)`);
    return out;
  }

  function renderPlan(p: Plan): void {
    const frag = document.createDocumentFragment();
    if (p.errors.length) {
      for (const e of p.errors) {
        const box = el("div", "tf-error");
        box.append(el("div", "tf-error-title", `Error: ${e.summary}`));
        if (e.line) box.append(el("div", "tf-line tf-dim", `on main.tf line ${e.line}`));
        if (e.detail) box.append(el("p", "tf-error-detail", e.detail));
        frag.append(box);
      }
      rows.replaceChildren(frag);
      return;
    }
    if (p.drift.length) {
      const box = el("div", "tf-drift");
      box.append(el("div", "tf-section", "Objects have changed outside of Terraform"));
      for (const d of p.drift) {
        const row = el("div", "tf-row");
        row.dataset.address = d.address;
        row.dataset.kind = d.kind;
        row.append(el("span", "tf-n"), el("span", "tf-sym", d.kind === "deleted" ? "-" : "~"), el("span", "tf-addr", d.address), el("span", "tf-verb", d.kind === "deleted" ? "deleted" : "changed"));
        box.append(row);
        const detail = el("div", "tf-detail");
        detail.dataset.address = d.address;
        lines(detail, [d.kind === "deleted" ? `# ${d.address} has been deleted` : `# ${d.address} has changed`, ...attrBlock({ attrs: d.attrs, hidden: 0 })]);
        box.append(detail);
      }
      frag.append(box);
    }
    const any = p.steps.length || p.moves.length || p.outputs.length;
    if (!any) {
      frag.append(el("div", "tf-none", "No changes. Your infrastructure matches the configuration."));
      rows.replaceChildren(frag);
      return;
    }
    if (p.steps.length || p.moves.length) frag.append(el("div", "tf-section", "Terraform will perform the following actions"));
    for (const s of p.steps) {
      const c = s.change;
      const row = el("div", "tf-row");
      row.dataset.address = c.address;
      row.dataset.action = c.action;
      row.dataset.kind = s.kind;
      const addr = s.kind === "deposed" ? `${c.address} (deposed object)` : c.address;
      row.append(el("span", "tf-n", String(s.step)), el("span", "tf-sym", c.importing && c.action === "noop" ? "" : symbolOf(c)), el("span", "tf-addr", addr), el("span", "tf-verb", VERB[s.kind]));
      row.title = `${addr}: ${VERB[s.kind]}`;
      frag.append(row);
      if (!s.first) continue;
      const detail = el("div", "tf-detail");
      detail.dataset.address = c.address;
      const notes: string[] = [header(c)];
      if (c.reason) notes.push(`# ${c.reason}`);
      if (c.previous && c.action !== "noop") notes.push(`# (moved from ${c.previous})`);
      if (c.importing && c.action !== "noop") notes.push(`# (imported from "${c.importing}")`);
      lines(detail, notes, "tf-line tf-dim");
      const body = attrBlock(c);
      for (const t of body) {
        const line = el("div", "tf-line", t);
        if (t.endsWith("# forces replacement")) line.classList.add("is-forces");
        if (t.startsWith("#")) line.classList.add("tf-dim");
        detail.append(line);
      }
      frag.append(detail);
    }
    for (const c of p.moves) {
      const row = el("div", "tf-row");
      row.dataset.address = c.address;
      row.dataset.action = "move";
      row.append(el("span", "tf-n"), el("span", "tf-sym"), el("span", "tf-addr", c.address), el("span", "tf-verb", "move"));
      frag.append(row);
      const detail = el("div", "tf-detail");
      detail.dataset.address = c.address;
      lines(detail, [header(c), `# (${c.hidden} unchanged attributes hidden)`], "tf-line tf-dim");
      frag.append(detail);
    }
    if (p.outputs.length) {
      frag.append(el("div", "tf-section", "Changes to Outputs"));
      const detail = el("div", "tf-detail tf-outputs");
      for (const o of p.outputs) {
        const t = o.op === "+" ? `+ ${o.name} = ${fmt(o.after)}` : o.op === "-" ? `- ${o.name} = ${fmt(o.before)} -> null` : `~ ${o.name} = ${fmt(o.before)} -> ${fmt(o.after)}`;
        detail.append(el("div", "tf-line", t));
      }
      frag.append(detail);
    }
    rows.replaceChildren(frag);
  }

  function objectLines(type: string, attrs: Attrs, compare?: Attrs): HTMLElement {
    const box = el("div", "tf-attrs");
    const keys = KEY_ATTRS[type] ?? [];
    const sensitive = RESOURCES[type]?.sensitive ?? [];
    for (const k of keys) {
      const v = attrs[k];
      if (v === undefined) continue;
      const line = el("div", "tf-line", `${k} = ${fmt(v, sensitive.includes(k))}`);
      if (compare && !equal(v, compare[k])) line.classList.add("is-changed");
      box.append(line);
    }
    return box;
  }

  function renderState(): void {
    const frag = document.createDocumentFragment();
    const lineage = state.lineage || "none";
    frag.append(el("p", "tf-sub", `terraform.tfstate, serial ${state.serial}, lineage ${lineage}`));
    if (!state.resources.length) frag.append(el("p", "tf-sub", "No objects."));
    for (const o of state.resources) {
      const card = el("div", "tf-obj");
      card.dataset.address = o.address;
      const top = el("div", "tf-obj-head");
      top.append(el("span", "tf-obj-name", o.address), el("span", "tf-obj-id", o.id));
      card.append(top, objectLines(o.type, o.attrs));
      if (o.deps.length) card.append(el("div", "tf-line tf-dim", `depends on ${o.deps.join(", ")}`));
      if (o.cbd) card.append(el("div", "tf-line tf-dim", "create_before_destroy = true"));
      frag.append(card);
    }
    const outs = Object.entries(state.outputs);
    if (outs.length) {
      frag.append(el("p", "tf-sub", "Outputs"));
      const card = el("div", "tf-obj");
      for (const [k, v] of outs) card.append(el("div", "tf-line", `${k} = ${fmt(v)}`));
      frag.append(card);
    }
    const scroll = statePanel.scrollTop;
    statePanel.replaceChildren(frag);
    statePanel.scrollTop = scroll;
  }

  function renderInfra(): void {
    const frag = document.createDocumentFragment();
    frag.append(el("p", "tf-sub", "AWS account 123456789012, eu-central-1"));
    const listed: { obj: RealObject; deleted: boolean }[] = [];
    for (const o of state.resources) {
      if (o.mode !== "managed") continue;
      const real = world.objects.find((x) => x.type === o.type && x.id === o.id);
      if (real) listed.push({ obj: real, deleted: false });
    }
    for (const g of gone) if (!listed.some((x) => x.obj.id === g.id)) listed.push({ obj: g, deleted: true });
    for (const o of world.objects) if (!listed.some((x) => x.obj.type === o.type && x.obj.id === o.id)) listed.push({ obj: o, deleted: false });
    for (const { obj, deleted } of listed) {
      const addr = managedBy(state, obj);
      const inState = state.resources.find((s) => s.mode === "managed" && s.type === obj.type && s.id === obj.id);
      const card = el("div", "tf-obj tf-real");
      card.dataset.deleted = String(deleted);
      if (addr) card.dataset.address = addr;
      const top = el("div", "tf-obj-head");
      const reader = state.resources.find((s) => s.mode === "data" && s.id === obj.id)?.address;
      const status = deleted ? "deleted outside Terraform" : addr ? addr : reader ? `read by ${reader}` : "not in state";
      top.append(el("span", "tf-obj-name", obj.type), el("span", "tf-obj-id", obj.id), el("span", "tf-obj-status", status));
      const buttons = el("span", "tf-obj-actions");
      const edit = RESOURCES[obj.type]?.edit;
      const change = el("button", "tl-btn tl-btn-small", "Change");
      change.type = "button";
      const remove = el("button", "tl-btn tl-btn-small", "Delete");
      remove.type = "button";
      const usable = !deleted && obj.type !== "aws_vpc" && Boolean(addr);
      if (!usable || !edit) change.classList.add("is-off");
      if (!usable) remove.classList.add("is-off");
      change.disabled = !usable || !edit;
      remove.disabled = !usable;
      if (edit) change.setAttribute("aria-label", `${edit.label} of ${obj.id} outside Terraform`);
      remove.setAttribute("aria-label", `Delete ${obj.id} outside Terraform`);
      change.addEventListener("click", () => {
        world = editObject(world, state, addr);
        host?.edited();
        host?.announce(`${obj.id} changed outside Terraform`);
        render();
      });
      remove.addEventListener("click", () => {
        gone = [...gone, obj];
        world = { ...world, objects: world.objects.filter((o) => !(o.type === obj.type && o.id === obj.id)) };
        host?.edited();
        host?.announce(`${obj.id} deleted outside Terraform`);
        render();
      });
      buttons.append(change, remove);
      top.append(buttons);
      card.append(top, objectLines(obj.type, obj.attrs, inState?.attrs));
      frag.append(card);
    }
    const scroll = infraPanel.scrollTop;
    infraPanel.replaceChildren(frag);
    infraPanel.scrollTop = scroll;
  }

  function refreshSummary(): string {
    let changed = 0;
    let deleted = 0;
    let count = 0;
    for (const o of state.resources) {
      if (o.mode !== "managed") continue;
      count++;
      const real = world.objects.find((x) => x.type === o.type && x.id === o.id);
      if (!real) deleted++;
      else if (Object.keys(real.attrs).some((k) => !equal(real.attrs[k], o.attrs[k]))) changed++;
    }
    if (!changed && !deleted) return `${count} objects, matching state`;
    const parts = [changed ? `${changed} changed` : "", deleted ? `${deleted} deleted` : ""].filter(Boolean).join(", ");
    return `${count} objects, ${parts} outside Terraform`;
  }

  function render(): void {
    const p = plan({ text, state, world });
    current = p;
    renderPlan(p);
    renderState();
    renderInfra();
    planOut.textContent = summary(p);
    planOut.title = planOut.textContent;
    planOut.dataset.error = String(p.errors.length > 0);
    refreshOut.textContent = refreshSummary();
    stateOut.textContent = `serial ${state.serial}, ${state.resources.length} ${state.resources.length === 1 ? "object" : "objects"}`;
    lastOut.textContent = last;
    lastOut.title = last;
    applyFocus(true);
    host?.refresh();
  }

  function applyFocus(on: boolean): void {
    if (!current) return;
    for (const n of rows.querySelectorAll<HTMLElement>(".is-focus")) n.classList.remove("is-focus");
    for (const n of statePanel.querySelectorAll<HTMLElement>(".is-focus")) n.classList.remove("is-focus");
    for (const n of infraPanel.querySelectorAll<HTMLElement>(".is-focus")) n.classList.remove("is-focus");
    const active = on && focusIds.length > 0;
    rows.classList.toggle("has-focus", active);
    if (!active) {
      host?.mark(FILE, []);
      return;
    }
    const marked = new Set<number>();
    const src = text.split("\n");
    for (const id of focusIds) {
      const [kind, ...rest] = id.split(":");
      const value = rest.join(":");
      if (kind === "res") {
        const range = current.lines[value];
        if (range) for (let l = range[0]; l <= range[1]; l++) marked.add(l);
        for (const n of [rows, statePanel, infraPanel]) {
          for (const r of n.querySelectorAll<HTMLElement>(`[data-address="${CSS.escape(value)}"]`)) r.classList.add("is-focus");
        }
      } else if (kind === "line") {
        src.forEach((t, i) => {
          if (t.includes(value)) marked.add(i + 1);
        });
      } else if (kind === "block") {
        let open = false;
        src.forEach((t, i) => {
          if (!open && (t.startsWith(`${value} {`) || t.startsWith(`${value} "`))) open = true;
          if (open) marked.add(i + 1);
          if (open && t === "}") open = false;
        });
      } else if (kind === "action") {
        for (const r of rows.querySelectorAll<HTMLElement>(`.tf-row[data-action="${CSS.escape(value)}"]`)) {
          r.classList.add("is-focus");
          const range = current.lines[r.dataset.address ?? ""];
          if (range) for (let l = range[0]; l <= range[1]; l++) marked.add(l);
        }
      }
    }
    for (const r of rows.querySelectorAll<HTMLElement>(".tf-row.is-focus")) {
      const next = r.nextElementSibling;
      if (next?.classList.contains("tf-detail") && next.getAttribute("data-address") === r.dataset.address) next.classList.add("is-focus");
    }
    host?.mark(FILE, [...marked].sort((a, b) => a - b));
    reveal(rows.querySelector<HTMLElement>(".tf-row.is-focus"));
  }

  function reveal(row: HTMLElement | null): void {
    if (!row) return;
    const top = row.offsetTop;
    if (top < rows.scrollTop || top + row.offsetHeight > rows.scrollTop + rows.clientHeight) rows.scrollTop = Math.max(0, top - rows.clientHeight / 4);
  }

  applyBtn.addEventListener("click", () => {
    const result = applyPlan({ text, state, world });
    host?.edited();
    if (!result) {
      host?.announce("The plan has errors, nothing was applied");
      return;
    }
    state = result.state;
    world = result.world;
    gone = [];
    last = result.message;
    host?.announce(result.message);
    rows.scrollTop = 0;
    render();
  });

  refreshBtn.addEventListener("click", () => {
    const result = refreshOnly(state, world);
    state = result.state;
    gone = [];
    last = "Apply complete! Resources: 0 added, 0 changed, 0 destroyed.";
    host?.edited();
    host?.announce(result.changed ? `State updated from ${result.changed} changed ${result.changed === 1 ? "object" : "objects"}` : "State already matched");
    render();
  });

  return {
    mount(h) {
      host = h;
      h.output.replaceChildren(head, rows, foot);
      h.panel("state")?.replaceChildren(statePanel);
      h.panel("infra")?.replaceChildren(infraPanel);
    },
    apply(preset) {
      text = preset.files[FILE];
      const seeded = seed(preset);
      state = seeded.state;
      world = seeded.world;
      gone = [];
      const deleted = (preset.outside ?? []).filter((e) => e.kind === "delete");
      for (const ev of deleted) {
        const o = state.resources.find((r) => r.address === ev.address);
        const real = o ? { id: o.id, type: o.type, attrs: o.attrs } : null;
        if (real) gone.push(real);
      }
      last = "none";
      rows.scrollTop = 0;
      render();
      reveal(rows.querySelector<HTMLElement>(".tf-row"));
    },
    update(next) {
      text = next[FILE] ?? text;
      render();
    },
    gutter(file) {
      if (file !== FILE || !current) return {};
      const out: Record<number, GutterMark> = {};
      if (current.errors.length) {
        for (const e of current.errors) if (e.line) out[e.line] = { tone: "error" };
        return out;
      }
      for (const c of current.changes) {
        const tone = c.importing && c.action === "noop" ? "run" : TONE[c.action];
        if (tone && c.line) out[c.line] = { tone };
      }
      for (const d of current.drift) {
        const range = current.lines[d.address];
        if (range && !out[range[0]]) out[range[0]] = { tone: "warn" };
      }
      return out;
    },
    paint(file, t) {
      return file === FILE ? paintHcl(t) : t.split("\n").map((l) => [{ text: l }]);
    },
    focus(ids, on) {
      focusIds = on ? [...ids] : [];
      applyFocus(on);
    },
  };
}

export const instrument = createInstrument();
