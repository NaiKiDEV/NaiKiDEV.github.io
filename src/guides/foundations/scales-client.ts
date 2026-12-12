import { choiceValues, onChoice } from "../kit/client";
import { applyTokens, resolve } from "../kit/resolve";
import { BOX_OFFICE } from "../kit/tokens";
import { SPACE_ROLES, SPACE_SCALES, allStates, rowVar, scaleOverrides, scaleState, spacing, typeRows, usedSteps, type ScaleState } from "./scales";

const fig = document.querySelector<HTMLElement>('[data-specimen="scales"]');

function text(el: Element | null, value: string): void {
  if (el && el.textContent !== value) el.textContent = value;
}

if (fig) {
  const island = fig.querySelector<HTMLElement>("[data-island]");
  const stage = fig.querySelector<HTMLElement>("[data-stage]");
  const screen = fig.querySelector<HTMLElement>("[data-screen]");
  const button = fig.querySelector<HTMLElement>("[data-button]");

  const paint = (el: HTMLElement, s: ScaleState) => {
    applyTokens(el, resolve(BOX_OFFICE, { overrides: scaleOverrides(s) }));
    el.style.setProperty("--fd-row", rowVar(s));
  };

  const reserve = () => {
    if (!island || !stage || !screen) return;
    const current = scaleState(choiceValues(fig));
    let tallest = 0;
    for (const s of allStates()) {
      paint(island, s);
      tallest = Math.max(tallest, screen.offsetHeight);
    }
    paint(island, current);
    stage.style.minHeight = `${tallest}px`;
  };

  const update = () => {
    const s = scaleState(choiceValues(fig));
    paint(fig, s);
    if (island) paint(island, s);

    for (const row of typeRows(s)) {
      const tr = fig.querySelector(`[data-type="${row.id}"]`);
      text(tr?.querySelector('[data-cell="exact"]') ?? null, row.exact);
      text(tr?.querySelector('[data-cell="used"]') ?? null, `${row.used}px`);
    }

    const sp = spacing(s);
    for (const r of SPACE_ROLES) text(fig.querySelector(`[data-space="${r.key}"]`), `${sp[r.key]}px`);

    const scale = new Set(SPACE_SCALES[s.grid]);
    const used = usedSteps(sp);
    for (const li of fig.querySelectorAll<HTMLElement>("[data-step]")) {
      const v = Number(li.dataset.step);
      li.toggleAttribute("data-in", scale.has(v));
      li.toggleAttribute("data-used", used.has(v));
    }

    if (button) text(fig.querySelector("[data-height]"), `${Math.round(button.getBoundingClientRect().height)}px`);
  };

  let frame = 0;
  const onResize = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(reserve);
  };

  onChoice(fig, update);
  reserve();
  update();
  window.addEventListener("resize", onResize);
  void document.fonts?.ready.then(reserve);
}
