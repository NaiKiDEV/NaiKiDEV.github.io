import { trail, type Point } from "./wires.ts";

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly midX: number;
  readonly midY: number;
  readonly width: number;
  readonly height: number;
}

export interface Lead {
  readonly id: string;
  readonly points: readonly Point[] | null;
}

export function boxIn(host: DOMRect, el: Element | null): Box | null {
  if (!el) return null;
  return fit(host, el.getBoundingClientRect());
}

export function textIn(host: DOMRect, el: Element | null): Box | null {
  if (!el) return null;
  const range = document.createRange();
  range.selectNodeContents(el);
  return fit(host, range.getBoundingClientRect());
}

function fit(host: DOMRect, r: DOMRect): Box | null {
  if (r.width === 0 || r.height === 0) return null;
  const left = r.left - host.left;
  const top = r.top - host.top;
  return { left, top, right: left + r.width, bottom: top + r.height, midX: left + r.width / 2, midY: top + r.height / 2, width: r.width, height: r.height };
}

const NS = "http://www.w3.org/2000/svg";

function lead(svg: SVGSVGElement, id: string): SVGGElement {
  const found = svg.querySelector<SVGGElement>(`[data-lead="${id}"]`);
  if (found) return found;
  const g = document.createElementNS(NS, "g");
  g.setAttribute("class", "gd-lead");
  g.dataset.lead = id;
  g.dataset.part = id;
  g.append(document.createElementNS(NS, "path"), document.createElementNS(NS, "circle"));
  svg.append(g);
  return g;
}

export function drawLeads(svg: SVGSVGElement, leads: readonly Lead[], island: Box | null): void {
  if (island)
    for (const gradient of svg.querySelectorAll("linearGradient")) {
      gradient.setAttribute("x1", String(island.left));
      gradient.setAttribute("x2", String(island.right));
    }
  for (const { id, points } of leads) {
    const g = lead(svg, id);
    g.toggleAttribute("data-off", !points);
    if (!points) continue;
    g.querySelector("path")?.setAttribute("d", trail(points));
    const dot = g.querySelector("circle");
    dot?.setAttribute("cx", String(points[0].x));
    dot?.setAttribute("cy", String(points[0].y));
    dot?.setAttribute("r", "2");
  }
}

export function onBoxChange(host: Element, draw: () => void): void {
  let frame = 0;
  const queue = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(draw);
  };
  new ResizeObserver(queue).observe(host);
  void document.fonts?.ready.then(queue);
}
