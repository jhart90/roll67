// Gadgets: gear with a button of its own.
//
// Matched by the name in the inventory row, the same way the Holo-Projector
// is, so a device somebody typed onto a sheet by hand works exactly like one
// added from the compendium. The row keeps two things: `usesSpent` (counted UP
// from nothing, so a row that has never heard of charges is simply unused) and
// whatever the device has stored (`scanned`).

import type { SheetData } from '../types.js';
import { num, str } from './types.js';

export type GadgetId = 'signet' | 'vox' | 'rapport' | 'knot' | 'lens' | 'olive';
/** 'scan' loads the Signet Emulator; everything else is a plain use. */
export type GadgetVerb = 'use' | 'scan';

export interface GadgetSpec {
  id: GadgetId;
  name: string;
  match: RegExp;
  icon: string;
  /** What the main button says. */
  action: string;
  tip: string;
  /** Uses before it is spent; null = as often as you like. */
  uses: number | null;
  /** The item itself is used up, rather than its charges. */
  consumed?: boolean;
  /** It works on the ground around the user, so their token must be placed. */
  needsToken?: boolean;
  /** Placeholder for the line of text this device wants, if it wants one. */
  asks?: string;
}

/** Augur's Lens reach, in tabletop inches (one tile each). */
export const LENS_RANGE = 6;
/** The Emergency Olive's cloud: a Medium-sized patch, for three rounds. */
export const OLIVE_RADIUS = 2;
export const OLIVE_ROUNDS = 3;

export const GADGETS: GadgetSpec[] = [
  {
    id: 'signet', name: 'Imperial Signet Emulator', match: /signet emulator/i, icon: '💍', action: 'Stamp a seal', uses: 3,
    tip: 'Stamps a perfect copy of the seal it last scanned. Three stamps.', asks: 'Sealing what?',
  },
  {
    id: 'vox', name: 'Vox Populi', match: /vox populi/i, icon: '🎭', action: 'Project voices', uses: 2,
    tip: 'Throws a convincing crowd reaction or a distant voice. Twice per mission.', asks: 'What does the crowd say?',
  },
  {
    id: 'rapport', name: 'Equine Rapport Interface', match: /equine rapport/i, icon: '🐴', action: 'Commune', uses: null,
    tip: 'Trades basic emotions and intentions with the horse wearing it.', asks: 'What do you convey to the horse?',
  },
  {
    id: 'knot', name: 'Neptune’s Knot', match: /neptune.?s knot/i, icon: '🪢', action: 'Bind', uses: null,
    tip: 'Holds two objects together with extraordinary strength, for a while.', asks: 'What to what?',
  },
  {
    id: 'lens', name: 'Augur’s Lens', match: /augur.?s lens/i, icon: '🔮', action: 'Scan', uses: 3, needsToken: true,
    tip: `Reveals concealed electronics and anomalous technology within ${LENS_RANGE}″. Three scans. The DM is told what is in range and says what you see.`,
  },
  {
    id: 'olive', name: 'The Emergency Olive', match: /emergency olive/i, icon: '🫒', action: 'Burst into mist', uses: 1, consumed: true, needsToken: true,
    tip: `Mist covers ${OLIVE_RADIUS}″ around you for ${OLIVE_ROUNDS} rounds: −4 to shoot into, out of or through it. Single use.`,
  },
];

export function gadgetFor(row: SheetData | undefined): GadgetSpec | undefined {
  const name = row ? str(row, 'name', '') : '';
  return name ? GADGETS.find((g) => g.match.test(name)) : undefined;
}

/** Uses left on this row, or null when it never runs out. */
export function gadgetUsesLeft(spec: GadgetSpec, row: SheetData): number | null {
  const qty = Math.max(0, num(row, 'qty', 1));
  if (spec.consumed) return qty;
  if (spec.uses === null) return qty > 0 ? null : 0;
  return Math.max(0, spec.uses * qty - Math.max(0, num(row, 'usesSpent', 0)));
}

/** Why this device cannot do that right now, or null when it can. */
export function gadgetBlocked(spec: GadgetSpec, row: SheetData, verb: GadgetVerb = 'use'): string | null {
  if (verb === 'scan') return spec.id === 'signet' ? null : `${spec.name} does not scan.`;
  if (gadgetUsesLeft(spec, row) === 0) return spec.consumed ? `${spec.name} has been used.` : `${spec.name} has no uses left.`;
  if (spec.id === 'signet' && !str(row, 'scanned', '').trim()) return 'Scan an official seal first.';
  return null;
}

/** The row after one use. */
export function spendGadget(spec: GadgetSpec, row: SheetData): SheetData {
  if (spec.consumed) return { ...row, qty: Math.max(0, num(row, 'qty', 1) - 1) };
  if (spec.uses === null) return row;
  return { ...row, usesSpent: Math.max(0, num(row, 'usesSpent', 0)) + 1 };
}

const TECH = /holo|electronic|sensor|nanot|anomal|futur|chrono|temporal|cyber|circuit|transmitter|drone|laser|plasma|neural|implant|android|robot|emulator|interface|scanner/i;
const asText = (v: unknown): string => (typeof v === 'string' ? v : '');

/**
 * Things on a sheet or in a chest that sound like technology, by name. A hint
 * for the DM reading the Lens's report, not a ruling: a name that gives
 * nothing away is still theirs to reveal.
 */
export function techHints(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  return (items as SheetData[])
    .filter((i) => i && TECH.test(`${asText(i.name)} ${asText(i.notes)}`))
    .map((i) => asText(i.name)).filter(Boolean);
}
