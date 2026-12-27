import { useEffect, useRef, type RefObject } from "react";

export function useSeen(ref: RefObject<HTMLElement | null>, threshold: number, onFirst: () => void, onChange: (visible: boolean) => void): void {
  const handlers = useRef({ onFirst, onChange });
  handlers.current = { onFirst, onChange };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let seen = false;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[entries.length - 1];
        const tall = entry.rootBounds !== null && entry.intersectionRect.height >= entry.rootBounds.height * 0.5;
        if (!seen && entry.isIntersecting && (entry.intersectionRatio >= threshold || tall)) {
          seen = true;
          handlers.current.onFirst();
        }
        handlers.current.onChange(entry.isIntersecting);
      },
      { threshold: [0, 0.2, threshold, 1] },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, threshold]);
}
