import type { Tone } from "./source";

export interface Hit {
  readonly refs: readonly string[];
  readonly tone: Tone;
}

const HIT_EVENT = "reading:hit";

export function emitHit(hit: Hit): void {
  if (hit.refs.length === 0) return;
  window.dispatchEvent(new CustomEvent<Hit>(HIT_EVENT, { detail: hit }));
}

export function bindHits(root: ParentNode = document): () => void {
  let marked: readonly HTMLElement[] = [];

  const onHit = (event: Event) => {
    const { refs, tone } = (event as CustomEvent<Hit>).detail;
    for (const line of marked) {
      delete line.dataset.hit;
      line.classList.remove("is-flash");
    }
    marked = refs.flatMap((ref) => [...root.querySelectorAll<HTMLElement>(`[data-ref="${CSS.escape(ref)}"]`)]);
    for (const line of marked) {
      line.dataset.hit = tone;
      void line.offsetWidth;
      line.classList.add("is-flash");
    }
  };

  window.addEventListener(HIT_EVENT, onHit);
  return () => window.removeEventListener(HIT_EVENT, onHit);
}
