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

function light(source: Element | null): void {
  const want = source ? ids(source) : [];
  for (const term of document.querySelectorAll(".is-on[data-term]")) if (term !== source) term.classList.remove("is-on");
  source?.classList.add("is-on");
  for (const part of document.querySelectorAll<HTMLElement>("[data-part]")) {
    const has = (part.dataset.part ?? "").split(/\s+/).some((id) => want.includes(id));
    part.classList.toggle("is-lit", has);
  }
}

function bindTerms(): void {
  let current: Element | null = null;
  const enter = (event: Event) => {
    const term = (event.target as Element | null)?.closest?.("[data-term]") ?? null;
    if (!term || term === current) return;
    current = term;
    light(term);
  };
  const leave = (event: Event) => {
    if (!current) return;
    const to = (event as PointerEvent | FocusEvent).relatedTarget as Node | null;
    if (to && current.contains(to)) return;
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
