// Savage Worlds Adventure Edition (SWADE). Traits are die types (d4–d12)
// rather than scores: a trait roll is that die, acing (exploding) on its max,
// vs target number 4 — Wild Cards also roll a d6 wild die and keep the best
// (the roller's `best(1d8!, 1d6!)` form). The VTT engine's AC slot carries
// derived Parry (melee/ranged attacks target it) and its HP pool stands in
// for the wound track — Wounds/Fatigue are tracked on the sheet and feed the
// standard −1/level penalty into every trait roll.

import type { DieRoll, Hex, SheetData, VisionStats } from '../types.js';
import { ACE_STYLES, CONCEPT_MAX_LEN } from '../types.js';
import { CALIBERS_SWADE, CALIBER_LABELS } from '../data/contentSwade.js';
import { woundPenaltyIgnored } from './swadeEdges.js';
import { hexDistance } from '../hex/coords.js';
import {
  fmtMod, num, rows, str,
  type FieldDef, type Rollable, type SheetTab, type SystemSchema,
} from './types.js';
import { scaleBand, swadeWoundCap } from './swadeSize.js';
import { isVehicle, vehicleHandling, vehicleSeats, vehicleTopSpeed, vehicleWoundCap, VEHICLE_KINDS } from './swadeVehicles.js';
import { COVER_PENALTY, isCoverGrade } from './swadeCover.js';
import { conditionsOf, DAMAGE_TYPES, ENVIRONMENTAL_TYPES } from './effects.js';

export const ATTRIBUTES_SWADE = [
  { id: 'agility', label: 'Agility' },
  { id: 'smarts', label: 'Smarts' },
  { id: 'spirit', label: 'Spirit' },
  { id: 'strength', label: 'Strength' },
  { id: 'vigor', label: 'Vigor' },
] as const;

export const TRAIT_DICE = ['d4', 'd6', 'd8', 'd10', 'd12'];

/** "d8" → 8; unknown/blank → 0 (no die). */
export function dieSides(die: string): number {
  const m = /^d(\d+)$/.exec(die.trim().toLowerCase());
  return m ? Number(m[1]) : 0;
}

export const SKILLS_SWADE = [
  'Academics', 'Athletics', 'Battle', 'Boating', 'Common Knowledge', 'Driving',
  'Electronics', 'Faith', 'Fighting', 'Focus', 'Gambling', 'Hacking', 'Healing', 'Intimidation',
  'Language', 'Notice', 'Occult', 'Performance', 'Persuasion', 'Piloting',
  'Psionics', 'Repair', 'Research', 'Riding', 'Science', 'Shooting',
  'Spellcasting', 'Stealth', 'Survival', 'Taunt', 'Thievery', 'Weird Science',
];

export const RANKS_SWADE = ['Novice', 'Seasoned', 'Veteran', 'Heroic', 'Legendary'];

export const ARCANE_BACKGROUNDS_SWADE = ['Gifted', 'Magic', 'Miracles', 'Psionics', 'Weird Science'];

/**
 * What each Arcane Background comes with, straight off the book's page: the
 * skill it rolls, the attribute that skill is linked to, how many powers it
 * starts with, and its Power Points.
 *
 * One table, so the dropdown label, the auto-fill and the derived badges can
 * never disagree about what Weird Science is worth.
 */
export interface ArcaneProfile {
  skill: string;
  attribute: string;
  startingPowers: number;
  powerPoints: number;
}
export const ARCANE_PROFILES_SWADE: Record<string, ArcaneProfile> = {
  Gifted: { skill: 'Focus', attribute: 'Spirit', startingPowers: 1, powerPoints: 15 },
  Magic: { skill: 'Spellcasting', attribute: 'Smarts', startingPowers: 3, powerPoints: 10 },
  Miracles: { skill: 'Faith', attribute: 'Spirit', startingPowers: 3, powerPoints: 10 },
  Psionics: { skill: 'Psionics', attribute: 'Smarts', startingPowers: 3, powerPoints: 10 },
  'Weird Science': { skill: 'Weird Science', attribute: 'Smarts', startingPowers: 2, powerPoints: 15 },
};

/** The profile for a background name, matched loosely (case, stray spaces). */
export function arcaneProfile(background: string): ArcaneProfile | null {
  const want = background.trim().toLowerCase();
  const hit = Object.entries(ARCANE_PROFILES_SWADE).find(([k]) => k.toLowerCase() === want);
  return hit ? hit[1] : null;
}

/**
 * The sheet fields an Arcane Background decides. Applied when the background
 * changes, so picking "Weird Science" fills in Weird Science (Smarts), 15 PP
 * and 2 starting powers rather than leaving three fields to be looked up.
 */
export function applyArcaneBackground(background: string): SheetData {
  const prof = arcaneProfile(background);
  if (!prof) return { arcaneBackground: background };
  return {
    arcaneBackground: background,
    arcaneSkill: prof.skill,
    pp: prof.powerPoints,
    maxPp: prof.powerPoints,
  };
}

const ARCANE_SKILLS = ['', 'Focus', 'Spellcasting', 'Faith', 'Psionics', 'Weird Science'];
/** "Focus (Spirit)" in the dropdown; the stored value stays the bare skill,
 *  which is what skillDie() and every roll expression look up. */
const ARCANE_SKILL_LABELS: Record<string, string> = Object.fromEntries(
  Object.values(ARCANE_PROFILES_SWADE).map((p) => [p.skill, `${p.skill} (${p.attribute})`]),
);

export const ANCESTRIES_SWADE = [
  'Human', 'Android', 'Aquarian', 'Avion', 'Dwarf', 'Elf', 'Half-Elf', 'Half-Folk', 'Rakashan', 'Saurian',
];

/** Every SWADE character starts with a free d4 in these five skills — no
 *  points spent (Adventure Edition core rules). Character creation math
 *  (see swadeCreation.ts) treats these as an already-paid baseline. */
export const FREE_SKILLS_SWADE = ['Athletics', 'Common Knowledge', 'Notice', 'Persuasion', 'Stealth'];

/** Each core skill's linked attribute — buying a skill die up to and
 *  including this attribute's die costs 1 build point/step; beyond it,
 *  2 points/step (Adventure Edition character creation rules). */
export const SKILL_ATTR_SWADE: Record<string, string> = {
  Academics: 'smarts', Athletics: 'agility', Battle: 'smarts', Boating: 'agility',
  'Common Knowledge': 'smarts', Driving: 'agility', Electronics: 'smarts', Faith: 'spirit', Fighting: 'agility',
  Focus: 'spirit', Gambling: 'smarts', Hacking: 'smarts', Healing: 'smarts',
  Intimidation: 'spirit', Language: 'smarts', Notice: 'smarts', Occult: 'smarts',
  Performance: 'spirit', Persuasion: 'spirit', Piloting: 'agility', Psionics: 'smarts',
  Repair: 'smarts', Research: 'smarts', Riding: 'agility', Science: 'smarts',
  Shooting: 'agility', Spellcasting: 'smarts', Stealth: 'agility', Survival: 'smarts',
  Taunt: 'smarts', Thievery: 'agility', 'Weird Science': 'smarts',
};

/** Trait-die step index (0 = d4 … 4 = d12); -1 for an empty/unrecognized die. */
export function dieStepIndex(die: string): number {
  return TRAIT_DICE.indexOf(die);
}

/** Step a die up or down by a signed number of steps, clamped to d4..d12. */
export function stepDie(die: string, steps: number): string {
  const idx = dieStepIndex(die);
  const base = idx === -1 ? 0 : idx;
  return TRAIT_DICE[Math.max(0, Math.min(TRAIT_DICE.length - 1, base + steps))];
}

/** The die a skill/attribute row holds, or 0 sides when untrained/absent. */
export function skillDie(sheet: SheetData, name: string): number {
  const row = rows(sheet, 'skills').find((sk) => str(sk, 'name', '').toLowerCase() === name.toLowerCase());
  return row ? dieSides(str(row, 'die', 'd4')) : 0;
}

/**
 * Robots, golems, elementals: things that were never alive. They are repaired
 * rather than healed, and there is no Golden Hour on a golem.
 */
export function isConstruct(sheet: SheetData): boolean {
  return sheet.construct === true;
}

/**
 * Zombies, skeletons, and the rest of the physical horrors. Tougher than the
 * living by two, and only magic mends them.
 */
export function isUndead(sheet: SheetData): boolean {
  return sheet.undead === true;
}

/**
 * What the two have in common, which is most of it: they ignore a level of
 * Wound penalties, shrug off being Shaken more easily, take no extra damage
 * from a Called Shot, and never Bleed Out — you cannot bleed what does not
 * pump. Written once because the book writes it twice.
 */
export function isAbomination(sheet: SheetData): boolean {
  return isConstruct(sheet) || isUndead(sheet);
}

/**
 * Bennies a character draws at the start of a session: the standard three,
 * plus the Luck Edges. Great Luck supersedes Luck rather than stacking with
 * it — it is the same Edge improved, and its own text says two extra, not
 * three.
 */
export function swadeBennyMax(sheet: SheetData): number {
  const edges = rows(sheet, 'edges').map((e) => str(e, 'name', '').toLowerCase());
  const extra = edges.includes('great luck') ? 2 : edges.includes('luck') ? 1 : 0;
  return 3 + extra;
}

/** Standard SWADE trait-roll penalty: −1 per Wound (max −3) and per Fatigue level. */
export function woundPenalty(sheet: SheetData): number {
  const wounds = Math.max(0, Math.min(3, num(sheet, 'wounds', 0)) - (isAbomination(sheet) ? 1 : 0) - woundPenaltyIgnored(sheet));
  const fatigue = Math.min(2, Math.max(0, num(sheet, 'fatigue', 0)));
  return -(wounds + fatigue);
}

/** Trait roll expression: acing trait die, plus a d6 wild die for Wild Cards. */
/** Conditions that carry Distracted's −2 to every Trait roll. */
const DISTRACTED_LIKE = ['distracted', 'entangled', 'bound', 'stunned'];
function conditionTraitPenalty(sheet: SheetData): number {
  const conds = conditionsOf(sheet);
  return DISTRACTED_LIKE.some((c) => conds.includes(c)) ? -2 : 0;
}

/** Itemized sources of the flat penalty traitExpr folds into every roll. */
export function traitModWhy(sheet: SheetData): string[] {
  const out: string[] = [];
  const carried = Math.min(3, Math.max(0, num(sheet, 'wounds', 0)));
  const afterKind = Math.max(0, carried - (isAbomination(sheet) ? 1 : 0));
  const nerves = Math.min(afterKind, woundPenaltyIgnored(sheet));
  const wounds = afterKind - nerves;
  const fatigue = Math.min(2, Math.max(0, num(sheet, 'fatigue', 0)));
  const kindWord = isUndead(sheet) ? 'Undead' : 'Construct';
  if (wounds > 0) out.push(`−${wounds} Wounds — −1 per wound carried${isAbomination(sheet) ? `, less one it ignores as ${isUndead(sheet) ? 'an' : 'a'} ${kindWord}` : ''}`);
  else if (afterKind === 0 && carried > 0) out.push(`Wounds ignored — ${isUndead(sheet) ? 'an' : 'a'} ${kindWord} shrugs off the first level of penalties`);
  if (nerves > 0) out.push(`Nerves of Steel — ignoring ${nerves} point${nerves === 1 ? '' : 's'} of Wound penalty`);
  if (fatigue > 0) out.push(`−${fatigue} Fatigue — −1 per fatigue level`);
  const conds = conditionsOf(sheet);
  const dLike = DISTRACTED_LIKE.find((c) => conds.includes(c));
  if (dLike) out.push(`−2 Distracted — from being ${dLike}`);
  return out;
}

export function traitExpr(sheet: SheetData, sides: number, mod = 0): string {
  const penalty = woundPenalty(sheet) + conditionTraitPenalty(sheet) + mod;
  const tail = penalty !== 0 ? fmtMod(penalty) : '';
  const wild = sheet.wildCard !== false;
  // Unskilled is d4−2 — but a Wild Card still throws its Wild Die alongside it.
  // The −2 applies to the roll, so it hits both arms and the better one wins.
  if (sides <= 0) return wild ? `best(1d4!-2, 1d6!-2)${tail}` : `1d4!-2${tail}`;
  return wild ? `best(1d${sides}!, 1d6!)${tail}` : `1d${sides}!${tail}`;
}

/** Equipped shield Parry bonus + equipped armor Toughness bonus + armor that
 *  only counts against ranged attacks (a Medium/Large Shield's +2). */
function equippedGearBonuses(sheet: SheetData): { parry: number; armor: number; rangedArmor: number } {
  return rows(sheet, 'armor')
    .filter((a) => a.equipped === true)
    .reduce<{ parry: number; armor: number; rangedArmor: number }>(
      (acc, a) => ({
        parry: acc.parry + num(a, 'parryBonus', 0),
        armor: acc.armor + num(a, 'armor', 0),
        rangedArmor: acc.rangedArmor + num(a, 'rangedArmor', 0),
      }),
      { parry: 0, armor: 0, rangedArmor: 0 },
    );
}

/** Extra armor that applies only against ranged attacks (equipped shields).
 *  The combat engine subtracts it from incoming ranged weapon damage. */
export function swadeRangedArmor(sheet: SheetData): number {
  return equippedGearBonuses(sheet).rangedArmor;
}

/** Trait-roll expression for the sheet's arcane skill, or null if none is
 *  set/trained — powers activate with this roll (vs TN 4). */
export function swadeArcaneExpr(sheet: SheetData): string | null {
  const skill = str(sheet, 'arcaneSkill', '');
  if (!skill) return null;
  const sides = dieSides(str(
    rows(sheet, 'skills').find((sk) => str(sk, 'name', '').toLowerCase() === skill.toLowerCase()) ?? {},
    'die', '',
  ));
  return traitExpr(sheet, sides);
}

/**
 * Is this weapon put away — a thing on the sheet the character is not
 * currently holding?
 *
 * Two rows are deliberately NOT put away even though they aren't ticked:
 *
 *   - a row with no `wielded` key at all. Every creature in the bestiary
 *     arrives that way, and a dragon's Bite is not something it forgot to
 *     draw. Absence of the field means the sheet doesn't track wielding.
 *   - a natural weapon, which is marked as one in its notes. A claw is
 *     attached; there is nothing to pick up.
 *
 * Everything else — a compendium weapon, a hand-added row — starts life at
 * `wielded: false` and means it.
 */
export function swadeStowed(atk: SheetData): boolean {
  if (atk.wielded !== false) return false;
  return !/natural weapon/i.test(str(atk, 'notes', ''));
}

/**
 * Does this rollable belong to a weapon that isn't in hand?
 *
 * The Attacks group in the rolls column is built straight off the same rows
 * as the action pane — ids are `attack_N` / `damage_N` for row N — so the two
 * lists have to agree about what can be rolled. Anything that isn't one of
 * those ids is not a weapon roll and is never stowed.
 */
export function swadeStowedRollable(sheet: SheetData, rollableId: string): boolean {
  const m = /^(?:attack|damage|melee)_(\d+)$/.exec(rollableId);
  if (!m) return false;
  const row = rows(sheet, 'attacks')[Number(m[1])];
  return !!row && swadeStowed(row);
}

/**
 * A weapon's Damage field as the dice roller can read it. The book writes
 * melee damage as "Str+d6": the wielder's Strength die plus the weapon's.
 * Typed that way, "Str" becomes the character's CURRENT acing Strength die
 * (so it follows them when Strength goes up) and the weapon dice ace too,
 * as every SWADE damage die does. A field without "Str" is left exactly as
 * typed: compendium weapons already have the Strength die folded in.
 */
export function swadeDamageExpr(sheet: SheetData, damage: string): string {
  const raw = damage.trim();
  if (!/\bstr(?:ength)?\b/i.test(raw)) return raw;
  const sides = dieSides(str(sheet, 'strength', 'd6')) || 6;
  return raw
    .replace(/\s+/g, '')
    // Weapon dice first, so the Str die this inserts isn't touched again.
    .replace(/(\d*)d(\d+)(!?)/gi, (_m, n: string, s: string) => `${n || '1'}d${s}!`)
    .replace(/\bstr(?:ength)?\b/gi, `1d${sides}!`);
}

/**
 * Does this weapon row also fight hand to hand? Only a weapon that isn't
 * already a Fighting weapon can — ticking the box on a sword changes nothing.
 */
export function swadeAlsoMelee(atk: SheetData): boolean {
  return atk.alsoMelee === true && !/^fighting$/i.test(str(atk, 'skill', 'Fighting'));
}

/** Parry modifier from wielded weapons (a Rapier's +1, a Great Sword's −1). */
function wieldedWeaponParry(sheet: SheetData): number {
  return rows(sheet, 'attacks')
    .filter((a) => a.wielded === true)
    .reduce((sum, a) => sum + num(a, 'parryBonus', 0), 0);
}

/** Parry: 2 + half Fighting die (2 flat when untrained) + equipped shields
 *  + wielded weapon modifiers + a maintained Deflection power (−2 to be hit,
 *  carried here as +2 Parry). */
export function swadeParry(sheet: SheetData): number {
  const fighting = skillDie(sheet, 'Fighting');
  // Prone: −2 Parry until the character stands. Defend: the whole turn spent
  // on defense is +4 until their next turn begins.
  const conds = conditionsOf(sheet);
  const prone = conds.includes('prone') ? -2 : 0;
  const defend = conds.includes('defending') ? 4 : 0;
  return 2 + prone + defend + Math.floor(fighting / 2) + equippedGearBonuses(sheet).parry
    + wieldedWeaponParry(sheet) + (sheet.deflectionActive === true ? 2 : 0)
    + traitLineBonuses(sheet).parry;
}

/** Toughness: 2 + half Vigor die + equipped armor + maintained Armor /
 *  Protection powers (+2 each while toggled on). */
export function swadeToughness(sheet: SheetData): number {
  // A vehicle's Toughness is a stat off its plate — 57 (37) for an Abrams —
  // not a derivation from a Vigor die it does not have.
  if (isVehicle(sheet)) return num(sheet, 'vehicleToughness', 8);
  const vigor = dieSides(str(sheet, 'vigor', 'd6'));
  // The Undead's +2 is Toughness, not armor: a bullet passing through a
  // corpse simply does less to it than it would to a person.
  return 2 + Math.floor(vigor / 2) + equippedGearBonuses(sheet).armor
    + (sheet.armorActive === true ? 2 : 0) + (sheet.protectionActive === true ? 2 : 0)
    + (isUndead(sheet) ? 2 : 0)
    + traitLineBonuses(sheet).toughness;
}

/**
 * The Toughness a particular blow is measured against — THE number for
 * "did it hurt", worked out in one place so the card's preview and the
 * damage that actually lands can never disagree.
 *
 * Toughness is 2 + half Vigor + Armor. Two things move it for one attack:
 *   - a shield's ranged bonus (+2 for a Medium/Large Shield) counts only
 *     against ranged attacks, so it is added for those — this is the
 *     "Toughness vs ranged" the sheet shows;
 *   - Armor Piercing lowers the ARMOR part, never the flesh: AP 2 against
 *     leather (+2) takes the whole armor away, AP 2 against plate (+4)
 *     leaves 2, and AP against an unarmored target does nothing.
 * The shield used to be subtracted from the damage instead, and AP only
 * ate the shield — so a 7 against "Toughness vs ranged 7" read as no
 * effect with no arithmetic on screen to say why, and AP never pierced
 * worn armor at all.
 */
export function swadeEffectiveToughness(
  sheet: SheetData, opts: { ranged: boolean; ap: number },
): { toughness: number; base: number; shield: number; pierced: number } {
  const base = swadeToughness(sheet);
  if (isVehicle(sheet)) return { toughness: base, base, shield: 0, pierced: 0 };
  const shield = opts.ranged ? swadeRangedArmor(sheet) : 0;
  const armor = equippedGearBonuses(sheet).armor
    + (sheet.armorActive === true ? 2 : 0) + (sheet.protectionActive === true ? 2 : 0) + shield;
  const pierced = Math.min(Math.max(0, Math.floor(opts.ap) || 0), armor);
  return { toughness: base + shield - pierced, base, shield, pierced };
}

/**
 * Bonus to a named trait (skill or attribute) from everything that can grant
 * one: equipped gear (a Lockpick's +1 Thievery), Edges (Alertness's +2
 * Notice), and Hindrances (Clueless's −2 Common Knowledge). Gear only counts
 * while equipped; Edges and Hindrances are always on.
 */
/**
 * Encumbrance. A character carries their Strength die's listed weight for
 * free: d4 20 lbs, d6 40, d8 60, d10 80, d12 100, and +20 for every step past
 * d12. Past that they are Encumbered; four times the listed weight is the
 * absolute most they can lift or carry at all.
 */
export function swadeCarryCapacity(sheet: SheetData): number {
  const raw = str(sheet, 'strength', 'd6');
  const sides = dieSides(raw) || 6;
  // "Each +1" on the table: a d12+2 carries 20 lbs more per step.
  const plus = Number(/\+\s*(\d+)/.exec(raw)?.[1] ?? 0);
  const base = Math.max(0, (sides / 2 - 1)) * 20; // d4→20, d6→40, d8→60, d10→80, d12→100
  return base + plus * 20;
}

/** Everything on the sheet that has weight, times how many are carried. */
export function swadeWeightCarried(sheet: SheetData): number {
  const sum = (list: SheetData[]) => list.reduce((n, r) => {
    const qty = Math.max(0, num(r, 'qty', 1) || 1);
    return n + num(r, 'weight', 0) * qty;
  }, 0);
  const total = sum(rows(sheet, 'inventory')) + sum(rows(sheet, 'attacks')) + sum(rows(sheet, 'armor'));
  return Math.round(total * 10) / 10;
}

/** Carrying more than the free allowance. */
export function swadeEncumbered(sheet: SheetData): boolean {
  return swadeWeightCarried(sheet) > swadeCarryCapacity(sheet);
}

export function gearTraitBonus(sheet: SheetData, traitName: string): number {
  const want = traitName.trim().toLowerCase();
  if (!want) return 0;
  const matches = (r: SheetData) => str(r, 'bonusSkill', '').trim().toLowerCase() === want;
  const sum = (list: SheetData[]) => list.reduce((n, r) => (matches(r) ? n + num(r, 'bonusAmt', 0) : n), 0);
  return sum(rows(sheet, 'inventory').filter((i) => i.equipped === true))
    + sum(rows(sheet, 'racialTraits'))
    + sum(rows(sheet, 'edges'))
    + sum(rows(sheet, 'hindrances'))
    + looksBonus(sheet, want);
}

/**
 * Attractive helps Performance as well as Persuasion, and a row has room to
 * name one skill. The compendium writes Persuasion; this is the other half,
 * and only while that row still says Persuasion — one somebody has re-pointed
 * by hand is left meaning exactly what it says.
 */
function looksBonus(sheet: SheetData, want: string): number {
  if (want !== 'performance') return 0;
  return rows(sheet, 'edges').reduce((n, e) => (
    /^(very )?attractive$/i.test(str(e, 'name', '').trim()) && str(e, 'bonusSkill', '').trim().toLowerCase() === 'persuasion'
      ? n + num(e, 'bonusAmt', 0) : n), 0);
}

/** Flat Parry / Toughness / Pace modifiers granted by Edges and Hindrances. */
function traitLineBonuses(sheet: SheetData): { parry: number; toughness: number; pace: number } {
  return [...rows(sheet, 'racialTraits'), ...rows(sheet, 'edges'), ...rows(sheet, 'hindrances')].reduce<{ parry: number; toughness: number; pace: number }>(
    (acc, r) => ({
      parry: acc.parry + num(r, 'parryBonus', 0),
      toughness: acc.toughness + num(r, 'toughnessBonus', 0),
      pace: acc.pace + num(r, 'paceBonus', 0),
    }),
    { parry: 0, toughness: 0, pace: 0 },
  );
}

/**
 * Does the die at `i` show a NATURAL 1 — the only kind that can damn a roll?
 *
 * An exploding die reaches us flattened into one entry per throw, so a Wild
 * Die that went 6 → 6 → 1 is three entries and the last of them reads `1`.
 * That die did not roll a 1. It rolled thirteen. Only a die that was a whole
 * throw by itself can be a fumble, so anything continuing an ace — the entry
 * after one flagged `ace` — is not a 1 no matter what it shows.
 *
 * The dice of a chain always sit next to each other in the array, which is the
 * same adjacency the dice renderer already uses to make a bonus die wait for
 * the die that spawned it.
 */
export function swadeNaturalOne(dice: DieRoll[], i: number): boolean {
  const d = dice[i];
  return !!d && d.value === 1 && !d.ace && !(i > 0 && dice[i - 1].ace === true);
}

/**
 * Where a character's Bennies come from, and in what order they are spent.
 *
 * A player's character spends its own hand and nothing else — the GM's pool
 * is not theirs to reach into.
 *
 * The DM's own Wild Cards have a hand too: two at the start of a session, and
 * whatever their Edges add. They spend that FIRST, because it is theirs, and
 * fall back on the GM's pool when it runs dry — which is what the pool is
 * for, and where villains' Jokers have been paying into all session.
 *
 * A DM's Extra has no hand at all. It is not somebody the book tracks chips
 * for, so it draws on the pool or it does without, and anything written in
 * its own Bennies box is deliberately ignored rather than quietly spent.
 */
export interface BennyPurse {
  /** Spendable off this character's own sheet, and spent before the pool. */
  own: number;
  /** Spendable out of the GM's pool, for those entitled to reach it. */
  pool: number;
  total: number;
}

export function bennyPurse(opts: { sheet: SheetData; playerOwned: boolean; gmPool: number }): BennyPurse {
  const own = Math.max(0, Math.floor(num(opts.sheet, 'bennies', 0)));
  if (opts.playerOwned) return { own, pool: 0, total: own };
  const pool = Math.max(0, Math.floor(opts.gmPool));
  return opts.sheet.wildCard !== false
    ? { own, pool, total: own + pool }
    : { own: 0, pool, total: pool };
}

/**
 * Snake eyes: the trait die AND the Wild Die both showing a natural 1. This is
 * SWADE's Critical Failure for a Wild Card, and the whole rule is readable from
 * the dice alone — which is what lets the client light it up without ever being
 * handed the roller's sheet.
 *
 * A raise die is excluded because it is a reward: you only earn one by beating
 * the target number, so it can never be part of a failure.
 */
export function swadeSnakeEyes(dice: DieRoll[]): boolean {
  const ones = dice.filter((d, i) => !d.raise && swadeNaturalOne(dice, i));
  return ones.some((d) => !d.wild) && ones.some((d) => d.wild);
}

/**
 * Does this weapon count its rounds at all?
 *
 * Only a weapon with a MAGAZINE does. A claw, a bite, a tail sweep has no
 * ammunition, and the Ammo Left box on its row is meaningless — but a stray
 * 0 in it read as "empty" and greyed the attack out with "Reload!", which a
 * dinosaur cannot do. The magazine is the thing that says a weapon is fed,
 * so the magazine is what decides.
 *
 * A one-use thrown weapon still qualifies: the compendium gives a grenade a
 * magazine of one, which is exactly what it is.
 */
export function swadeTracksAmmo(atk: SheetData): boolean {
  return num(atk, 'maxAmmo', 0) > 0;
}

/** Rounds left, or -1 for a weapon that does not count them. */
export function swadeAmmoLeft(atk: SheetData): number {
  return swadeTracksAmmo(atk) ? Math.max(0, num(atk, 'ammo', 0)) : -1;
}

/**
 * A Critical Failure on a roll of MANY dice — a burst of automatic fire.
 *
 * Snake eyes is written for two dice, one trait and one Wild, and does not
 * survive being handed six: "a trait die showing 1" is nearly certain across
 * a burst, and would damn every long burst anybody ever fired. The book's own
 * answer for multiple dice is a proportion instead of a pair — more than HALF
 * the dice come up 1 — which is the same one-in-thirty-six on two dice and
 * stays that rare as the handful grows.
 *
 * Takes the natural face of each die, so it is the caller's job to hand over
 * the first throw of each chain and not the continuation of an ace (see
 * swadeNaturalOne).
 */
export function swadeBurstCritFail(naturalFaces: number[]): boolean {
  if (naturalFaces.length === 0) return false;
  const ones = naturalFaces.filter((v) => v === 1).length;
  return ones * 2 > naturalFaces.length;
}

/**
 * The full Critical Failure rule.
 *
 * A Wild Card needs snake eyes — a 1 on the trait die AND on the Wild Die.
 *
 * An Extra rolls no Wild Die, so it has nothing to pair a 1 with. The book
 * does NOT damn it for the 1 alone: when it matters, the GM rolls a d6, and
 * only a 1 on that confirms the Critical Failure. One in six, not one in
 * every — a mob of Extras was dropping its weapons six times too often here.
 *
 * `confirm` supplies that d6. Without one an Extra's 1 is a plain failure,
 * which is the book's own default for the times nobody needs to know.
 */
export function swadeCritFail(dice: DieRoll[], wildCard: boolean, confirm?: () => number): boolean {
  if (wildCard) return swadeSnakeEyes(dice);
  const naturalOne = dice.some((d, i) => !d.wild && !d.raise && swadeNaturalOne(dice, i));
  if (!naturalOne) return false;
  return confirm ? confirm() === 1 : false;
}

/** Pace after Edge/Hindrance modifiers (Fleet-Footed +2, Slow −2). */
export function swadePace(sheet: SheetData): number {
  // Wounded: −1 Pace per Wound level. Encumbered: −2 more. Never below 1.
  const encumbered = swadeWeightCarried(sheet) > swadeCarryCapacity(sheet) ? 2 : 0;
  return Math.max(1, num(sheet, 'pace', 6) + traitLineBonuses(sheet).pace - num(sheet, 'wounds', 0) - encumbered);
}

/** A bystander that matters for Gang Up: whose side, where, and can they fight? */
export interface GangUpCombatant { hex: Hex; side: 'attacker' | 'defender'; canFight: boolean }

/**
 * Gang Up: +1 Fighting for each of the attacker's able allies adjacent to the
 * defender (the attacker themself doesn't count), max +4 — and each of the
 * defender's able allies adjacent to the attacker cancels one out.
 */
export function gangUpBonus(attackerHex: Hex, defenderHex: Hex, others: GangUpCombatant[]): number {
  const raw = others.filter((o) => o.side === 'attacker' && o.canFight && hexDistance(o.hex, defenderHex) === 1).length;
  const cancel = others.filter((o) => o.side === 'defender' && o.canFight && hexDistance(o.hex, attackerHex) === 1).length;
  return Math.max(0, Math.min(4, raw - cancel));
}

/**
 * The Skills table's "Linked (free to)" cell: which attribute a skill hangs
 * off, and the die it can be raised to at one build point per step.
 *
 * That ceiling is simply the attribute's own die — past it every step costs
 * two — which makes it the number a player checks most often while spending
 * points, and it was nowhere on the sheet. A skill already past its
 * attribute is flagged rather than hidden: it is legal, it just cost double,
 * and dropping the attribute later is what silently creates one.
 */
function linkedAttrCell(row: SheetData, sheet: SheetData): { text: string; title?: string; tone?: 'warn' } {
  const name = str(row, 'name', '').trim().toLowerCase();
  const entry = Object.entries(SKILL_ATTR_SWADE).find(([k]) => k.toLowerCase() === name);
  if (!entry) {
    return { text: '—', title: 'Not one of the core skills, so the GM decides what it hangs off.' };
  }
  const attrId = entry[1];
  const label = ATTRIBUTES_SWADE.find((a) => a.id === attrId)?.label ?? attrId;
  const cap = str(sheet, attrId, 'd4');
  const die = str(row, 'die', 'd4');
  const over = dieStepIndex(die) > dieStepIndex(cap);
  return {
    text: `${label} (${cap})`,
    tone: over ? 'warn' : undefined,
    title: over
      ? `${label} is ${cap}, so ${str(row, 'name', 'this skill')} is past its linked attribute: every step above ${cap} costs 2 points instead of 1.`
      : `Linked to ${label}. Raising this skill costs 1 point a step up to ${cap}, and 2 a step beyond it.`,
  };
}

// ---------- Tab 1: Core ----------

const identityFields: FieldDef[] = [
  // The concept is a sentence, not a word — "Famed pirate of the East Indies,
  // hunted by the Company" does not fit in a third of a row, and truncating
  // the one field that says who this person IS reads as an afterthought.
  { id: 'concept', label: 'Concept', type: 'text', width: 'full', maxLength: CONCEPT_MAX_LEN },
  { id: 'ancestry', label: 'Ancestry', type: 'text', width: 'third', suggestions: ANCESTRIES_SWADE },
  { id: 'rank', label: 'Rank', type: 'select', width: 'third', options: RANKS_SWADE, default: 'Novice' },
  // Advances sit beside Rank because Rank IS advances: it is the number that
  // moves the word next to it from Novice to Legendary.
  { id: 'advances', label: 'Advances', type: 'number', width: 'sixth', default: 0 },
  { id: 'wildCard', label: 'Wild Card', type: 'checkbox', width: 'sixth', default: true },
];

/**
 * Special Abilities: what this creature IS, as opposed to what it can do.
 *
 * Every switch here turns a general rule off for one creature — Hardy ignores
 * a second Shaken, a Construct feels no Called Shot, Fearless cannot be
 * intimidated — and the three pick-lists at the bottom answer the same
 * question about damage. They belong together and at the END of the tab: a
 * player reads their attributes and skills every session and touches none of
 * this, while the DM building a troll touches nothing else.
 */
const specialAbilityFields: FieldDef[] = [
  // Size is the single number the whole Size Table hangs off: it IS the
  // Toughness bonus, it decides the Scale band that modifies attacks either
  // way, and past Size 4 it adds Wounds. 0 is an adult human.
  { id: 'size', label: 'Size', type: 'number', width: 'sixth', default: 0 },
  // Blank/0 = derive from Wild Card status and Size. Set it to override.
  { id: 'maxWoundsOverride', label: 'Wound cap', type: 'number', width: 'sixth', default: 0, derivedAs: 'placeholder' },
  // Elite Extras: one Wound before they drop, or two. Wild Cards cannot take
  // it — they already have three.
  { id: 'resilient', label: 'Resilient', type: 'select', width: 'third', default: '', options: ['', 'resilient', 'veryResilient'], optionLabels: { '': 'no', resilient: 'Resilient (+1 Wound)', veryResilient: 'Very Resilient (+2)' } },
  // Only Fast is offered. Slow Regeneration is a natural healing roll once a
  // day, and this app has no day clock to hang one on — a switch that never
  // fires is worse than a line in the DM's notes, which is where it lives.
  { id: 'regeneration', label: 'Regeneration', type: 'select', width: 'third', default: '', options: ['', 'fast'], optionLabels: { '': 'none', fast: 'Fast (Vigor each turn)' } },
  // The bestiary's "is it that kind of thing" switches. Each one turns off a
  // rule the engine otherwise applies to everybody.
  { id: 'hardy', label: 'Hardy', type: 'checkbox', width: 'sixth', default: false },
  { id: 'construct', label: 'Construct', type: 'checkbox', width: 'sixth', default: false },
  { id: 'undead', label: 'Undead', type: 'checkbox', width: 'sixth', default: false },
  { id: 'invulnerable', label: 'Invulnerable', type: 'checkbox', width: 'sixth', default: false },
  // Gargantuan things have it automatically; the box is for the armoured
  // thing that isn't Gargantuan, like a tank.
  { id: 'heavyArmor', label: 'Heavy Armor', type: 'checkbox', width: 'sixth', default: false },
  { id: 'fearless', label: 'Fearless', type: 'checkbox', width: 'sixth', default: false },
  // The bestiary's three defence lines, under the book's own names. Each is a
  // pick-list rather than free text: a typo used to mean a creature quietly
  // resisted nothing, since these are matched against an attack's damage type
  // and only an exact match counts.
  { id: 'resist', label: 'Environmental Resistance', type: 'multiselect', width: 'full', default: '', options: [...ENVIRONMENTAL_TYPES] },
  { id: 'vulnerable', label: 'Environmental Weakness', type: 'multiselect', width: 'full', default: '', options: [...ENVIRONMENTAL_TYPES] },
  // Immunity is not limited to the environmental list: a creature can be
  // immune to a kind of attack as well as to a substance.
  { id: 'immune', label: 'Immunity', type: 'multiselect', width: 'full', default: '', options: [...DAMAGE_TYPES] },
];

const attributeFields: FieldDef[] = ATTRIBUTES_SWADE.map((a) => ({
  id: a.id, label: a.label, type: 'select' as const, width: 'sixth' as const,
  options: TRAIT_DICE, default: 'd6',
}));

const combatFields: FieldDef[] = [
  { id: 'bennies', label: 'Bennies', type: 'number', width: 'sixth', default: 3 },
  { id: 'wounds', label: 'Wounds (0–3)', type: 'number', width: 'sixth', default: 0 },
  { id: 'fatigue', label: 'Fatigue (0–2)', type: 'number', width: 'sixth', default: 0 },
  { id: 'pace', label: 'Pace', type: 'number', width: 'sixth', default: 6 },
  { id: 'runningDie', label: 'Running die', type: 'select', width: 'sixth', options: TRAIT_DICE, default: 'd6' },
];

const sensesFields: FieldDef[] = [
  { id: 'visionRange', label: 'Vision range (hexes)', type: 'number', width: 'half', default: 10 },
  { id: 'darkvision', label: 'Low-light / infravision (hexes)', type: 'number', width: 'half', default: 0 },
  // How far it sees in the dark is one question; what the dark COSTS it when
  // it attacks is another, and these two answer the second.
  { id: 'lowLightVision', label: 'Low Light Vision', type: 'checkbox', width: 'half', default: false },
  { id: 'infravision', label: 'Infravision', type: 'checkbox', width: 'half', default: false },
];

const coreTab: SheetTab = {
  id: 'core',
  title: 'Core',
  sections: [
    { kind: 'fields', id: 'identity', title: 'Character', fields: identityFields },
    { kind: 'fields', id: 'attributes', title: 'Attributes (trait dice)', fields: attributeFields },
    { kind: 'fields', id: 'combat', title: 'Combat', fields: combatFields },
    {
      kind: 'derived', id: 'derivedStats', title: 'Derived (TN 4; attacks target Parry)',
      items: [
        { key: 'parry', label: 'Parry' },
        { key: 'scaleBand', label: 'Scale' },
        { key: 'toughness', label: 'Toughness (incl. armor)' },
        { key: 'toughnessRanged', label: 'Toughness vs ranged' },
        { key: 'pace', label: 'Pace' },
        { key: 'traitPenalty', label: 'Wound/Fatigue penalty' },
        { key: 'weightCarried', label: 'Weight carried' },
        { key: 'weightCapacity', label: 'Weight capacity' },
        { key: 'encumbrance', label: 'Load' },
      ],
    },
    { kind: 'fields', id: 'senses', title: 'Senses & Vision', fields: sensesFields },
    {
      kind: 'list', id: 'skills', title: 'Skills',
      columns: [
        { id: 'name', label: 'Skill', type: 'text', width: 'third', suggestions: SKILLS_SWADE },
        { id: 'die', label: 'Die', type: 'select', width: 'sixth', options: TRAIT_DICE, default: 'd4' },
        // Which attribute this skill hangs off, and how far it can be raised
        // for one build point a step — that ceiling IS the attribute's die.
        // Shown because it is the single most consulted number in SWADE
        // character building and nothing on the sheet was saying it.
        { id: 'linkedAttr', label: 'Linked (free to)', type: 'text', width: 'sixth', compute: linkedAttrCell },
        { id: 'notes', label: 'Notes', type: 'text', width: 'third' },
      ],
    },
    {
      // Last on the tab on purpose: a player reads their attributes and skills
      // every session and touches none of this, while the DM building a troll
      // touches nothing else.
      kind: 'fields', id: 'specialAbilities', title: 'Special Abilities', fields: specialAbilityFields,
    },
  ],
};

// ---------- Tab 2: Traits, Edges & Hindrances ----------

/**
 * Everything a character HAS as opposed to what they can roll. All three
 * lists carry the same live modifier columns, so a taken Edge actually moves
 * the sheet rather than sitting there as a reminder — and all three had been
 * pushing the Core tab three screens long between them.
 */
const traitsTab: SheetTab = {
  id: 'traits',
  title: 'Traits, Edges & Hindrances',
  sections: [
    {
      // Racial abilities from an ancestry live here as first-class traits
      // with the same live modifier columns as Edges — never disguised as
      // gear or armor rows.
      kind: 'list', id: 'racialTraits', title: 'Ancestry Traits',
      columns: [
        { id: 'name', label: 'Trait', type: 'text', width: 'third' },
        { id: 'bonusSkill', label: 'Boosts trait', type: 'text', width: 'sixth', suggestions: [...SKILLS_SWADE, 'Strength', 'Agility', 'Smarts', 'Spirit', 'Vigor'] },
        { id: 'bonusAmt', label: '+', type: 'number', width: 'sixth', default: 0 },
        { id: 'parryBonus', label: 'Parry', type: 'number', width: 'sixth', default: 0 },
        { id: 'toughnessBonus', label: 'Toughness', type: 'number', width: 'sixth', default: 0 },
        { id: 'paceBonus', label: 'Pace', type: 'number', width: 'sixth', default: 0 },
        { id: 'notes', label: 'Effect', type: 'text', width: 'half' },
      ],
    },
    {
      // Edges carry live modifier columns so a taken Edge actually moves the
      // sheet: Alertness raises Notice rolls, Brawny raises Toughness,
      // Fleet-Footed raises Pace, and so on — no manual bookkeeping.
      kind: 'list', id: 'edges', title: 'Edges',
      columns: [
        { id: 'name', label: 'Edge', type: 'text', width: 'third' },
        { id: 'bonusSkill', label: 'Boosts trait', type: 'text', width: 'sixth', suggestions: [...SKILLS_SWADE, 'Strength', 'Agility', 'Smarts', 'Spirit', 'Vigor'] },
        { id: 'bonusAmt', label: '+', type: 'number', width: 'sixth', default: 0 },
        { id: 'parryBonus', label: 'Parry', type: 'number', width: 'sixth', default: 0 },
        { id: 'toughnessBonus', label: 'Toughness', type: 'number', width: 'sixth', default: 0 },
        { id: 'paceBonus', label: 'Pace', type: 'number', width: 'sixth', default: 0 },
        { id: 'notes', label: 'Effect', type: 'text', width: 'half' },
      ],
    },
    {
      kind: 'list', id: 'hindrances', title: 'Hindrances',
      columns: [
        { id: 'name', label: 'Hindrance', type: 'text', width: 'third' },
        { id: 'severity', label: 'Severity', type: 'select', width: 'sixth', options: ['Minor', 'Major'], default: 'Minor' },
        { id: 'bonusSkill', label: 'Affects trait', type: 'text', width: 'sixth', suggestions: [...SKILLS_SWADE, 'Strength', 'Agility', 'Smarts', 'Spirit', 'Vigor'] },
        { id: 'bonusAmt', label: '±', type: 'number', width: 'sixth', default: 0 },
        { id: 'parryBonus', label: 'Parry', type: 'number', width: 'sixth', default: 0 },
        { id: 'toughnessBonus', label: 'Toughness', type: 'number', width: 'sixth', default: 0 },
        { id: 'paceBonus', label: 'Pace', type: 'number', width: 'sixth', default: 0 },
        { id: 'notes', label: 'Effect', type: 'text', width: 'third' },
      ],
    },
  ],
};

// ---------- Tab 3: Gear & Combat ----------

const gearTab: SheetTab = {
  id: 'gear',
  title: 'Gear & Combat',
  sections: [
    {
      kind: 'fields', id: 'money', title: 'Money',
      fields: [{ id: 'dollars', label: 'Currency ($)', type: 'number', width: 'third', default: 500 }],
    },
    {
      kind: 'list', id: 'attacks', title: 'Weapons (damage dice ace with "!")',
      columns: [
        { id: 'name', label: 'Weapon', type: 'text', width: 'third' },
        { id: 'skill', label: 'Skill', type: 'select', width: 'sixth', options: ['Fighting', 'Shooting', 'Athletics'], default: 'Fighting' },
        { id: 'damage', label: 'Damage', type: 'text', width: 'sixth', default: '1d6!' },
        { id: 'dtype', label: 'Dmg type', type: 'select', width: 'sixth', default: '', options: ['', ...DAMAGE_TYPES] },
        { id: 'range', label: 'Range ft', type: 'number', width: 'sixth', default: 5 },
        { id: 'ap', label: 'AP', type: 'number', width: 'sixth', default: 0 },
        { id: 'heavy', label: 'Heavy', type: 'checkbox', width: 'sixth' },
        { id: 'swat', label: 'Swat', type: 'checkbox', width: 'sixth' },
        // Venom. It only comes into play on a hit that at least Shakes, so
        // these three sit next to the damage they depend on.
        { id: 'poison', label: 'Poison', type: 'checkbox', width: 'sixth' },
        { id: 'infection', label: 'Infection', type: 'checkbox', width: 'sixth' },
        { id: 'poisonMod', label: 'Poison str', type: 'number', width: 'sixth', default: 0 },
        { id: 'poisonEffect', label: 'Poison effect', type: 'select', width: 'sixth', default: 'fatigue', options: ['fatigue', 'shaken', 'incapacitated', 'paralyzed'], optionLabels: { fatigue: 'Fatigue a level', shaken: 'Shaken', incapacitated: 'Incapacitated', paralyzed: 'Paralysed 2d6 rounds' } },
        { id: 'parryBonus', label: 'Parry mod', type: 'number', width: 'sixth', default: 0 },
        { id: 'wielded', label: 'Wielded', type: 'checkbox', width: 'sixth' },
        { id: 'ammo', label: 'Ammo left', type: 'number', width: 'sixth' },
        { id: 'maxAmmo', label: 'Mag', type: 'number', width: 'sixth', default: 0 },
        { id: 'caliber', label: 'Caliber', type: 'select', width: 'sixth', default: '', options: ['', ...CALIBERS_SWADE], optionLabels: CALIBER_LABELS },
        { id: 'rof', label: 'RoF', type: 'number', width: 'sixth', default: 1 },
        { id: 'weight', label: 'Weight', type: 'number', width: 'sixth', default: 0 },
        { id: 'notes', label: 'Notes', type: 'text', width: 'sixth' },
        // ⚡ Rider effects. The compendium has always written these onto
        // grenades and breath weapons — a Vigor roll or be Stunned, a Medium
        // Burst Template — but the sheet gave nowhere to read or change them,
        // so the panel that promised "save / condition / AoE" opened empty.
        { id: 'save', label: 'Resisted by', type: 'select', width: 'sixth', default: '', options: ['', 'agility', 'smarts', 'spirit', 'strength', 'vigor'] },
        // "Vigor −2 or Stunned": the modifier on the target's resisting roll.
        // Negative makes it harder to shrug off, which is what the book means.
        { id: 'saveMod', label: 'Resist mod', type: 'number', width: 'sixth', default: 0 },
        { id: 'condition', label: 'Inflicts', type: 'select', width: 'sixth', default: '', options: ['', 'shaken', 'distracted', 'vulnerable', 'entangled', 'bound', 'stunned', 'frightened', 'blinded', 'prone', 'unconscious'] },
        { id: 'aoeShape', label: 'Area', type: 'select', width: 'sixth', default: '', options: ['', 'sphere', 'cone', 'line', 'cube'] },
        { id: 'aoeHexes', label: 'Area (tiles)', type: 'number', width: 'sixth', default: 0 },
        { id: 'aoeSize', label: 'Area ft', type: 'number', width: 'sixth', default: 0 },
        { id: 'aoeWidth', label: 'Line width ft', type: 'number', width: 'sixth', default: 0 },
        // "If an attack doesn't say it can be evaded, it can't" — so it is a
        // box the attack has to tick, not something guessed from its shape.
        { id: 'evadable', label: 'Can be Evaded', type: 'checkbox', width: 'sixth' },
        // A spear is thrown with Athletics but stabbed with Fighting. Ticking
        // this on a ranged/thrown weapon adds a separate adjacent-only
        // Fighting attack with the same damage, alongside the throw.
        { id: 'alsoMelee', label: 'Melee too', type: 'checkbox', width: 'sixth' },
      ],
    },
    {
      kind: 'fields', id: 'arcane', title: 'Arcane Background',
      fields: [
        { id: 'arcaneBackground', label: 'Arcane Background', type: 'text', width: 'third', suggestions: ARCANE_BACKGROUNDS_SWADE },
        { id: 'arcaneSkill', label: 'Arcane skill', type: 'select', width: 'third', options: ARCANE_SKILLS, optionLabels: ARCANE_SKILL_LABELS, default: '' },
        { id: 'pp', label: 'Power Points', type: 'number', width: 'sixth', default: 10 },
        { id: 'maxPp', label: 'Max PP', type: 'number', width: 'sixth', default: 10 },
      ],
    },
    {
      // Self-buff powers with an ongoing stat effect. Casting one ticks its
      // box and files it under Powers Running; the box clears itself when the
      // duration lapses. Toggle by hand for anything the engine didn't cast.
      // The effects are live: Armor/Protection raise Toughness, Deflection
      // raises Parry, Smite adds +2 to wielded weapon damage.
      kind: 'fields', id: 'maintainedPowers', title: 'Maintained Powers (toggle while active; PP by hand)',
      fields: [
        { id: 'armorActive', label: 'Armor (+2 Toughness)', type: 'checkbox', width: 'sixth', default: false },
        { id: 'protectionActive', label: 'Protection (+2 Toughness)', type: 'checkbox', width: 'sixth', default: false },
        { id: 'deflectionActive', label: 'Deflection (+2 Parry)', type: 'checkbox', width: 'sixth', default: false },
        { id: 'smiteActive', label: 'Smite (+2 wielded dmg)', type: 'checkbox', width: 'sixth', default: false },
      ],
    },
    {
      kind: 'list', id: 'powers', title: 'Powers',
      columns: [
        { id: 'name', label: 'Power', type: 'text', width: 'third' },
        { id: 'cost', label: 'PP', type: 'number', width: 'sixth', default: 1 },
        { id: 'effect', label: 'Effect', type: 'select', width: 'sixth', default: 'damage', options: ['damage', 'heal'] },
        { id: 'damage', label: 'Amount', type: 'text', width: 'sixth' },
        { id: 'dtype', label: 'Type', type: 'select', width: 'sixth', default: '', options: ['', ...DAMAGE_TYPES] },
        { id: 'range', label: 'Range ft', type: 'number', width: 'sixth', default: 0 },
        { id: 'save', label: 'Resisted by', type: 'select', width: 'sixth', default: '', options: ['', 'agility', 'smarts', 'spirit', 'strength', 'vigor'] },
        { id: 'onSave', label: 'On success', type: 'select', width: 'sixth', default: 'negate', options: ['negate', 'half'] },
        { id: 'aoeShape', label: 'Area', type: 'select', width: 'sixth', default: '', options: ['', 'sphere', 'cone', 'line', 'cube'] },
        { id: 'aoeSize', label: 'Area ft', type: 'number', width: 'sixth', default: 0 },
        { id: 'condition', label: 'Inflicts', type: 'select', width: 'sixth', default: '', options: ['', 'shaken', 'distracted', 'vulnerable', 'entangled', 'bound', 'stunned', 'frightened', 'blinded', 'invisible', 'prone', 'unconscious'] },
        // The book's DUR column. A bare number is a count of rounds and gets
        // clocked when the power is cast; 10m / 1H / Instant / Special don't.
        { id: 'duration', label: 'Duration', type: 'text', width: 'sixth' },
        { id: 'notes', label: 'Notes', type: 'text', width: 'sixth' },
      ],
    },
    {
      // Powers running right now, counting down. Casting a power whose
      // duration is a round count files it here automatically; the count
      // drops at the end of each of the caster's turns and the row clears
      // itself when it runs out. Editable, so the DM can extend, cut short,
      // or add something the engine didn't put here.
      kind: 'list', id: 'activePowers', title: 'Powers Running (rounds left)',
      columns: [
        { id: 'name', label: 'Power', type: 'text', width: 'third' },
        { id: 'rounds', label: 'Rounds left', type: 'number', width: 'sixth', default: 5 },
        { id: 'upkeep', label: 'PP/round', type: 'number', width: 'sixth', default: 1 },
      ],
    },
    {
      kind: 'list', id: 'armor', title: 'Armor & Shields',
      columns: [
        { id: 'name', label: 'Item', type: 'text', width: 'third' },
        { id: 'armor', label: 'Armor (+Toughness)', type: 'number', width: 'sixth', default: 0 },
        { id: 'parryBonus', label: 'Parry (+shield)', type: 'number', width: 'sixth', default: 0 },
        { id: 'rangedArmor', label: 'Armor vs ranged', type: 'number', width: 'sixth', default: 0 },
        { id: 'equipped', label: 'Worn', type: 'checkbox', width: 'sixth' },
        { id: 'weight', label: 'Weight', type: 'number', width: 'sixth', default: 0 },
        { id: 'notes', label: 'Notes', type: 'text', width: 'sixth' },
      ],
    },
    {
      kind: 'list', id: 'inventory', title: 'Gear',
      columns: [
        { id: 'name', label: 'Item', type: 'text', width: 'third' },
        { id: 'qty', label: 'Qty', type: 'number', width: 'sixth', default: 1 },
        { id: 'weight', label: 'Weight', type: 'number', width: 'sixth', default: 0 },
        { id: 'effect', label: 'Use', type: 'select', width: 'sixth', options: ['none', 'heal', 'damage'], default: 'none' },
        { id: 'amount', label: 'Amount', type: 'text', width: 'sixth' },
        { id: 'equipped', label: 'Equipped', type: 'checkbox', width: 'sixth' },
        { id: 'bonusSkill', label: 'Boosts trait', type: 'text', width: 'sixth', suggestions: [...SKILLS_SWADE, 'Strength', 'Agility', 'Smarts', 'Spirit', 'Vigor'] },
        { id: 'bonusAmt', label: '+', type: 'number', width: 'sixth', default: 0 },
        { id: 'caliber', label: 'Caliber', type: 'text', width: 'sixth' },
        // Counted up, so 0 is a fresh gadget: set it back to 0 to recharge one.
        { id: 'usesSpent', label: 'Uses spent', type: 'number', width: 'sixth', default: 0 },
        { id: 'notes', label: 'Notes', type: 'text', width: 'third' },
      ],
    },
  ],
};

// ---------- Tab 3: Bio ----------

const powersTab: SheetTab = {
  id: 'powers',
  title: 'Bio',
  sections: [
    {
      kind: 'fields', id: 'portrait', title: 'Portrait & Token',
      fields: [
        { id: 'tokenImage', label: 'Token image', type: 'image', width: 'half' },
        { id: 'detailImage', label: 'Detail / portrait', type: 'image', width: 'half' },
        { id: 'tokenColor', label: 'Token color', type: 'color', width: 'half' },
        { id: 'bioPublic', label: 'Profile / Bio (public-facing)', type: 'textarea', width: 'full' },
      ],
    },
    {
      /**
       * This character's own dice.
       *
       * A player running four characters, or a DM running forty, throws the
       * same dice for all of them — so the table cannot tell whose roll is in
       * the air from the felt alone. Set any of these and this character's
       * dice use it; leave one blank and it falls back to whatever that
       * roller picked in their own dice settings, which is what makes an
       * untouched sheet behave exactly as it always did.
       */
      kind: 'fields', id: 'diceLook', title: 'Dice settings',
      // Two halves to the row, so the four colors stack into a 2x2: the trait
      // die and its pips above the Wild Die and its pips, each column the
      // same question asked of the other die. The animation gets the row
      // under them to itself.
      fields: [
        { id: 'diceTraitColor', label: 'Trait die color', type: 'color', width: 'half' },
        { id: 'diceTraitTextColor', label: 'Trait die pip color', type: 'color', width: 'half' },
        { id: 'diceWildColor', label: 'Wild Die color', type: 'color', width: 'half' },
        { id: 'diceWildTextColor', label: 'Wild Die pip color', type: 'color', width: 'half' },
        // The back this character's Action Cards wear, face down on every
        // screen at the table. Sixteen fixed designs rather than a free
        // image: a back everyone recognises at a glance is the point, and
        // sixteen is enough to tell a table apart without a scroll.
        { id: 'cardBack', label: 'Card back', type: 'cardback', width: 'full', default: '' },
        {
          id: 'diceAceStyle', label: 'Ace animation', type: 'select', width: 'full', default: '',
          options: ['', ...ACE_STYLES],
          optionLabels: {
            '': 'Use my own setting', flash: 'Flash', explosion: 'Explosion', flames: 'Flames',
            disco: 'Disco', rainbow: 'Rainbow', smoke: 'Smoke', water: 'Water',
            confetti: 'Confetti', bubblegum: 'Bubble gum',
          },
        },
      ],
    },
  ],
};

/**
 * The sheet a MACHINE gets: the book's own stat block — Size, Handling, Top
 * Speed, Toughness (Armor), Crew, Cost — plus its weapons, which reuse the
 * ordinary attacks table so every existing roll path works unchanged. No
 * attributes, no skills, no Bennies: a vehicle does nothing on its own, it
 * is done TO, and its driver brings the dice.
 */
const vehicleCoreTab: SheetTab = {
  id: 'core',
  title: 'Vehicle',
  sections: [
    {
      kind: 'fields', id: 'identity', title: 'Vehicle',
      fields: [
        { id: 'concept', label: 'Concept', type: 'text', width: 'third', maxLength: CONCEPT_MAX_LEN },
        { id: 'vehicleKind', label: 'Kind', type: 'select', width: 'third', options: [...VEHICLE_KINDS], default: 'ground' },
        { id: 'cost', label: 'Cost', type: 'text', width: 'third' },
        { id: 'size', label: 'Size', type: 'number', width: 'sixth', default: 4 },
        { id: 'handling', label: 'Handling', type: 'number', width: 'sixth', default: 0 },
        { id: 'topSpeed', label: 'Top Speed (mph)', type: 'number', width: 'sixth', default: 30 },
        { id: 'vehicleToughness', label: 'Toughness', type: 'number', width: 'sixth', default: 10 },
        { id: 'vehicleArmor', label: '…of which Armor', type: 'number', width: 'sixth', default: 2 },
        { id: 'heavyArmor', label: 'Heavy Armor', type: 'checkbox', width: 'sixth', default: false },
        { id: 'crew', label: 'Crew', type: 'number', width: 'sixth', default: 1 },
        { id: 'passengers', label: 'Passengers', type: 'number', width: 'sixth', default: 0 },
        { id: 'wounds', label: 'Wounds', type: 'number', width: 'sixth', default: 0 },
        { id: 'maxWoundsOverride', label: 'Wreck cap', type: 'number', width: 'sixth', default: 0, derivedAs: 'placeholder' },
        { id: 'guidanceHits', label: 'Guidance hits', type: 'number', width: 'sixth', default: 0 },
        { id: 'locomotionHits', label: 'Locomotion hits', type: 'number', width: 'sixth', default: 0 },
        { id: 'vehicleFeatures', label: 'Features', type: 'multiselect', width: 'full', default: '', options: [
          'Four-Wheel Drive', 'Tracked', 'Amphibious', 'Hover', 'Night Vision', 'Infrared Night Vision',
          'Stabilizer', 'Improved Stabilizer', 'Reaction Fire', 'Sloped Armor', 'Stealth Paint', 'AMCM', 'Atmospheric',
        ] },
      ],
    },
    {
      kind: 'derived', id: 'derivedStats', title: 'Derived',
      items: [
        { key: 'vehicleHandlingNow', label: 'Handling (after damage)' },
        { key: 'vehicleTopSpeedNow', label: 'Top Speed (after damage)' },
        { key: 'vehicleSeats', label: 'Seats (crew + passengers)' },
        { key: 'vehicleWreck', label: 'Wrecked at' },
      ],
    },
    // The same columns a creature's weapons use, so the whole attack
    // pipeline — Heavy flags, AP, templates, RoF, ammo — works unchanged.
    ...gearTab.sections.filter((sec) => sec.id === 'attacks'),
  ],
};

export const swade: SystemSchema = {
  id: 'swade',
  name: 'Savage Worlds (SWADE)',
  tabs: [coreTab, traitsTab, gearTab, powersTab],
  vehicleTabs: [vehicleCoreTab],

  defaultSheet(): SheetData {
    const sheet: SheetData = {};
    for (const tab of swade.tabs) {
      for (const section of tab.sections) {
        if (section.kind === 'fields') {
          for (const f of section.fields) {
            if (f.default !== undefined) sheet[f.id] = f.default;
          }
        } else if (section.kind === 'list') {
          sheet[section.id] = [];
        }
      }
    }
    // Every SWADE character starts with the core skills at d4.
    sheet.skills = FREE_SKILLS_SWADE.map((name) => ({ name, die: 'd4', notes: '' }));
    return sheet;
  },

  derive(sheet: SheetData): Record<string, number | string> {
    const out: Record<string, number | string> = {};
    if (isVehicle(sheet)) {
      const h = vehicleHandling(sheet);
      out.vehicleHandlingNow = `${h >= 0 ? '+' : ''}${h} on maneuvering rolls`;
      out.vehicleTopSpeedNow = `${vehicleTopSpeed(sheet)} mph`;
      out.vehicleSeats = vehicleSeats(sheet);
      out.vehicleWreck = `${vehicleWoundCap(sheet)} Wounds`;
      out.maxWoundsOverride = vehicleWoundCap(sheet);
      out.vehicleToughness = `${num(sheet, 'vehicleToughness', 8)} (${num(sheet, 'vehicleArmor', 0)})`;
      return out;
    }
    for (const a of ATTRIBUTES_SWADE) {
      out[a.id] = str(sheet, a.id, 'd6');
    }
    // Shown as a badge on the Arcane Background field: what the book gives
    // this background, so the number is on screen rather than in the book.
    const arc = arcaneProfile(str(sheet, 'arcaneBackground', ''));
    if (arc) {
      out.arcaneBackground = `${arc.startingPowers} starting power${arc.startingPowers === 1 ? '' : 's'} · ${arc.powerPoints} PP`;
      out.arcaneSkill = `${arc.skill} (${arc.attribute})`;
    }
    // Everything the Size Table gives this creature, on the Size field.
    const size = num(sheet, 'size', 0);
    const band = scaleBand(size);
    // What the Size number MEANS reads in the Derived list with the rest of
    // the worked-out numbers. As a badge on the field itself it wrapped onto
    // its own line and shoved the input out of step with every neighbour.
    out.scaleBand = `${band.label} ${band.scale >= 0 ? '+' : '−'}${Math.abs(band.scale)}`;
    // The cap this creature has unless somebody overrides it — shown INSIDE
    // the empty override box (see FieldDef.derivedAs), so the field says what
    // it holds and typing over it is how you change it.
    out.maxWoundsOverride = swadeWoundCap({
      wildCard: sheet.wildCard !== false, size, override: num(sheet, 'maxWoundsOverride', 0),
      resilient: str(sheet, 'resilient', ''),
    });
    // Only when there IS cover: a badge reading "none" is noise on every
    // sheet in the campaign for the sake of the rare one that is behind a bar.
    const cov = str(sheet, 'cover', 'none');
    if (isCoverGrade(cov) && cov !== 'none') out.cover = `${COVER_PENALTY[cov]} to attacks against them`;
    out.parry = swadeParry(sheet);
    out.toughness = swadeToughness(sheet);
    out.toughnessRanged = swadeToughness(sheet) + swadeRangedArmor(sheet);
    out.pace = swadePace(sheet);
    // The combat engine resolves attack rolls against derived `ac`: in SWADE
    // that target number is Parry (ranged attacks vs a stationary TN 4 are
    // left to the DM's judgment — Parry is the safe common case).
    out.ac = swadeParry(sheet);
    const penalty = woundPenalty(sheet);
    out.traitPenalty = penalty !== 0 ? fmtMod(penalty) : '—';
    const carried = swadeWeightCarried(sheet);
    const capacity = swadeCarryCapacity(sheet);
    out.weightCarried = `${carried} lb`;
    out.weightCapacity = `${capacity} lb`;
    out.encumbrance = carried > capacity * 4 ? 'Over max load'
      : carried > capacity ? 'Encumbered' : 'Unencumbered';
    return out;
  },

  rollables(sheet: SheetData): Rollable[] {
    const out: Rollable[] = [];
    for (const a of ATTRIBUTES_SWADE) {
      const sides = dieSides(str(sheet, a.id, 'd6'));
      const gear = gearTraitBonus(sheet, a.label);
      out.push({
        id: `trait_${a.id}`,
        label: `${a.label} (d${sides || 4})${gear ? ` [gear ${fmtMod(gear)}]` : ''}`,
        expr: traitExpr(sheet, sides, gear),
        group: 'Attributes',
        d20: false,
      });
    }
    rows(sheet, 'skills').forEach((sk, i) => {
      const name = str(sk, 'name', `Skill ${i + 1}`);
      const sides = dieSides(str(sk, 'die', 'd4'));
      const gear = gearTraitBonus(sheet, name);
      out.push({
        id: `skill_${i}`,
        label: `${name} (d${sides || 4})${gear ? ` [gear ${fmtMod(gear)}]` : ''}`,
        expr: traitExpr(sheet, sides, gear),
        group: 'Skills',
        d20: false,
      });
    });
    out.push({ id: 'unskilled', label: 'Unskilled (d4−2)', expr: traitExpr(sheet, 0), group: 'Skills', d20: false });
    // Jumping: 1″ horizontal (2″ with a running start) is free; rolling
    // Athletics as an action adds +1″, or +2″ on a raise. The roll logs to
    // chat and the jump's distance still spends Pace like any movement.
    out.push({
      id: 'jump',
      label: 'Jump (base 1″, 2″ running start; +1″ on 4+, +2″ on raise)',
      expr: traitExpr(sheet, skillDie(sheet, 'Athletics')),
      group: 'Skills',
      d20: false,
    });
    rows(sheet, 'attacks').forEach((atk, i) => {
      const name = str(atk, 'name', `Attack ${i + 1}`);
      const skill = str(atk, 'skill', 'Fighting');
      // Improvised weapons (a chair, a bottle) fight at −2.
      const improvised = /improvised/i.test(str(atk, 'notes', '')) ? -2 : 0;
      out.push({
        id: `attack_${i}`,
        label: `${name} (${skill}${improvised ? ', improvised −2' : ''})`,
        expr: traitExpr(sheet, skillDie(sheet, skill), improvised),
        group: 'Attacks',
        d20: false,
      });
      // The stabbing side of a thrown spear: same weapon, Fighting roll.
      if (swadeAlsoMelee(atk)) {
        out.push({
          id: `melee_${i}`,
          label: `${name} (Fighting, melee${improvised ? ', improvised −2' : ''})`,
          expr: traitExpr(sheet, skillDie(sheet, 'Fighting'), improvised),
          group: 'Attacks',
          d20: false,
        });
      }
      let dmg = swadeDamageExpr(sheet, str(atk, 'damage', ''));
      // A maintained Smite adds +2 damage to the wielded weapon.
      if (dmg && sheet.smiteActive === true && atk.wielded === true) dmg = `${dmg}+2`;
      if (dmg) {
        out.push({ id: `damage_${i}`, label: `${name} (damage)`, expr: dmg, group: 'Attacks', d20: false });
      }
    });
    // Everyone has fists: Fighting to hit, and the bare Strength die for
    // damage (no Wild Die: damage never gets one). A sheet that already lists
    // its own (Brawler's bigger die, Martial Artist) keeps that row instead.
    if (!rows(sheet, 'attacks').some((a) => /\b(unarmed|punch|fists?|brawl)/i.test(str(a, 'name', '')))) {
      out.push({ id: 'unarmed_attack', label: 'Unarmed (Fighting)', expr: traitExpr(sheet, skillDie(sheet, 'Fighting')), group: 'Attacks', d20: false });
      out.push({ id: 'unarmed_damage', label: 'Unarmed (damage)', expr: `1d${dieSides(str(sheet, 'strength', 'd6')) || 6}!`, group: 'Attacks', d20: false });
    }
    // Powers: the activation roll is the arcane skill's trait roll; the
    // effect roll is whatever the power's Amount column holds.
    const arcaneSkill = str(sheet, 'arcaneSkill', '');
    rows(sheet, 'powers').forEach((pw, i) => {
      const name = str(pw, 'name', `Power ${i + 1}`);
      if (arcaneSkill) {
        out.push({
          id: `power_${i}`,
          label: `${name} (${arcaneSkill}, ${num(pw, 'cost', 1)} PP)`,
          expr: traitExpr(sheet, skillDie(sheet, arcaneSkill)),
          group: 'Powers',
          d20: false,
        });
      }
      const dmg = str(pw, 'damage', '').trim();
      if (dmg) {
        out.push({ id: `powerDamage_${i}`, label: `${name} (effect)`, expr: dmg, group: 'Powers', d20: false });
      }
    });
    const running = dieSides(str(sheet, 'runningDie', 'd6')) || 6;
    out.push({ id: 'running', label: 'Running die', expr: `1d${running}`, group: 'Other', d20: false });
    return out;
  },

  vision(sheet: SheetData): VisionStats {
    return {
      visionRange: num(sheet, 'visionRange', 10),
      darkvision: num(sheet, 'darkvision', 0),
    };
  },

  // Action-deck stand-in: 1d54 over the 54-card deck, high card acts first
  // (53–54 read as the Jokers — take a Benny and act when you like).
  initiativeExpr(): string {
    return '1d54';
  },

  hp(sheet: SheetData): { hp: number; maxHp: number } {
    // SWADE tracks Wounds, not hit points: the "bar" is wound slots left —
    // 3 for a Wild Card, 1 for an Extra, and 3-6 for a vehicle on its way to
    // Wrecked. Damage flows through the wound ladder (swadeDamage.ts);
    // these numbers only feed token bars/notes.
    const maxWounds = isVehicle(sheet) ? vehicleWoundCap(sheet) : sheet.wildCard !== false ? 3 : 1;
    const wounds = Math.max(0, Math.min(maxWounds, num(sheet, 'wounds', 0)));
    return { hp: maxWounds - wounds, maxHp: maxWounds };
  },

  saveIds(): { id: string; label: string }[] {
    return ATTRIBUTES_SWADE.map((a) => ({ id: a.id, label: `${a.label} roll` }));
  },

  // SWADE has no saving throws per se — a "save" is a trait roll against the
  // fixed target number 4 (the DC argument is ignored).
  saveCheck(sheet: SheetData, saveId: string): { expr: string; threshold: number; label: string } {
    const attr = ATTRIBUTES_SWADE.find((a) => a.id === saveId) ?? ATTRIBUTES_SWADE[0];
    const sides = dieSides(str(sheet, attr.id, 'd6'));
    return { expr: traitExpr(sheet, sides), threshold: 4, label: `${attr.label} roll` };
  },
};
