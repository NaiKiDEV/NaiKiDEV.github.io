import type { Tone } from "../../kit/source";

interface Cue {
  readonly t: number;
  readonly tone: Tone;
  readonly refs: readonly string[];
}

const MS_PER_SECOND = 300;
const still = window.matchMedia("(prefers-reduced-motion: reduce)");

function flash({ refs, tone }: Cue): void {
  for (const ref of refs) {
    for (const line of document.querySelectorAll<HTMLElement>(`[data-ref="${CSS.escape(ref)}"]`)) {
      line.classList.remove("is-cue");
      void line.offsetWidth;
      line.dataset.cue = tone;
      line.classList.add("is-cue");
    }
  }
}

function mount(figure: HTMLElement): void {
  const length = Number(figure.dataset.scene);
  const cues = JSON.parse(figure.querySelector("script")?.textContent ?? "[]") as readonly Cue[];
  const cells = [...figure.querySelectorAll<HTMLElement>(".rp-cell, .rp-front > svg")];
  const head = figure.querySelector<HTMLElement>(".rp-playhead");
  const duration = (length / 1000) * MS_PER_SECOND;
  let running: readonly Animation[] = [];
  let timers: readonly number[] = [];

  const stop = () => {
    for (const animation of running) animation.cancel();
    for (const timer of timers) window.clearTimeout(timer);
    running = [];
    timers = [];
  };

  const play = () => {
    stop();
    if (still.matches) return;
    const timing = { duration, easing: "linear" };
    running = [
      ...cells.map((cell) => cell.animate([{ clipPath: "inset(-20px 100% -20px -20px)" }, { clipPath: "inset(-20px 0% -20px -20px)" }], timing)),
      ...(head ? [head.animate([{ transform: "translateX(0)", opacity: 1 }, { transform: "translateX(100%)", opacity: 1 }], timing)] : []),
    ];
    timers = cues.map((cue) => window.setTimeout(() => flash(cue), (cue.t / length) * duration));
  };

  figure.querySelector(".rp-replay")?.addEventListener("click", play);
  if (still.matches) return;
  let played = false;
  new IntersectionObserver(
    ([entry]) => {
      if (!entry) return;
      if (!entry.isIntersecting) stop();
      else if (!played && entry.intersectionRatio >= 0.6) {
        played = true;
        play();
      }
    },
    { threshold: [0, 0.6] },
  ).observe(figure);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stop();
  });
}

export function mountScenes(): void {
  for (const figure of document.querySelectorAll<HTMLElement>("[data-scene]")) mount(figure);
}
