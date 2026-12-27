import type { InstrumentHost } from "../kit/types.ts";

function field(file: string): HTMLTextAreaElement | null {
  return document.querySelector<HTMLTextAreaElement>(`[data-file="${CSS.escape(file)}"] [data-input]`);
}

export function markLines(host: InstrumentHost, file: string, lines: readonly number[], stay: boolean): void {
  const input = stay ? field(file) : null;
  const top = input?.scrollTop ?? 0;
  host.mark(file, lines);
  if (input && input.scrollTop !== top) input.scrollTop = top;
}

export function onCaret(file: string, fn: (line: number) => void): void {
  document.addEventListener("selectionchange", () => {
    const input = field(file);
    if (!input || document.activeElement !== input) return;
    fn(input.value.slice(0, input.selectionStart).split("\n").length);
  });
}
