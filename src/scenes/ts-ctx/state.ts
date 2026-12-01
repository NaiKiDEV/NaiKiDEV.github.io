export const clock = { phase: 0 };

export const signals = { valueHits: 0, rootMisses: 0 };

export function resetState(): void {
  signals.valueHits = 0;
  signals.rootMisses = 0;
}
