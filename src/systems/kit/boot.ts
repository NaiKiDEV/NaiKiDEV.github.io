import "@fontsource-variable/ibm-plex-sans/index.css";
import "@fontsource/ibm-plex-mono/400.css";
import "./systems.css";
import { RUNNERS } from "../runners";

async function boot(): Promise<void> {
  const root = document.querySelector<HTMLElement>("[data-system]");
  if (!root) return;
  const load = RUNNERS[root.dataset.system ?? ""];
  if (!load) {
    root.classList.add("no-gl");
    return;
  }
  try {
    const run = await load();
    run(root);
  } catch (error: unknown) {
    root.classList.add("no-gl");
    console.error("The systems page could not start.", error);
  }
}

void boot();
