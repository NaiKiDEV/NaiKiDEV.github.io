import { el } from "./controls.ts";
import type { ViewId } from "./preset.ts";

const SVG = "http://www.w3.org/2000/svg";

type Key = "chunk" | "kept" | "answer" | "outdated" | "shared" | "header" | "parent" | "match" | "keyword" | "vector" | "repeated" | "left" | "question" | "cut" | "missed";

const HATCH = '<path d="M1 10 7 2M5 12l8-10M11 12l2-3" stroke="var(--accent)" stroke-width="1.2"/>';

const KEYS: Record<Key, readonly [string, string]> = {
  chunk: ["Chunk", '<rect x="1.5" y="3.5" width="11" height="7" fill="none" stroke="rgb(236 232 223 / 0.5)"/>'],
  kept: ["Retrieved", '<rect x="1.5" y="3.5" width="11" height="7" fill="rgb(79 208 234 / 0.25)" stroke="var(--cyan)"/>'],
  answer: ["Answer", '<rect x="1" y="3" width="12" height="7" fill="rgb(211 223 141 / 0.25)"/><path d="M1 10.5h12" stroke="var(--lime)" stroke-width="1.4"/>'],
  outdated: ["Outdated", '<rect x="1" y="3" width="12" height="7" fill="rgb(245 160 136 / 0.22)"/><path d="M1 10.5h12" stroke="var(--coral)" stroke-width="1.4" stroke-dasharray="3 1.6"/>'],
  shared: ["In two chunks", HATCH],
  repeated: ["Repeated text", HATCH],
  header: ["Added header", '<rect x="1" y="4" width="12" height="6" fill="rgb(195 178 242 / 0.2)"/><path d="M2.5 7h9" stroke="var(--violet)" stroke-width="1.6"/>'],
  parent: ["Parent section", '<rect x="1.5" y="2.5" width="11" height="9" fill="none" stroke="var(--text)" stroke-dasharray="2.6 1.8"/>'],
  match: ["Word of the question", '<path d="M1 10.5h12" stroke="var(--accent)" stroke-width="1.6"/><rect x="1" y="3" width="12" height="7" fill="rgb(255 178 62 / 0.22)"/>'],
  keyword: ["Keyword part", '<path d="M2 3v8M5 3v8M8 3v8M11 3v8" stroke="var(--accent)" stroke-width="1.4"/>'],
  vector: ["Vector part", '<g fill="var(--blue)"><circle cx="3" cy="5" r="1.2"/><circle cx="7" cy="5" r="1.2"/><circle cx="11" cy="5" r="1.2"/><circle cx="3" cy="9" r="1.2"/><circle cx="7" cy="9" r="1.2"/><circle cx="11" cy="9" r="1.2"/></g>'],
  left: ["Left out", '<rect x="1.5" y="3.5" width="11" height="7" fill="none" stroke="var(--muted)" stroke-dasharray="2.6 1.8"/>'],
  question: ["Query vector", '<path d="M7 2v10M2 7h10" stroke="var(--text)" stroke-width="1.6"/>'],
  cut: ["Cut after the top k", '<path d="M0 7h14" stroke="var(--cyan)" stroke-width="1.3" stroke-dasharray="3 2"/>'],
  missed: ["Not retrieved", '<rect x="1.5" y="3.5" width="11" height="7" fill="none" stroke="var(--line-strong)" stroke-dasharray="2.6 1.8"/>'],
};

const SETS: Record<ViewId, readonly Key[]> = {
  path: ["chunk", "kept", "missed", "answer", "outdated", "question"],
  corpus: ["chunk", "kept", "answer", "shared", "header", "parent"],
  index: ["question", "kept", "answer", "outdated"],
  ranking: ["kept", "answer", "outdated", "cut"],
  prompt: ["kept", "left", "answer", "outdated", "repeated"],
};

export interface Legend {
  readonly node: HTMLElement;
  show(view: ViewId): void;
}

export function createLegend(compare: boolean): Legend {
  const node = el("div", "rag-legend");
  const sets = (Object.keys(SETS) as ViewId[]).map((view) => {
    const line = el("p", "rag-keys");
    const keys: readonly Key[] = view === "ranking" && compare ? ["kept", "answer", "match", "keyword", "vector", "outdated"] : SETS[view];
    for (const key of keys) {
      const [label, art] = KEYS[key];
      const item = el("span", "rag-key");
      const svg = document.createElementNS(SVG, "svg");
      svg.setAttribute("viewBox", "0 0 14 14");
      svg.setAttribute("aria-hidden", "true");
      svg.innerHTML = art;
      item.append(svg, label);
      line.append(item);
    }
    node.append(line);
    return { view, line };
  });
  return {
    node,
    show(view) {
      for (const s of sets) s.line.classList.toggle("is-on", s.view === view);
    },
  };
}
