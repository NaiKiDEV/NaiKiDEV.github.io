import type { Show } from "./preset.ts";
import { SYSTEMS } from "./scene.ts";
import { plan } from "./schedule.ts";
import type { Page } from "./stage.ts";
import type { StorageKind } from "./storage.ts";
import type { Mode } from "./timeline.ts";

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function button(cls: string, text: string): HTMLButtonElement {
  const b = el("button", cls, text);
  b.type = "button";
  return b;
}

export class Choice<T extends string> {
  readonly root: HTMLElement;
  private readonly buttons = new Map<T, HTMLButtonElement>();

  constructor(label: string, options: readonly { id: T; text: string; phone?: boolean }[], onPick: (id: T) => void, cls = "") {
    this.root = el("div", `ecs-row ${cls}`);
    this.root.setAttribute("role", "group");
    this.root.setAttribute("aria-label", label);
    this.root.append(el("span", "ecs-row-label", label));
    for (const o of options) {
      const b = button("cw-tab", o.text);
      if (o.phone) b.classList.add("is-phone");
      b.setAttribute("aria-pressed", "false");
      b.addEventListener("click", () => onPick(o.id));
      this.buttons.set(o.id, b);
      this.root.append(b);
    }
  }

  set(id: T | null): void {
    for (const [key, b] of this.buttons) {
      const on = String(key === id);
      if (b.getAttribute("aria-pressed") !== on) b.setAttribute("aria-pressed", on);
    }
  }
}

export const SHOWS: Record<Page, readonly { id: Show; text: string; phone?: boolean }[]> = {
  model: [
    { id: "systems", text: "Systems" },
    { id: "sets", text: "Component sets" },
    { id: "tables", text: "Tables" },
    { id: "ids", text: "Ids" },
    { id: "schedule", text: "Schedule" },
  ],
  storage: [
    { id: "storage", text: "Storage" },
    { id: "world", text: "World and costs" },
  ],
  queries: [
    { id: "query", text: "Query" },
    { id: "commands", text: "Commands" },
    { id: "ids", text: "Ids" },
    { id: "changes", text: "Changes" },
    { id: "world", text: "World", phone: true },
  ],
  schedule: [
    { id: "schedule", text: "Schedule" },
    { id: "access", text: "Access" },
    { id: "world", text: "World" },
  ],
};

export const KINDS: readonly { id: StorageKind; text: string }[] = [
  { id: "archetype", text: "Archetype tables" },
  { id: "sparse", text: "Sparse sets" },
];

export const MODES: readonly { id: Mode; text: string }[] = [
  { id: "batches", text: "In batches" },
  { id: "ready", text: "When ready" },
  { id: "split", text: "Split across cores" },
];

export const CORES = [1, 2, 3, 4].map((n) => ({ id: String(n), text: String(n) }));

export const FRAME_ORDER: readonly { id: string; text: string }[] = plan(SYSTEMS).steps.flatMap((s) => (s.kind === "system" ? [{ id: s.system.name, text: s.system.name }] : []));
