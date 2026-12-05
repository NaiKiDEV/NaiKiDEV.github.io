import type { ScreenInsets } from "../../scene/types";
import type { Layout } from "./types";
import type { View } from "./view";
import { wireKey } from "./wires";

export function createFlatView(svg: SVGSVGElement, tags: ReadonlyMap<string, HTMLElement>, insets: () => ScreenInsets): View {
  const present = new Set<string>();
  const anchors = new Map<string, { x: number; y: number }>();
  svg.querySelectorAll<SVGGElement>("[data-piece]").forEach((g) => {
    anchors.set(g.dataset.piece ?? "", { x: Number(g.dataset.x), y: Number(g.dataset.y) });
  });

  function fit(box: ScreenInsets): void {
    const host = svg.parentElement;
    const plan = svg.viewBox.baseVal;
    if (!host || plan.width === 0 || plan.height === 0) return;
    const width = host.clientWidth - box.left - box.right;
    const height = host.clientHeight - box.top - box.bottom;
    const tall = plan.height > plan.width && (width * plan.height) / plan.width > height;
    const fitted = (height * plan.width) / plan.height;
    svg.style.width = tall ? `${fitted}px` : "";
    svg.style.height = tall ? `${height}px` : "";
    if (tall) svg.style.left = `${box.left + (width - fitted) / 2}px`;
  }

  function place(): void {
    const box = insets();
    svg.style.inset = `${box.top}px ${box.right}px ${box.bottom}px ${box.left}px`;
    fit(box);
    const rect = svg.getBoundingClientRect();
    const host = svg.parentElement?.getBoundingClientRect();
    const view = svg.viewBox.baseVal;
    if (!host || view.width === 0 || rect.width === 0) return;
    const scale = Math.min(rect.width / view.width, rect.height / view.height);
    const ox = rect.left - host.left + (rect.width - view.width * scale) / 2;
    const oy = rect.top - host.top + (rect.height - view.height * scale) / 2;
    for (const [id, el] of tags) {
      const a = anchors.get(id);
      const shown = present.has(id) && a !== undefined;
      el.classList.toggle("is-shown", shown);
      if (a) el.style.transform = `translate3d(${Math.round(ox + (a.x - view.x) * scale)}px, ${Math.round(oy + (a.y - view.y) * scale)}px, 0)`;
    }
  }

  return {
    setLayout(layout: Layout) {
      present.clear();
      for (const id of layout.pieces) present.add(id);
      const wires = new Set(layout.wires.map(([a, b]) => wireKey(a, b)));
      svg.querySelectorAll<SVGElement>("[data-piece]").forEach((g) => g.classList.toggle("is-on", present.has(g.dataset.piece ?? "")));
      svg.querySelectorAll<SVGElement>("[data-wire]").forEach((w) => w.classList.toggle("is-on", wires.has(w.dataset.wire ?? "")));
      place();
    },
    setHot(ids) {
      svg.querySelectorAll<SVGElement>("[data-piece]").forEach((g) => g.classList.toggle("is-hot", ids.has(g.dataset.piece ?? "")));
    },
    attach() {},
    frame() {},
    resize: place,
    dispose() {},
  };
}
