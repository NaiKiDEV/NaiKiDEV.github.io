import { choiceValues, onChoice } from "../kit/client";
import { applyTokens, changed, cssName, cssVars, resolve, type Resolved } from "../kit/resolve";
import { BOX_OFFICE } from "../kit/tokens";
import { CSS_ROWS, KIT_VARS, ROWS, componentPaths, decisions, overrides, row, toolName, type Decisions } from "./decisions";

const fig = document.querySelector<HTMLElement>('[data-specimen="flow"]');

function build(d: Decisions): Resolved {
  return resolve(BOX_OFFICE, { mode: d.mode, overrides: overrides(d) });
}

function flash(el: Element | null): void {
  if (!el) return;
  el.classList.remove("is-new");
  void (el as HTMLElement).offsetWidth;
  el.classList.add("is-new");
}

function paint(swatch: HTMLElement | null, type: string, value: string): void {
  if (!swatch) return;
  if (type === "color") swatch.style.background = value;
  else swatch.style.borderTopLeftRadius = value;
}

function text(el: Element | null, value: string): void {
  if (el && el.textContent !== value) el.textContent = value;
}

if (fig) {
  const canvas = fig.querySelector<HTMLElement>("[data-kit]");
  const css = fig.querySelector<HTMLElement>("[data-css]");
  const drift = fig.querySelector<HTMLElement>("[data-drift]");
  const total = Number(drift?.dataset.total ?? 0);
  let current = build(decisions(choiceValues(fig)));
  let frozen: Resolved | null = null;

  const update = () => {
    const d = decisions(choiceValues(fig));
    const next = build(d);
    applyTokens(fig, next);

    const moved = new Set(changed(current, next, ROWS));
    for (const path of ROWS) {
      const tr = fig.querySelector(`[data-row="${path}"]`);
      if (!tr) continue;
      const r = row(next, path);
      text(tr.querySelector('[data-cell="semantic"]'), r.semantic);
      text(tr.querySelector('[data-cell="primitive"]'), r.primitive);
      text(tr.querySelector('[data-cell="value"]'), r.value);
      paint(tr.querySelector('[data-cell="swatch"]'), r.type, r.value);
      if (moved.has(path)) flash(tr);
    }

    if (css) {
      const lines = CSS_ROWS.map((path) => `${cssName(path)}: ${next.get(path)?.value};`).join("\n");
      if (css.textContent !== lines) {
        css.textContent = lines;
        flash(css.parentElement);
      }
    }

    if (d.kit === "copy") frozen ??= next;
    else frozen = null;

    if (canvas) {
      const kitValues = frozen ?? next;
      if (frozen) applyTokens(canvas, frozen);
      else for (const name of Object.keys(cssVars(next))) canvas.style.removeProperty(name);
      for (const path of KIT_VARS) {
        const item = fig.querySelector(`[data-var="${path}"]`);
        if (!item) continue;
        const r = row(kitValues, path);
        paint(item.querySelector('[data-cell="swatch"]'), r.type, r.value);
        text(item.querySelector('[data-cell="binding"]'), frozen ? r.value : toolName(r.semantic));
      }
      canvas.toggleAttribute("data-copied", Boolean(frozen));
    }

    if (drift) {
      const differ = frozen ? changed(frozen, next, componentPaths(next)).filter((p) => frozen?.get(p)?.value !== next.get(p)?.value).length : 0;
      text(
        drift,
        differ === 0
          ? "The design kit and the component library use the same values"
          : `${differ} of ${total} component tokens differ between the design kit and the component library`,
      );
      drift.toggleAttribute("data-differ", differ > 0);
    }

    current = next;
  };

  onChoice(fig, update);
}
