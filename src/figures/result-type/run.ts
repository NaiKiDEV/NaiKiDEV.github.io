import { pointAlong, type Leg, type Route } from "./layout.ts";

const HIDDEN = "data-wait";

export interface Run {
  stop(): void;
}

function place(token: SVGElement, leg: Leg, now: number): void {
  const [x, y] = pointAlong(leg.points, (now - leg.from) / Math.max(leg.to - leg.from, 1));
  token.setAttribute("cx", x.toFixed(1));
  token.setAttribute("cy", y.toFixed(1));
}

export function show(svg: SVGSVGElement, route: Route, now: number): void {
  for (const element of svg.querySelectorAll<SVGElement>("[data-t]")) {
    element.toggleAttribute(HIDDEN, Number(element.dataset.t) > now);
  }
  route.legs.forEach((leg, k) => {
    const path = svg.querySelector<SVGPathElement>(`[data-leg="${k}"]`);
    if (!path) return;
    const share = (now - leg.from) / Math.max(leg.to - leg.from, 1);
    if (share >= 1) path.removeAttribute("stroke-dasharray");
    else path.setAttribute("stroke-dasharray", `${Math.max(share, 0).toFixed(3)} 2`);
    path.toggleAttribute(HIDDEN, share <= 0);
  });
  const token = svg.querySelector<SVGElement>("[data-token]");
  if (!token) return;
  const next = route.legs.findIndex((leg) => leg.to > now);
  const leg = route.legs[next < 0 ? route.legs.length - 1 : next];
  if (!leg) return;
  place(token, leg, now);
  token.toggleAttribute(HIDDEN, now < leg.from);
}

export function run(svg: SVGSVGElement, route: Route, from: number): Run {
  let frame = 0;
  let start = -1;
  const tick = (time: number) => {
    if (start < 0) start = time;
    const now = from + (time - start);
    show(svg, route, now);
    frame = now < route.end ? requestAnimationFrame(tick) : 0;
  };
  show(svg, route, from);
  frame = requestAnimationFrame(tick);
  return { stop: () => cancelAnimationFrame(frame) };
}
