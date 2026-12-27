import { choiceValues, onChoice } from "../kit/client.ts";
import { onBoxChange } from "../kit/leaders.ts";
import { tween } from "../kit/motion.ts";
import { applyTokens, resolve } from "../kit/resolve.ts";
import { BOX_OFFICE } from "../kit/tokens.ts";
import { SPACE_ROLES, SPACE_SCALES, allStates, rowVar, scaleOverrides, scaleState, spacing, typeRows, usedSteps, type ScaleState } from "./scales.ts";
import { drawSheet } from "./sheet.ts";

const fig = document.querySelector<HTMLElement>('[data-specimen="scales"]');

function text(el: Element | null, value: string): void {
  if (el && el.textContent !== value) el.textContent = value;
}

if (fig) {
  const island = fig.querySelector<HTMLElement>("[data-island]");
  const stage = fig.querySelector<HTMLElement>("[data-stage]");
  const screen = fig.querySelector<HTMLElement>("[data-screen]");
  const button = fig.querySelector<HTMLElement>("[data-button]");

  const sheet = fig.querySelector<HTMLElement>("[data-sheet]");
  let stop = () => {};

  const draw = () => {
    if (sheet) drawSheet(sheet, spacing(scaleState(choiceValues(fig))));
  };

  const paint = (el: HTMLElement, s: ScaleState) => {
    applyTokens(el, resolve(BOX_OFFICE, { overrides: scaleOverrides(s) }));
    el.style.setProperty("--fd-row", rowVar(s));
  };

  const reserve = () => {
    if (!island || !stage || !screen) return;
    const current = scaleState(choiceValues(fig));
    let tallest = 0;
    island.style.transition = "none";
    for (const s of allStates()) {
      paint(island, s);
      tallest = Math.max(tallest, Math.ceil(screen.getBoundingClientRect().height));
    }
    paint(island, current);
    if (tallest > 0) stage.style.minHeight = `${tallest}px`;
    island.style.transition = "";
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

    const height = () => button && text(fig.querySelector("[data-height]"), `${Math.round(button.getBoundingClientRect().height)}px`);
    stop();
    stop = tween(320, draw, () => {
      draw();
      height();
    });
  };

  onChoice(fig, update);
  reserve();
  update();
  let width = sheet?.offsetWidth;
  if (sheet)
    onBoxChange(sheet, () => {
      if (sheet.offsetWidth !== width) reserve();
      width = sheet.offsetWidth;
      draw();
    });
}
