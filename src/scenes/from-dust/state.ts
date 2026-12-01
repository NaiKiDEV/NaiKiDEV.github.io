export const TIER_COUNT = 14;
export const REALM_FROM = 10;

export const orrery = {
  paused: false,
  implode: 0,
};

export const ledger = {
  drain: 0,
  surge: 0,
};

export const ledgerBase = Array.from({ length: TIER_COUNT }, (_, i) => 1.55 - i * 0.085);

export const economy = {
  sweep: false,
};

export function resetFromDust(): void {
  orrery.paused = false;
  orrery.implode = 0;
  ledger.drain = 0;
  ledger.surge = 0;
  economy.sweep = false;
}
