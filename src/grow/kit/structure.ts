import { NARROW, WIDE } from "./layout";
import { boxAt, drawStructure, filmOf, planOf, type Drawing, type Plan } from "./structure-view";

const RUN_MS = 2_400;
const HOLD_MS = 450;
const MAX_STEP_MS = 64;

const phone = window.matchMedia("(max-width: 720px)");
const still = window.matchMedia("(prefers-reduced-motion: reduce)");

function mount(root: HTMLElement): void {
  const canvas = root.querySelector("canvas");
  const data = root.querySelector<HTMLScriptElement>("script[type='application/json']");
  const ctx = canvas?.getContext("2d");
  if (!canvas || !ctx || !data?.textContent) return;
  const drawing = JSON.parse(data.textContent) as Drawing;
  const film = filmOf(drawing);
  const tags = [...root.querySelectorAll<HTMLElement>("[data-file]")];
  const buttons = [...root.querySelectorAll<HTMLButtonElement>("[data-side]")];
  let plan: Plan | null = null;
  let p = 1;
  let goal = 1;
  let handle = 0;
  let last = 0;

  function place(): void {
    if (!plan) return;
    for (const tag of tags) {
      const name = tag.dataset.file ?? "";
      const ghost = plan.ghosts.find((g) => g.name === name);
      const shown = ghost && p > 0.36 ? { box: ghost, alpha: Math.min(1, (p - 0.36) / 0.2) } : boxAt(plan, name, p);
      if (!shown) continue;
      tag.style.transform = `translate(${shown.box.x.toFixed(1)}px, ${(shown.box.y - plan.grid.head).toFixed(1)}px)`;
      tag.style.width = `${shown.box.w.toFixed(1)}px`;
      tag.style.opacity = shown.alpha.toFixed(2);
      tag.dataset.at = p < 0.5 ? "before" : "after";
    }
  }

  function paint(): void {
    if (!plan || !canvas || !ctx) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, canvas.width / ratio, canvas.height / ratio);
    drawStructure(ctx, film, plan, p);
    place();
  }

  function step(now: number): void {
    const by = Math.min(now - last, MAX_STEP_MS) / RUN_MS;
    last = now;
    p = goal > p ? Math.min(goal, p + by) : Math.max(goal, p - by);
    paint();
    handle = p === goal ? 0 : requestAnimationFrame(step);
  }

  function go(next: 0 | 1): void {
    goal = next;
    for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.side === (next ? "after" : "before")));
    if (still.matches) {
      cancelAnimationFrame(handle);
      handle = 0;
      p = next;
      paint();
      return;
    }
    if (handle !== 0 || p === goal) return;
    last = performance.now();
    handle = requestAnimationFrame(step);
  }

  for (const button of buttons) button.addEventListener("click", () => go(button.dataset.side === "before" ? 0 : 1));

  new ResizeObserver(([entry]) => {
    if (!entry) return;
    const width = Math.round(entry.contentRect.width);
    const height = Math.round(entry.contentRect.height);
    if (width === 0) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    plan = planOf(drawing, phone.matches ? NARROW : WIDE, width);
    root.classList.add("is-live");
    paint();
  }).observe(canvas);

  if (!drawing.before || still.matches) return;
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      observer.disconnect();
      p = 0;
      paint();
      window.setTimeout(() => {
        if (goal === 1) go(1);
      }, HOLD_MS);
    },
    { threshold: 0.55 },
  );
  observer.observe(canvas);
}

export function mountStructures(): void {
  for (const root of document.querySelectorAll<HTMLElement>("[data-structure]")) mount(root);
}
