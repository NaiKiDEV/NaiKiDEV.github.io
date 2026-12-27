import { choiceValues, onChoice } from "../kit/client.ts";
import { SCENARIOS, STATE_NAMES, body, load, type Indicator, type Loaded } from "./orders.ts";

const root = document.querySelector<HTMLElement>('[data-specimen="states"]');

if (root) {
  const indicator = (): Indicator => (choiceValues(root).indicator === "spinner" ? "spinner" : "skeleton");
  const shown = new Map<string, Loaded>();
  const runs = new Map<string, number>();

  const paint = (tile: HTMLElement, loaded: Loaded) => {
    const id = tile.dataset.tile ?? "";
    shown.set(id, loaded);
    const name = tile.querySelector("[data-name]");
    const screen = tile.querySelector<HTMLElement>("[data-screen]");
    const slot = tile.querySelector<HTMLElement>("[data-body]");
    if (name) name.textContent = STATE_NAMES[loaded.state];
    screen?.setAttribute("aria-busy", loaded.state === "loading" ? "true" : "false");
    if (slot) slot.innerHTML = body(loaded, indicator());
  };

  const run = (tile: HTMLElement) => {
    const scenario = SCENARIOS.find((s) => s.id === tile.dataset.tile);
    if (!scenario) return;
    const turn = (runs.get(scenario.id) ?? 0) + 1;
    runs.set(scenario.id, turn);
    paint(tile, { state: "loading" });
    void load(scenario).then((loaded) => {
      if (runs.get(scenario.id) === turn) paint(tile, loaded);
    });
  };

  const tiles = [...root.querySelectorAll<HTMLElement>("[data-tile]")];

  root.addEventListener("click", (event) => {
    const retry = (event.target as Element | null)?.closest("[data-retry]");
    const tile = retry?.closest<HTMLElement>("[data-tile]");
    if (!tile) return;
    run(tile);
    tile.querySelector<HTMLElement>("[data-screen]")?.focus({ preventScroll: true });
  });

  root.querySelector("[data-again]")?.addEventListener("click", () => tiles.forEach(run));

  onChoice(root, () => {
    for (const tile of tiles) {
      const loaded = shown.get(tile.dataset.tile ?? "");
      if (loaded?.state === "loading") paint(tile, loaded);
    }
  });

  tiles.forEach(run);
}
