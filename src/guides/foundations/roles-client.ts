import { choiceValues, onChoice } from "../kit/client.ts";
import { applyTokens, resolve } from "../kit/resolve.ts";
import { BOX_OFFICE } from "../kit/tokens.ts";
import { MARKS, placeOf } from "./palette.ts";
import { PAIRS, pairRow, roleOverrides, roleState } from "./roles.ts";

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
    for (const mark of MARKS) {
      const at = placeOf(resolved, mark.path);
      const el = fig.querySelector<HTMLElement>(`[data-mark="${mark.id}"]`);
      el?.style.setProperty("--col", String(at.column));
      el?.style.setProperty("--gap", String(at.range));
    }
  };

  onChoice(fig, update);
}
