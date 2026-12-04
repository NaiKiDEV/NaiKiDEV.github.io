import { prefersReducedMotion } from "./windows";

interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

interface Seen {
  readonly box: Box;
  readonly opacity: number;
}

const GLIDE_MS = 560;
const ENTER_MS = 420;
const ENTER_DELAY_MS = 110;
const LEAVE_MS = 200;
const FRAMES = 18;
const EPSILON = 0.5;
const EASE = "cubic-bezier(0.16, 1, 0.3, 1)";

function easeOut(t: number): number {
  return 1 - Math.pow(1 - t, 4);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function isShown(el: HTMLElement): boolean {
  const style = getComputedStyle(el);
  return style.visibility === "visible" && Number(style.opacity) > 0.01;
}

export function createSlots(frame: HTMLElement, windows: readonly HTMLElement[]): (apply: () => void) => void {
  const running = new Map<HTMLElement, Animation[]>();

  function boxOf(el: HTMLElement): Box {
    const r = el.getBoundingClientRect();
    const f = frame.getBoundingClientRect();
    return { x: r.left - f.left, y: r.top - f.top, w: r.width, h: r.height };
  }

  function track(el: HTMLElement, animations: Animation[]): void {
    running.set(el, [...(running.get(el) ?? []), ...animations]);
    const last = animations.at(-1);
    if (last) last.onfinish = () => settle(el);
  }

  function settle(el: HTMLElement): void {
    for (const a of running.get(el) ?? []) a.cancel();
    running.delete(el);
    el.classList.remove("is-leaving");
    el.style.removeProperty("top");
    el.style.removeProperty("height");
  }

  function glide(el: HTMLElement, from: Box, to: Box): void {
    const sx = from.w / to.w;
    const sy = from.h / to.h;
    const dx = from.x - to.x;
    const dy = from.y - to.y;
    if (Math.abs(dx) < EPSILON && Math.abs(dy) < EPSILON && Math.abs(from.w - to.w) < EPSILON && Math.abs(from.h - to.h) < EPSILON) return;
    const children = Array.from(el.children).filter((c): c is HTMLElement => c instanceof HTMLElement);
    const outer: Keyframe[] = [];
    const inner: Keyframe[][] = children.map(() => []);
    for (let i = 0; i <= FRAMES; i += 1) {
      const offset = i / FRAMES;
      const p = easeOut(offset);
      const kx = lerp(sx, 1, p);
      const ky = lerp(sy, 1, p);
      outer.push({ offset, transform: `translate(${lerp(dx, 0, p)}px, ${lerp(dy, 0, p)}px) scale(${kx}, ${ky})` });
      children.forEach((child, c) => {
        const tx = child.offsetLeft / kx - child.offsetLeft;
        const ty = child.offsetTop / ky - child.offsetTop;
        inner[c]?.push({ offset, transform: `translate(${tx}px, ${ty}px) scale(${1 / kx}, ${1 / ky})` });
      });
    }
    const timing: KeyframeAnimationOptions = { duration: GLIDE_MS, easing: "linear" };
    track(el, [
      ...children.map((child, c) => {
        child.style.transformOrigin = "0 0";
        return child.animate(inner[c] ?? [], timing);
      }),
      el.animate(outer, timing),
    ]);
  }

  function enter(el: HTMLElement, opacity: number): void {
    track(el, [
      el.animate(
        [
          { opacity, transform: "translateY(14px) scale(0.985)" },
          { opacity: 1, transform: "none" },
        ],
        { duration: ENTER_MS, delay: opacity > 0 ? 0 : ENTER_DELAY_MS, easing: EASE, fill: "backwards" },
      ),
    ]);
  }

  function leave(el: HTMLElement, seen: Seen): void {
    el.classList.add("is-leaving");
    el.style.top = `${seen.box.y}px`;
    el.style.height = `${seen.box.h}px`;
    track(el, [
      el.animate(
        [
          { opacity: seen.opacity, visibility: "visible" },
          { opacity: 0, visibility: "visible" },
        ],
        { duration: LEAVE_MS, easing: "ease-out" },
      ),
    ]);
  }

  return (apply) => {
    const before = new Map<HTMLElement, Seen>();
    for (const el of windows) {
      if (isShown(el)) before.set(el, { box: boxOf(el), opacity: Number(getComputedStyle(el).opacity) });
    }
    for (const el of windows) settle(el);
    apply();
    if (prefersReducedMotion()) return;
    for (const el of windows) {
      const seen = before.get(el);
      const shown = isShown(el);
      if (seen && shown) glide(el, seen.box, boxOf(el));
      else if (shown) enter(el, 0);
      else if (seen) leave(el, seen);
    }
  };
}
