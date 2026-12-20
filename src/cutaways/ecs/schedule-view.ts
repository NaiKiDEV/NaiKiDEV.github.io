import { conflictsOn, type Runner, type Step, type System } from "./schedule.ts";

export interface SchedulePaint {
  readonly runner: Runner;
  readonly playing: boolean;
  readonly focus: string | null;
  readonly tokens: ReadonlySet<string>;
}

interface Row {
  readonly el: HTMLElement;
  readonly step: Step | null;
  readonly system: System | null;
  readonly index: number;
  readonly count: HTMLElement | null;
  readonly names: HTMLElement[];
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

export class ScheduleView {
  readonly root: HTMLElement;
  private readonly list: HTMLElement;
  private rows: Row[] = [];
  private planned: unknown = null;
  private reserved = 0;
  private readonly commands: boolean;
  onPick: (name: string) => void = () => {};

  constructor(root: HTMLElement, commands: boolean) {
    this.root = root;
    this.commands = commands;
    root.classList.toggle("has-commands", commands);
    const head = el("div", "ecs-srow ecs-shead");
    head.setAttribute("aria-hidden", "true");
    for (const t of ["Batch", "System", "Reads", "Writes", ...(commands ? ["Commands"] : [])]) head.append(el("span", undefined, t));
    this.list = el("div", "ecs-slist");
    this.list.setAttribute("role", "group");
    this.list.setAttribute("aria-label", "Systems in frame order");
    root.append(head, this.list);
  }

  private reserve(): void {
    this.list.style.minHeight = "";
    this.reserved = Math.max(this.reserved, this.list.offsetHeight);
    if (this.reserved > 0) this.list.style.minHeight = `${this.reserved}px`;
  }

  private build(runner: Runner): void {
    this.planned = runner.plan;
    this.list.replaceChildren();
    this.rows = [];
    let lastBatch = -1;
    const access = (cls: string, list: readonly { id: number; name: string }[]): { cell: HTMLElement; names: HTMLElement[] } => {
      const cell = el("span", cls);
      const names = list.map((c, i) => {
        const n = el("span", "ecs-c", c.name);
        n.dataset.c = String(c.id);
        if (i > 0) cell.append(", ");
        cell.append(n);
        return n;
      });
      return { cell, names };
    };
    runner.plan.steps.forEach((step, index) => {
      if (step.kind === "system") {
        const s = step.system;
        const row = el("button", "ecs-srow ecs-sys");
        row.type = "button";
        row.dataset.system = s.name;
        row.setAttribute("aria-pressed", "false");
        const first = step.batch !== lastBatch;
        lastBatch = step.batch;
        if (first) row.classList.add("is-first");
        const reads = access("ecs-reads", s.reads);
        const writes = access("ecs-writes", s.writes);
        const count = this.commands ? el("span", "ecs-count", s.commands ? "0" : "") : null;
        row.append(el("span", "ecs-batch", first ? String(step.batch + 1) : ""), el("span", "ecs-name", s.name), reads.cell, writes.cell);
        if (count) row.append(count);
        row.addEventListener("click", () => this.onPick(s.name));
        this.list.append(row);
        this.rows.push({ el: row, step, system: s, index, count, names: [...reads.names, ...writes.names] });
      } else {
        lastBatch = -1;
        const row = el("div", "ecs-srow ecs-sync");
        const count = this.commands ? el("span", "ecs-count", "0") : null;
        row.append(el("span", "ecs-batch"), el("span", "ecs-name", step.last ? "Sync point, end of frame" : "Sync point"));
        if (count) row.append(count);
        this.list.append(row);
        this.rows.push({ el: row, step, system: null, index, count, names: [] });
      }
    });
    const off = runner.all.filter((s) => !runner.enabled.has(s.name));
    for (const s of off) {
      const row = el("div", "ecs-srow ecs-off");
      row.append(el("span", "ecs-batch"), el("span", "ecs-name", s.name), el("span", "ecs-reads", "off"));
      this.list.append(row);
      this.rows.push({ el: row, step: null, system: s, index: -1, count: null, names: [] });
    }
  }

  update(p: SchedulePaint): void {
    const runner = p.runner;
    if (runner.plan !== this.planned) {
      this.build(runner);
      this.reserve();
    }
    const lastIndex = runner.cursor === 0 ? runner.plan.steps.length - 1 : runner.cursor - 1;
    const showCurrent = !p.playing && runner.last !== null;
    const focus = p.focus ? runner.all.find((s) => s.name === p.focus) ?? null : null;
    for (const row of this.rows) {
      const current = showCurrent && row.index === lastIndex;
      row.el.toggleAttribute("data-current", current);
      if (row.step?.kind === "system" && row.system) {
        const name = row.system.name;
        row.el.setAttribute("aria-pressed", String(p.focus === name));
        row.el.classList.toggle("is-token", p.tokens.has(`s:${name}`) || (p.tokens.has("commands") && Boolean(row.system.commands)));
        const clash = focus && focus !== row.system ? conflictsOn(focus, row.system) : [];
        row.el.toggleAttribute("data-conflict", clash.length > 0);
        const clashIds = new Set(clash.map((c) => String(c.id)));
        for (const n of row.names) {
          n.classList.toggle("is-clash", clashIds.has(n.dataset.c ?? ""));
          n.classList.toggle("is-token", p.tokens.has(`c:${n.textContent}`));
        }
        if (row.count && row.system.commands) {
          const ran = runner.ran.get(name);
          row.count.textContent = String(ran ? ran.recorded : 0);
        }
      } else if (row.step?.kind === "sync") {
        const synced = runner.synced.get(row.index);
        if (row.count) {
          row.count.textContent = synced ? String(synced.applied) : "0";
          row.count.title = synced && synced.skipped ? `${synced.skipped} skipped` : "";
        }
        row.el.classList.toggle("is-token", p.tokens.has("sync"));
      }
      row.el.classList.toggle("is-batch-token", p.tokens.has("batch") && row.el.classList.contains("is-first"));
      row.count?.classList.toggle("is-token", p.tokens.has("commands"));
    }
    this.root.classList.toggle("is-commands", p.tokens.has("commands"));
    this.root.classList.toggle("is-batches", p.tokens.has("batch"));
  }
}
