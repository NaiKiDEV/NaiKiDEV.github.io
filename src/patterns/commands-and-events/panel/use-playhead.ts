import { useEffect, useRef, useState } from "react";
import type { Entry } from "../example/kernel/timeline";
import { prefersReducedMotion } from "../../../pattern-kit/windows";
import { lengthOf } from "./benches.ts";
import type { Derived } from "./rows.ts";

const BEHIND = 12;
const FAR_BEHIND = 26;

interface Head {
  readonly run: unknown;
  readonly entry: Entry | null;
}

export function usePlayhead(run: unknown, entries: readonly Entry[], derived: Derived): number {
  const [head, setHead] = useState<Head>(() => ({ run, entry: entries.at(-1) ?? null }));
  const movedAt = useRef(0);
  const last = entries.length - 1;
  const cursor = head.run === run && head.entry ? entries.lastIndexOf(head.entry) : -1;

  useEffect(() => {
    if (cursor >= last) return;
    if (prefersReducedMotion()) {
      setHead({ run, entry: entries[last] ?? null });
      return;
    }
    const shown = entries[cursor];
    const behind = last - cursor;
    const pace = behind > FAR_BEHIND ? 0.4 : behind > BEHIND ? 0.7 : 1;
    const hold = shown ? lengthOf(shown, derived) * pace : 0;
    const timer = window.setTimeout(
      () => {
        movedAt.current = performance.now();
        setHead({ run, entry: entries[cursor + 1] ?? null });
      },
      Math.max(movedAt.current + hold - performance.now(), 0),
    );
    return () => window.clearTimeout(timer);
  }, [run, cursor, last]);

  return cursor;
}
