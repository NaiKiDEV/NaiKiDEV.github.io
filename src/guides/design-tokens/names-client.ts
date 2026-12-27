import { choiceValues, onChoice } from "../kit/client.ts";
import { still } from "../kit/motion.ts";
import type { Mode } from "../kit/tokens.ts";
import { START, swatchStyle, view, type Piece } from "./names.ts";

const fig = document.querySelector<HTMLElement>('[data-specimen="names"]');

function text(el: Element | null, value: string): void {
  if (el && el.textContent !== value) el.textContent = value;
}

function spell(cell: Element | null, name: readonly Piece[]): void {
  if (!cell || cell.textContent === name.map((piece) => piece.text).join("")) return;
  cell.replaceChildren(
    ...name.map((piece) => {
      if (!piece.role) return piece.text;
      const span = document.createElement("span");
      span.className = "tn-piece";
      span.dataset.part = `n-${piece.role}`;
      span.textContent = piece.text;
      return span;
    }),
  );
  if (!still()) cell.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: "ease-out" });
}

function update(root: HTMLElement): void {
  const values = choiceValues(root);
  const token = values.token ?? START.token;
  const mode: Mode = values.mode === "dark" ? "dark" : "light";
  const next = view(token, mode);

  for (const name of root.querySelectorAll<HTMLElement>("[data-sample]")) {
    const shown = name.dataset.sample === token;
    name.classList.toggle("is-shown", shown);
    name.setAttribute("aria-hidden", shown ? "false" : "true");
  }
  text(root.querySelector("[data-type]"), next.type);

  for (const row of next.rows) {
    const tr = root.querySelector(`[data-platform="${row.platform}"]`);
    if (!tr) continue;
    text(tr.querySelector('[data-cell="where"]'), row.where);
    spell(tr.querySelector('[data-cell="name"]'), row.name);
    text(tr.querySelector('[data-cell="value"]'), row.value);
    const swatch = tr.querySelector<HTMLElement>('[data-cell="swatch"]');
    if (swatch) {
      swatch.classList.toggle("is-none", !row.swatch);
      swatch.classList.toggle("is-radius", row.swatch?.kind === "radius");
      swatch.setAttribute("style", swatchStyle(row.swatch));
    }
  }
}

if (fig) {
  const root = fig;
  onChoice(root, () => update(root));
}
