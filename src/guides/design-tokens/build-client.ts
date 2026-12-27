import { choiceValues, onChoice } from "../kit/client.ts";
import { onBoxChange } from "../kit/leaders.ts";
import { tween } from "../kit/motion.ts";
import { applyTokens, resolve } from "../kit/resolve.ts";
import { BOX_OFFICE, type Mode } from "../kit/tokens.ts";
import { trail } from "../kit/wires.ts";
import { buildWires, mix, type Wires } from "./build-wires.ts";
import { chain, type Chain } from "./build.ts";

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

function marks(root: HTMLElement, links: Chain): void {
  for (const row of root.querySelectorAll<HTMLElement>("[data-token]")) {
    const file = row.closest<HTMLElement>("[data-file]")?.dataset.file;
    row.classList.toggle("is-chain", links.files.some((link) => link.file === file && link.token === row.dataset.token));
  }
  for (const line of root.querySelectorAll<HTMLElement>("[data-output].is-shown [data-name]")) {
    const block = line.closest<HTMLElement>("[data-block]")?.dataset.block;
    line.classList.toggle("is-chain", links.css.some((link) => link.mode === block && link.name === line.dataset.name));
  }
}

function lines(svg: SVGSVGElement, wires: Wires): void {
  for (const path of svg.querySelectorAll<SVGPathElement>("path")) if (!wires.has(path.dataset.wire ?? "")) path.remove();
  for (const [id, points] of wires) {
    let path = svg.querySelector<SVGPathElement>(`[data-wire="${id}"]`);
    if (!path) {
      path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.dataset.wire = id;
      if (id.startsWith("trunk")) svg.prepend(path);
      else svg.append(path);
    }
    path.setAttribute("d", trail(points));
  }
}

if (fig) {
  const root = fig;
  const map = root.querySelector<HTMLElement>("[data-map]");
  const svg = root.querySelector<SVGSVGElement>("[data-wires]");
  let shown: Wires = new Map();
  let stop = () => {};

  const links = () => {
    const values = choiceValues(root);
    return chain(values.mode === "dark" ? "dark" : "light", values.output === "references" ? "references" : "resolved");
  };

  const settle = () => {
    if (!map || !svg) return;
    stop();
    shown = buildWires(map, links());
    lines(svg, shown);
  };

  onChoice(root, () => {
    update(root);
    marks(root, links());
    if (!map || !svg) return;
    stop();
    const from = shown;
    const to = buildWires(map, links());
    stop = tween(260, (t) => {
      shown = new Map([...to].map(([id, points]) => [id, mix(from.get(id), points, t)]));
      lines(svg, shown);
    });
  });
  if (map) onBoxChange(map, settle);
  map?.addEventListener("scroll", settle, { capture: true, passive: true });
}
