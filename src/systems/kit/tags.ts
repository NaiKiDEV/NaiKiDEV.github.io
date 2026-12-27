import { mix } from "./ease";
import type { LabelPlace } from "./labels";

interface Tag {
  el: HTMLElement;
  width: number;
  height: number;
  from: { x: number; y: number };
  to: { x: number; y: number };
  now: { x: number; y: number };
  shown: boolean;
}

export interface TagSet {
  size(id: string): { width: number; height: number } | null;
  measure(): void;
  show(present: ReadonlySet<string>): void;
  aim(places: ReadonlyMap<string, LabelPlace>, snap: boolean): void;
  glide(share: number): void;
}

export function createTags(elements: ReadonlyMap<string, HTMLElement>): TagSet {
  const tags = new Map<string, Tag>();
  for (const [id, el] of elements) tags.set(id, { el, width: 0, height: 0, from: { x: 0, y: 0 }, to: { x: 0, y: 0 }, now: { x: NaN, y: NaN }, shown: false });
  const fresh = new Set<string>();

  function move(tag: Tag, x: number, y: number): void {
    const [rx, ry] = [Math.round(x), Math.round(y)];
    if (rx === tag.now.x && ry === tag.now.y) return;
    tag.now = { x: rx, y: ry };
    tag.el.style.transform = `translate3d(${rx}px, ${ry}px, 0)`;
  }

  return {
    size: (id) => tags.get(id) ?? null,
    measure() {
      for (const tag of tags.values()) {
        const body = tag.el.firstElementChild;
        if (!(body instanceof HTMLElement)) continue;
        tag.width = body.offsetWidth;
        tag.height = body.offsetHeight;
      }
    },
    show(present) {
      for (const [id, tag] of tags) {
        const shown = present.has(id);
        if (shown === tag.shown) continue;
        tag.shown = shown;
        tag.el.classList.toggle("is-shown", shown);
        if (shown) fresh.add(id);
      }
    },
    aim(places, snap) {
      for (const [id, tag] of tags) {
        const place = places.get(id);
        if (!place) continue;
        const jump = snap || !tag.shown || fresh.has(id) || Number.isNaN(tag.now.x);
        tag.to = { x: place.x, y: place.y };
        tag.from = jump ? tag.to : { ...tag.now };
        if (jump) move(tag, place.x, place.y);
      }
      fresh.clear();
    },
    glide(share) {
      for (const tag of tags.values()) if (tag.shown) move(tag, mix(tag.from.x, tag.to.x, share), mix(tag.from.y, tag.to.y, share));
    },
  };
}
