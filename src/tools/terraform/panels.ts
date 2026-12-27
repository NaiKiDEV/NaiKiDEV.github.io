import { el } from "./dom.ts";
import { equal, managedBy, type RealObject, type State, type World } from "./model.ts";
import { fmt } from "./plan-text.ts";
import { RESOURCES, type Attrs } from "./provider.ts";

const KEY_ATTRS: Readonly<Record<string, readonly string[]>> = {
  aws_vpc: ["cidr_block", "tags"],
  aws_security_group: ["name", "description", "vpc_id"],
  aws_db_parameter_group: ["name", "family"],
  aws_db_instance: ["identifier", "engine_version", "instance_class", "allocated_storage", "password", "parameter_group_name", "vpc_security_group_ids"],
  aws_s3_bucket: ["bucket", "tags"],
  aws_cloudwatch_log_group: ["name", "retention_in_days"],
  aws_iam_policy: ["name", "arn"],
  aws_iam_policy_document: ["json"],
};

export interface PanelData {
  readonly state: State;
  readonly world: World;
  readonly gone: readonly RealObject[];
  readonly beside: { readonly name: string; readonly state: State } | null;
}

interface PanelActions {
  edit(address: string, id: string): void;
  remove(obj: RealObject): void;
}

function objectLines(type: string, attrs: Attrs, clear: boolean, compare?: Attrs): HTMLElement {
  const box = el("div", "tf-attrs");
  for (const k of KEY_ATTRS[type] ?? []) {
    const v = attrs[k];
    if (v === undefined || (k === "password" && v === null)) continue;
    const line = el("div", "tf-line", `${k} = ${fmt(v, !clear && k === "password")}`);
    if (compare && !equal(v, compare[k])) line.classList.add("is-changed");
    box.append(line);
  }
  return box;
}

function swap(panel: HTMLElement, nodes: DocumentFragment): void {
  const scroll = panel.scrollTop;
  panel.replaceChildren(nodes);
  panel.scrollTop = scroll;
}

export function renderState(panel: HTMLElement, { state }: PanelData): void {
  const frag = document.createDocumentFragment();
  frag.append(el("p", "tf-sub", `terraform.tfstate, serial ${state.serial}, lineage ${state.lineage || "none"}`));
  if (!state.resources.length) frag.append(el("p", "tf-sub", "No objects."));
  for (const o of state.resources) {
    const card = el("div", "tf-obj");
    card.dataset.address = o.address;
    const top = el("div", "tf-obj-head");
    top.append(el("span", "tf-obj-name", o.address), el("span", "tf-obj-id", o.id));
    card.append(top, objectLines(o.type, o.attrs, true));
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
  swap(panel, frag);
}

export function renderInfra(panel: HTMLElement, { state, world, gone, beside }: PanelData, actions: PanelActions): void {
  const frag = document.createDocumentFragment();
  frag.append(el("p", "tf-sub", "AWS account 123456789012, eu-central-1"));
  const listed: { obj: RealObject; deleted: boolean }[] = [];
  const has = (o: RealObject): boolean => listed.some((x) => x.obj.type === o.type && x.obj.id === o.id);
  for (const o of state.resources) {
    if (o.mode !== "managed") continue;
    const real = world.objects.find((x) => x.type === o.type && x.id === o.id);
    if (real) listed.push({ obj: real, deleted: false });
  }
  for (const g of gone) if (!has(g)) listed.push({ obj: g, deleted: true });
  for (const o of world.objects) if (!has(o)) listed.push({ obj: o, deleted: false });
  for (const { obj, deleted } of listed) {
    const addr = managedBy(state, obj);
    const inState = state.resources.find((s) => s.mode === "managed" && s.type === obj.type && s.id === obj.id);
    const other = beside && managedBy(beside.state, obj) ? beside.name : "";
    const card = el("div", "tf-obj tf-real");
    card.dataset.deleted = String(deleted);
    if (addr) card.dataset.address = addr;
    const top = el("div", "tf-obj-head");
    const reader = state.resources.find((s) => s.mode === "data" && s.id === obj.id)?.address;
    const status = deleted ? "deleted outside Terraform" : addr || (other ? `managed by ${other}` : reader ? `read by ${reader}` : "not in state");
    top.append(el("span", "tf-obj-name", obj.type), el("span", "tf-obj-id", obj.id), el("span", "tf-obj-status", status));
    const buttons = el("span", "tf-obj-actions");
    const edit = RESOURCES[obj.type]?.edit;
    const change = el("button", "tl-btn tl-btn-small", "Change");
    change.type = "button";
    const remove = el("button", "tl-btn tl-btn-small", "Delete");
    remove.type = "button";
    const usable = !deleted && Boolean(addr);
    if (!usable || !edit) change.classList.add("is-off");
    if (!usable) remove.classList.add("is-off");
    change.disabled = !usable || !edit;
    remove.disabled = !usable;
    if (edit) change.setAttribute("aria-label", `${edit.label} of ${obj.id} outside Terraform`);
    remove.setAttribute("aria-label", `Delete ${obj.id} outside Terraform`);
    change.addEventListener("click", () => actions.edit(addr, obj.id));
    remove.addEventListener("click", () => actions.remove(obj));
    buttons.append(change, remove);
    top.append(buttons);
    card.append(top, objectLines(obj.type, obj.attrs, false, inState?.attrs));
    frag.append(card);
  }
  swap(panel, frag);
}
