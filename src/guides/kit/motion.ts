export function still(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function ease(t: number): number {
  return t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
}

export function tween(ms: number, frame: (t: number) => void, done?: () => void): () => void {
  if (still() || ms <= 0) {
    frame(1);
    done?.();
    return () => undefined;
  }
  let id = 0;
  let start = -1;
  const step = (now: number) => {
    if (start < 0) start = now;
    const t = Math.min(1, (now - start) / ms);
    frame(ease(t));
    if (t < 1) id = requestAnimationFrame(step);
    else done?.();
  };
  id = requestAnimationFrame(step);
  return () => cancelAnimationFrame(id);
}

export interface Stage {
  readonly at: number;
  readonly run: () => void;
}

export function stages(list: readonly Stage[]): () => void {
  const now = still();
  const timers: ReturnType<typeof setTimeout>[] = [];
  for (const stage of list) {
    if (now || stage.at <= 0) stage.run();
    else timers.push(setTimeout(stage.run, stage.at));
  }
  return () => timers.forEach(clearTimeout);
}

export function flash(el: Element | null, ms = 1100): void {
  if (!el || still()) return;
  el.animate([{ backgroundColor: "rgb(255 178 62 / 0.24)" }, { backgroundColor: "rgb(255 178 62 / 0)" }], { duration: ms, easing: "ease-out" });
}

export function runAlong(path: SVGPathElement | null, ms = 200): void {
  if (!path || still()) return;
  for (const running of path.getAnimations()) running.cancel();
  const total = ms + 700;
  path.animate(
    [
      { strokeDashoffset: 1, opacity: 1 },
      { strokeDashoffset: 0, opacity: 1, offset: ms / total },
      { strokeDashoffset: 0, opacity: 0 },
    ],
    { duration: total, easing: "linear" },
  );
}
