import { choiceValues, onChoice } from "../kit/client";
import { applyTokens, resolve } from "../kit/resolve";
import { BOX_OFFICE } from "../kit/tokens";
import { PAIRS, pairRow, roleOverrides, roleState } from "./roles";

const fig = document.querySelector<HTMLElement>('[data-specimen="roles"]');

function text(el: Element | null, value: string): void {
  if (el && el.textContent !== value) el.textContent = value;
}

if (fig) {
  const update = () => {
    const s = roleState(choiceValues(fig));
    const resolved = resolve(BOX_OFFICE, { mode: s.mode, overrides: roleOverrides(s.hue) });
    applyTokens(fig, resolved);
    fig.dataset.mode = s.mode;
    for (const pair of PAIRS) {
      const tr = fig.querySelector(`[data-pair="${pair.id}"]`);
      if (!tr) continue;
      const row = pairRow(resolved, pair);
      const swatch = tr.querySelector<HTMLElement>('[data-cell="swatch"]');
      if (swatch) {
        swatch.style.background = row.bg;
        swatch.style.color = row.fg;
      }
      const mark = tr.querySelector<HTMLElement>('[data-cell="mark"]');
      if (mark) mark.style.background = row.fg;
      text(tr.querySelector('[data-cell="step"]'), row.step);
      text(tr.querySelector('[data-cell="ratio"]'), row.ratio);
      const result = tr.querySelector<HTMLElement>('[data-cell="result"]');
      text(result, row.result);
      if (result) result.dataset.result = row.result;
    }
  };

  onChoice(fig, update);
}
