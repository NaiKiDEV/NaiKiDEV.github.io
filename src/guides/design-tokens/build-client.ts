import { choiceValues, onChoice } from "../kit/client";
import { applyTokens, resolve } from "../kit/resolve";
import { BOX_OFFICE, type Mode } from "../kit/tokens";

const fig = document.querySelector<HTMLElement>('[data-specimen="build"]');

function update(root: HTMLElement): void {
  const values = choiceValues(root);
  const mode: Mode = values.mode === "dark" ? "dark" : "light";
  const output = values.output === "references" ? "references" : "resolved";

  applyTokens(root, resolve(BOX_OFFICE, { mode }));
  root.dataset.mode = mode;

  for (const file of root.querySelectorAll<HTMLElement>("[data-file-mode]")) file.classList.toggle("is-off", file.dataset.fileMode !== mode);

  for (const variant of root.querySelectorAll<HTMLElement>("[data-output]")) {
    const shown = variant.dataset.output === output;
    variant.classList.toggle("is-shown", shown);
    variant.setAttribute("aria-hidden", shown ? "false" : "true");
    const dark = variant.querySelector<HTMLElement>('[data-block="dark"]');
    const overridden = new Set([...(dark?.querySelectorAll<HTMLElement>("[data-name]") ?? [])].map((line) => line.dataset.name));
    dark?.classList.toggle("is-off", mode !== "dark");
    for (const line of variant.querySelectorAll<HTMLElement>('[data-block="light"] [data-name]')) {
      line.classList.toggle("is-off", mode === "dark" && overridden.has(line.dataset.name));
    }
  }
}

if (fig) {
  const root = fig;
  onChoice(root, () => update(root));
}
