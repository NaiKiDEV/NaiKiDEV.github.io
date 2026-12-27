export interface Spacing {
  readonly step: number;
  readonly perMs: number;
  readonly quiet: number;
  readonly cap: number;
}

export interface Stop {
  readonly at: number;
  readonly gap: number;
  readonly wait: number;
  readonly cut: boolean;
}

export function gapFor(wait: number, spacing: Spacing): { readonly gap: number; readonly cut: boolean } {
  if (wait < spacing.quiet) return { gap: 0, cut: false };
  const gap = wait * spacing.perMs;
  return gap > spacing.cap ? { gap: spacing.cap, cut: true } : { gap, cut: false };
}

export function spread(times: readonly number[], spacing: Spacing): Stop[] {
  let at = 0;
  return times.map((time, i) => {
    const wait = i === 0 ? 0 : Math.max(time - (times[i - 1] ?? time), 0);
    const { gap, cut } = gapFor(wait, spacing);
    at += gap + spacing.step;
    return { at, gap, wait, cut };
  });
}
