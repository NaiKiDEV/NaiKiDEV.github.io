import type { Layout, Plan } from "./layout.ts";

export interface Clock {
  play(plan: Plan, layout: Layout): void;
  settle(plan: Plan, layout: Layout): void;
  refresh(plan: Plan, layout: Layout): void;
  stop(): void;
}

const HIDDEN = "data-wait";
const SLIDE = 170;

const ease = (t: number): number => 1 - (1 - t) ** 3;
const shareOf = (now: number, from: number, to: number): number => Math.min(Math.max((now - from) / Math.max(to - from, 1), 0), 1);

function show(svg: SVGSVGElement, plan: Plan, { busX, nameX }: Layout, now: number): void {
  for (const element of svg.querySelectorAll<SVGElement>("[data-t], [data-until]")) {
    const { t, until } = element.dataset;
    element.toggleAttribute(HIDDEN, (t !== undefined && Number(t) > now) || (until !== undefined && Number(until) <= now));
  }
  for (const element of svg.querySelectorAll<SVGElement>("[data-slide]")) {
    const at = Number(element.dataset.at);
    const left = 1 - ease(shareOf(now, at, at + SLIDE));
    if (left > 0) element.setAttribute("transform", `translate(${(Number(element.dataset.slide) * left).toFixed(1)} 0)`);
    else element.removeAttribute("transform");
  }
  plan.pulses.forEach(({ from, to, y0, y1 }, k) => {
    const share = shareOf(now, from, to);
    const path = svg.querySelector<SVGElement>(`[data-wire="${k}"]`);
    const dot = svg.querySelector<SVGElement>(`[data-pulse="${k}"]`);
    path?.toggleAttribute(HIDDEN, share <= 0);
    if (share >= 1) path?.removeAttribute("stroke-dasharray");
    else path?.setAttribute("stroke-dasharray", `${share.toFixed(3)} 2`);
    dot?.toggleAttribute(HIDDEN, share <= 0 || share >= 1);
    const down = Math.abs(y1 - y0);
    const gone = share * (down + nameX - busX);
    dot?.setAttribute("cx", (busX + Math.max(gone - down, 0)).toFixed(1));
    dot?.setAttribute("cy", (y0 + Math.sign(y1 - y0) * Math.min(gone, down)).toFixed(1));
  });
}

export function createClock(root: () => SVGSVGElement | null): Clock {
  let frame = 0;
  let now = Infinity;

  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
  };
  const refresh = (plan: Plan, layout: Layout) => {
    const svg = root();
    if (svg) show(svg, plan, layout, now);
  };

  return {
    stop,
    refresh,
    settle(plan, layout) {
      stop();
      now = Infinity;
      refresh(plan, layout);
    },
    play(plan, layout) {
      stop();
      let start = -1;
      now = 0;
      const tick = (time: number) => {
        if (start < 0) start = time;
        now = time - start;
        if (now >= plan.end) now = Infinity;
        refresh(plan, layout);
        frame = now < plan.end ? requestAnimationFrame(tick) : 0;
      };
      refresh(plan, layout);
      frame = requestAnimationFrame(tick);
    },
  };
}
