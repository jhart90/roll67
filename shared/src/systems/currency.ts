import type { GameSystem } from '../types.js';

export interface Currency {
  /** Sheet field id the money is stored under. */
  id: string;
  label: string;
}

/** Currencies tracked on each system's character sheet (shop price columns). */
export const CURRENCIES: Record<GameSystem, Currency[]> = {
  dnd5e: [
    { id: 'cp', label: 'Copper (cp)' },
    { id: 'sp', label: 'Silver (sp)' },
    { id: 'ep', label: 'Electrum (ep)' },
    { id: 'gp', label: 'Gold (gp)' },
    { id: 'pp', label: 'Platinum (pp)' },
  ],
  swn: [{ id: 'credits', label: 'Credits' }],
  swade: [{ id: 'dollars', label: 'Currency ($)' }],
  // A community rebuilding after the collapse trades in goods, not coin.
  quietyear: [],
};

export function currenciesFor(system: GameSystem): Currency[] {
  return CURRENCIES[system];
}

/** Normalize a stored shop currency to a valid sheet field id for this system. */
export function normalizeCurrency(system: GameSystem, currency: string | undefined): string {
  const valid = new Set(CURRENCIES[system].map((c) => c.id));
  if (currency && valid.has(currency)) return currency;
  if (currency === 'cr') return 'credits'; // legacy default
  return system === 'swn' ? 'credits' : system === 'swade' ? 'dollars' : 'gp';
}

/** Money to two places. Purses and prices can hold fractions — a tax leaves
 *  halves behind — and adding them up must not leave 18.150000000000002. */
export function roundMoney(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** A shop's tax rate as it may be stored: 0 to 100 percent. */
export function clampTaxPct(n: unknown): number {
  const v = Number(n);
  return Number.isFinite(v) ? Math.min(100, Math.max(0, roundMoney(v))) : 0;
}

/** What an item really costs at the till, tax included and fractions kept. */
export function shopTotal(price: number, taxPct: number | undefined): number {
  return roundMoney(price * (1 + clampTaxPct(taxPct ?? 0) / 100));
}
