import { useLayoutEffect, useState, type RefObject } from "react";

export interface MeasuredSize {
  readonly width: number;
  readonly narrow: boolean;
}

export const SERVER_WIDTH = 608;

export function useSize(area: RefObject<HTMLElement | null>): MeasuredSize | null {
  const [size, setSize] = useState<MeasuredSize | null>(null);

  useLayoutEffect(() => {
    const node = area.current;
    if (!node) return;
    const measure = () => {
      const width = node.clientWidth;
      const narrow = getComputedStyle(node).getPropertyValue("--narrow").trim() === "1";
      setSize((before) => (before?.width === width && before.narrow === narrow ? before : { width, narrow }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [area]);

  return size;
}
