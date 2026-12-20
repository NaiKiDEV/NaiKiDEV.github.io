import "@fontsource-variable/ibm-plex-sans/index.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import { bindCodeBlocks } from "../../lib/copy";
import type { Visual, VisualHost } from "./types";

interface Data {
  slug: string;
  sections: { id: string; preset?: unknown; focus?: string[] }[];
}

const visuals = import.meta.glob<{ visual: Visual }>("../*/visual.ts");

function boot(): void {
  const dataEl = document.getElementById("cw-data");
  const root = document.querySelector<HTMLElement>("[data-cutaway]");
  const mount = document.querySelector<HTMLElement>("[data-visual]");
  if (!dataEl || !root || !mount) return;
  const data = JSON.parse(dataEl.textContent ?? "{}") as Data;
  bindCodeBlocks(root);

  const live = document.querySelector<HTMLElement>("[data-live]");
  const sections = [...document.querySelectorAll<HTMLElement>(".cw-step[data-section]")];
  let visual: Visual | null = null;
  let active = -2;
  let applied = "";
  let focused: string[] = [];

  const host: VisualHost = {
    root: mount,
    announce(text) {
      if (live) live.textContent = text;
    },
  };

  function presetAt(index: number): unknown {
    for (let i = Math.max(0, index); i >= 0; i--) {
      const p = data.sections[i]?.preset;
      if (p) return p;
    }
    return data.sections.find((s) => s.preset)?.preset ?? null;
  }

  for (const term of document.querySelectorAll<HTMLElement>(".cw-term")) {
    const ids = (term.dataset.term ?? "").split(",").map((s) => s.trim());
    const on = (): void => visual?.focus?.(ids, true);
    const off = (): void => visual?.focus?.(ids, false);
    term.addEventListener("pointerenter", on);
    term.addEventListener("pointerleave", off);
    term.addEventListener("focus", on);
    term.addEventListener("blur", off);
  }

  function enter(index: number): void {
    if (index === active) return;
    active = index;
    root!.classList.toggle("is-live", index >= 0);
    sections.forEach((s, i) => s.classList.toggle("is-active", i === index));
    if (focused.length) visual?.focus?.(focused, false);
    const s = data.sections[index];
    focused = s?.focus ? [...s.focus] : [];
    const preset = index < 0 ? presetAt(0) : (s?.preset ?? null);
    const key = preset ? JSON.stringify(preset) : "";
    if (preset && key !== applied) {
      applied = key;
      visual?.apply(preset);
    }
    if (focused.length) visual?.focus?.(focused, true);
  }

  let queued = false;
  function measure(): void {
    queued = false;
    const line = window.innerHeight * (window.innerWidth <= 1000 ? 0.8 : 0.45);
    let index = -1;
    sections.forEach((s, i) => {
      if (s.getBoundingClientRect().top < line) index = i;
    });
    const last = sections[sections.length - 1];
    if (last && last.getBoundingClientRect().bottom < line * 0.6) index = sections.length - 1;
    enter(index);
  }
  const queue = (): void => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(measure);
  };

  const loader = visuals[`../${data.slug}/visual.ts`];
  void loader?.().then((m) => {
    visual = m.visual;
    visual.mount(host);
    active = -2;
    measure();
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
  });
}

boot();
