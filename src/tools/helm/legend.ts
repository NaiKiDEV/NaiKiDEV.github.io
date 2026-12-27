import { el } from "./dom.ts";
import type { Source } from "./model.ts";
import { toneOf, type Tone } from "./tones.ts";
import { VIEWS, type View } from "./project.ts";

interface Item {
  readonly tone: Tone | "error" | "added" | "point";
  readonly label: string;
  readonly svg: string;
}

const SQUARE = '<path d="M2.5 2.5h7v7h-7z" fill="currentColor" stroke="none"/>';

const BOARD: readonly Item[] = [
  { tone: "text", label: "Overridden", svg: '<path d="M0 6h8M9.5 2v8"/>' },
  { tone: "text", label: "List replaced whole", svg: '<path d="M1 1.5h10v9H1zM1 7l5.5-5.5M3 10.5l8-8M7.5 10.5L11 7" stroke-width="1"/>' },
  { tone: "error", label: "Removed by null", svg: '<path d="M2.5 2.5l7 7M9.5 2.5l-7 7"/>' },
];

const MARKS: readonly Item[] = [
  { tone: "text", label: "Overridden", svg: '<circle cx="6" cy="6" r="3.2"/>' },
  { tone: "error", label: "Removed by null", svg: '<path d="M2.5 2.5l7 7M9.5 2.5l-7 7"/>' },
];

const SPACES: readonly Item[] = [
  { tone: "text", label: "Space", svg: '<circle cx="6" cy="6" r="1.4" fill="currentColor" stroke="none"/>' },
  { tone: "file2", label: "Space from indent or nindent", svg: '<path d="M3.5 3.5h5v5h-5z" fill="currentColor" stroke="none"/>' },
  { tone: "helper", label: "Removed by a dash", svg: '<path d="M2 10l8-8"/>' },
  { tone: "error", label: "Invalid YAML", svg: '<path d="M1 10.5h10M1 2v8.5"/>' },
];

const REVISIONS: readonly Item[] = [
  { tone: "text", label: "Line of the manifest", svg: '<path d="M0 6h12" stroke-width="2"/>' },
  { tone: "added", label: "Changed from the revision before", svg: '<path d="M0 6h12" stroke-width="3"/>' },
];

function draw(items: readonly Item[]): HTMLElement[] {
  return items.map(({ tone, label, svg }) => {
    const item = el("span", "hm-key");
    item.dataset.tone = tone;
    item.innerHTML = `<svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.3">${svg}</svg>`;
    item.append(el("span", undefined, label));
    return item;
  });
}

function sourceItems(sources: readonly Source[], numbers: boolean): Item[] {
  const seen = new Set<string>();
  return sources.flatMap((s, i) => {
    if (!numbers && seen.has(s.label)) return [];
    seen.add(s.label);
    const tone: Tone = s.kind === "set" ? "set" : toneOf(s.label, sources);
    return [{ tone, label: numbers ? `${i + 1} ${s.label}` : s.label, svg: SQUARE }];
  });
}

export class Legend {
  readonly root = el("div", "hm-legends");
  private readonly lists = new Map<View, { list: HTMLElement; key: string }>();

  constructor() {
    this.root.setAttribute("aria-hidden", "true");
    for (const view of VIEWS) {
      const list = el("div", "hm-legend");
      this.lists.set(view, { list, key: "" });
      this.root.append(list);
    }
  }

  show(view: View, sources: readonly Source[], narrow: boolean): void {
    const key = `${narrow}|${sources.map((s) => s.label).join("|")}`;
    for (const [v, entry] of this.lists) {
      entry.list.dataset.shown = String(v === view);
      if (entry.key === key) continue;
      entry.key = key;
      entry.list.replaceChildren(...draw(itemsFor(v, sources, narrow)));
    }
  }
}

function itemsFor(view: View, sources: readonly Source[], narrow: boolean): readonly Item[] {
  if (view === "values") return narrow ? [...sourceItems(sources, true), ...MARKS] : BOARD;
  if (view === "indent") return SPACES;
  if (view === "revisions") return REVISIONS;
  return [...sourceItems(sources, false), { tone: "object", label: "Release or chart", svg: SQUARE }, { tone: "helper", label: "Named template", svg: SQUARE }];
}
