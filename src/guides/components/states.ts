import { onChoice } from "../kit/client.ts";
import { applyTokens, resolve } from "../kit/resolve.ts";
import { BOX_OFFICE, type Mode } from "../kit/tokens.ts";

const root = document.querySelector<HTMLElement>('[data-specimen="states"]');

if (root) {
  onChoice(root, (detail) => {
    if (detail.name !== "mode") return;
    const mode = detail.value as Mode;
    root.dataset.mode = mode;
    applyTokens(root, resolve(BOX_OFFICE, { mode }));
  });
}
