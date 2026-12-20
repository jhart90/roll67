// SWADE Edges the engine plays for itself.
//
// An Edge that only nudges one number (Alertness, Block) lives in its row's
// bonus columns. The ones here DO something — they change which penalties
// count, what a Joker is worth, or who a swing hits — so they are matched by
// name, which is what the compendium and both wizards write onto the sheet.
// Pure rules only: who has acted and which card is up is the server's to know.

import type { SheetData, Token } from '../types.js';
import { hexDistance } from '../hex/coords.js';
import { rows, str } from './types.js';

export function hasEdge(sheet: SheetData, name: string): boolean {
  const want = name.toLowerCase();
  return rows(sheet, 'edges').some((e) => str(e, 'name', '').trim().toLowerCase() === want);
}

/** Points of Wound penalty this character ignores. The improved Edge replaces
 *  the first rather than stacking with it. */
export function woundPenaltyIgnored(sheet: SheetData): number {
  return hasEdge(sheet, 'Improved Nerves of Steel') ? 2 : hasEdge(sheet, 'Nerves of Steel') ? 1 : 0;
}

/** Iron Jaw's +2 to Soak. */
export function soakBonus(sheet: SheetData): number {
  return hasEdge(sheet, 'Iron Jaw') ? 2 : 0;
}

/** A Joker's double damage: Dead Shot at range, Mighty Blow hand to hand. */
export function jokerDoubleEdge(sheet: SheetData, ranged: boolean): string | null {
  const name = ranged ? 'Dead Shot' : 'Mighty Blow';
  return hasEdge(sheet, name) ? name : null;
}

/** The Edge that makes a second weapon's attack free of the Multi-Action
 *  penalty: Two-Fisted hand to hand, Two-Gun Kid at range. */
export function offHandEdge(sheet: SheetData, ranged: boolean): string | null {
  const name = ranged ? 'Two-Gun Kid' : 'Two-Fisted';
  return hasEdge(sheet, name) ? name : null;
}

/** Total penalty in a list of modifier tags ("−2 Dim light", "+1 Gang Up"). */
export function penaltiesIn(tags: string[]): number {
  return tags.reduce((sum, t) => {
    const m = /^[−-](\d+)/.exec(t.trim());
    return m && !/ignored/i.test(t) ? sum + Number(m[1]) : sum;
  }, 0);
}

/** Calculating: on an Action Card of Five or lower, ignore up to two points of
 *  penalties. Returns how many points come back (0 when it does not apply). */
export function calculatingOffset(sheet: SheetData, cardRank: number | undefined, penaltyTags: string[]): number {
  if (cardRank === undefined || cardRank > 5 || !hasEdge(sheet, 'Calculating')) return 0;
  return Math.min(2, penaltiesIn(penaltyTags));
}

// ---------- Sweep ----------

/** The to-hit penalty a Sweep carries for this character, or null when they
 *  do not have the Edge. */
export function sweepPenalty(sheet: SheetData): number | null {
  return hasEdge(sheet, 'Improved Sweep') ? 0 : hasEdge(sheet, 'Sweep') ? -2 : null;
}

type SweepToken = Pick<Token, 'id' | 'mapId' | 'q' | 'r' | 'size' | 'layer' | 'characterId' | 'bar' | 'conditions' | 'mountedOn'>;

/**
 * Everyone a Sweep would hit: every target within the weapon's Reach, friends
 * as well as foes. Left out: scenery (a token with nothing to damage), anyone
 * already Incapacitated, the DM's hidden layer, and whatever the sweeper is
 * riding or sharing a hex with.
 */
export function sweepCaught<T extends SweepToken>(
  src: SweepToken, all: T[], rangeFt: number, feetPerHex: number,
): T[] {
  const reach = Math.max(1, Math.ceil(rangeFt / (feetPerHex > 0 ? feetPerHex : 5)));
  return all.filter((t) => {
    if (t.id === src.id || t.mapId !== src.mapId || t.layer === 'gm') return false;
    if (!t.characterId && !t.bar) return false;
    if (t.id === src.mountedOn || t.mountedOn === src.id) return false;
    if ((t.conditions ?? []).includes('incapacitated')) return false;
    const dist = hexDistance({ q: src.q, r: src.r }, { q: t.q, r: t.r });
    return dist > 0 && dist <= reach + (t.size >= 3 ? 1 : 0) + (src.size >= 3 ? 1 : 0);
  });
}

/** Why a Sweep is not worth offering right now, or null when it is. One target
 *  is an ordinary attack without the penalty, so it takes two. */
export function sweepBlocked(caught: number, alreadySwept: boolean): string | null {
  if (alreadySwept) return 'Already swept this turn — once per turn.';
  if (caught === 0) return 'Nobody is within reach.';
  if (caught === 1) return 'Only one target within reach — an ordinary attack hits them without the Sweep penalty.';
  return null;
}
