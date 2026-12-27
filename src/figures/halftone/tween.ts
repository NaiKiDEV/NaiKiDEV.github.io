export type Stop = () => void;

export const easeOut = (t: number): number => 1 - (1 - t) ** 3;

export const easeInOut = (t: number): number => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);

export function play(ms: number, step: (t: number) => void): Stop {
  if (ms <= 0) {
    step(1);
    return () => {};
  }
  let frame = 0;
  let start = -1;
  const tick = (now: number) => {
    if (start < 0) start = now;
    const t = Math.min((now - start) / ms, 1);
    frame = t < 1 ? requestAnimationFrame(tick) : 0;
    step(t);
  };
  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}

export function onceSeen(element: Element, share: number, seen: () => void): Stop {
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      seen();
    },
    { threshold: share },
  );
  observer.observe(element);
  return () => observer.disconnect();
}
