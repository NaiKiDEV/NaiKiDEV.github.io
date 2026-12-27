export interface ChoiceDetail {
  readonly name: string;
  readonly value: string;
}

export const CHOICE_EVENT = "gd:choice";

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

function radios(group: Element): HTMLButtonElement[] {
  return [...group.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
}

export function setChoice(group: Element, value: string, emit = true): void {
  const options = radios(group);
  if (!options.some((o) => o.dataset.value === value)) return;
  for (const o of options) {
    const on = o.dataset.value === value;
    o.setAttribute("aria-checked", on ? "true" : "false");
    o.tabIndex = on ? 0 : -1;
  }
  const name = (group as HTMLElement).dataset.choices ?? "";
  if (emit) group.dispatchEvent(new CustomEvent<ChoiceDetail>(CHOICE_EVENT, { bubbles: true, detail: { name, value } }));
}

export function choiceValues(root: ParentNode): Record<string, string> {
  const out: Record<string, string> = {};
  for (const group of root.querySelectorAll<HTMLElement>("[data-choices]")) {
    const on = group.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]');
    if (group.dataset.choices && on?.dataset.value) out[group.dataset.choices] = on.dataset.value;
  }
  return out;
}

export function onChoice(root: Element, handler: (detail: ChoiceDetail, values: Record<string, string>) => void): void {
  root.addEventListener(CHOICE_EVENT, (event) => handler((event as CustomEvent<ChoiceDetail>).detail, choiceValues(root)));
}

function bindChoices(): void {
  document.addEventListener("click", (event) => {
    const option = (event.target as Element | null)?.closest<HTMLButtonElement>('[data-choices] [role="radio"]');
    const group = option?.closest("[data-choices]");
    if (!option || !group || option.getAttribute("aria-checked") === "true") return;
    setChoice(group, option.dataset.value ?? "");
  });
  document.addEventListener("keydown", (event) => {
    const option = (event.target as Element | null)?.closest<HTMLButtonElement>('[data-choices] [role="radio"]');
    const group = option?.closest("[data-choices]");
    if (!option || !group) return;
    const options = radios(group);
    const at = options.indexOf(option);
    const step = STEP[event.key];
    const target = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1 : step === undefined ? -1 : (at + step + options.length) % options.length;
    if (target < 0) return;
    event.preventDefault();
    setChoice(group, options[target].dataset.value ?? "");
    options[target].focus();
  });
}

function ids(el: Element): string[] {
  return (el.getAttribute("data-term") ?? "").split(/\s+/).filter(Boolean);
}

export const LIGHT_EVENT = "gd:light";

interface Aim {
  readonly el: Element;
  readonly want: readonly string[];
  readonly rows: readonly Element[];
}

function partIds(el: Element): string[] {
  return ((el as HTMLElement).dataset.part ?? "").split(/\s+/).filter(Boolean);
}

function aimAt(target: Element | null): Aim | null {
  const term = target?.closest("[data-term]");
  if (term) return { el: term, want: ids(term), rows: [term] };
  const figure = target?.closest<HTMLElement>("[data-mirror]");
  if (!figure) return null;
  for (let part = target?.closest("[data-part]"); part && figure.contains(part); part = part.parentElement?.closest("[data-part]")) {
    const own = partIds(part);
    const rows = [...figure.querySelectorAll("[data-term]")].filter((row) => ids(row).some((id) => own.includes(id)));
    if (rows.length) return { el: part, want: rows.flatMap(ids).filter((id) => own.includes(id)), rows };
    const twins = figure.dataset.mirror === "parts" ? own.filter((id) => figure.querySelectorAll(`[data-part~="${id}"]`).length > 1) : [];
    if (twins.length) return { el: part, want: twins, rows };
  }
  return null;
}

function light(aim: Aim | null): void {
  for (const term of document.querySelectorAll(".is-on[data-term]")) if (!aim?.rows.includes(term)) term.classList.remove("is-on");
  for (const row of aim?.rows ?? []) row.classList.add("is-on");
  for (const part of document.querySelectorAll<HTMLElement | SVGElement>("[data-part]")) {
    part.classList.toggle("is-lit", Boolean(aim) && partIds(part).some((id) => aim?.want.includes(id)));
  }
  document.dispatchEvent(new CustomEvent<readonly string[]>(LIGHT_EVENT, { detail: aim?.want ?? [] }));
}

function bindTerms(): void {
  let current: Aim | null = null;
  const enter = (event: Event) => {
    const next = aimAt(event.target as Element | null);
    if (!next || next.el === current?.el) return;
    current = next;
    light(next);
  };
  const leave = (event: Event) => {
    if (!current) return;
    const to = (event as PointerEvent | FocusEvent).relatedTarget as Node | null;
    if (to && current.el.contains(to)) return;
    current = null;
    light(null);
  };
  document.addEventListener("pointerover", enter);
  document.addEventListener("pointerout", leave);
  document.addEventListener("focusin", enter);
  document.addEventListener("focusout", leave);
}

const flag = "gdKit";
if (!document.documentElement.dataset[flag]) {
  document.documentElement.dataset[flag] = "1";
  bindChoices();
  bindTerms();
}
