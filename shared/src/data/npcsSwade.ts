// Pre-built Savage Worlds (SWADE) NPCs, in the core-book bestiary style.
// Attributes/skills are trait-die strings; `wild` marks Wild Cards, who roll
// the d6 Wild Die on traits and can take three Wounds where an Extra takes
// one.
//
// Nothing here has hit points, because SWADE has none: a damage roll is
// compared to Toughness, and what comes back is Shaken or a Wound. So a row
// states neither — Toughness derives from Vigor, armor and Size the same way
// it does on a player's sheet, and the wound track comes from `wild`. A row
// that wants a creature tougher says so where the book does: a bigger Vigor
// die, thicker armor, or a Size trait.
//
// `ac` on the entry is derived Parry and `hp` is derived Toughness — both are
// the shared NpcEntry's generic fields, filled with the SWADE numbers that
// answer the same question. `challenge` is a rough tier for sorting.

import { swade, dieSides, swadeToughness } from '../systems/swade.js';
import { CONTENT_SWADE } from './contentSwade.js';
import { slug, type NpcEntry } from './npcTypes.js';
import type { SheetData } from '../types.js';

type Attrs = [string, string, string, string, string]; // agility, smarts, spirit, strength, vigor
type Skill = [string, string];                          // name, die
/** Optional mechanics: a forced trait roll (with outcome + inflicted state)
 *  and/or an area template — resolved by the generic attack pipeline. */
interface AttackMeta {
  save?: 'agility' | 'smarts' | 'spirit' | 'strength' | 'vigor';
  onSave?: 'half' | 'negate';
  /** Modifier on the resisting roll: −2 is "Vigor −2 or Stunned". */
  saveMod?: number;
  condition?: string;
  /** A to-hit attack whose condition is shaken off AFTER it lands: roll to
   *  hit, deal damage, then the target resists with this trait or takes
   *  `condition`. Without it, a to-hit condition simply lands on a hit. */
  riderSave?: 'agility' | 'smarts' | 'spirit' | 'strength' | 'vigor';
  aoeShape?: 'cone' | 'sphere' | 'line';
  aoeSize?: number;
  /** SWADE blast template in tiles-beyond-target (Small 1, Medium 3, Large 5). */
  aoeHexes?: number;
  /** Armor Piercing — ignores this much of the target's Armor. */
  ap?: number;
  /** A Heavy Weapon: cannon, torpedo, main gun. The only thing that hurts
   *  the Heavy Armor every Gargantuan creature and warship carries. */
  heavy?: boolean;
  /** Venomous: a hit that at least Shakes forces a Vigor roll at `poisonMod`;
   *  failing it costs `poisonEffect`. SWADE poison is never a to-hit rider —
   *  the bite has to tell before the venom is in. */
  poison?: boolean;
  /** Same machinery as poison; the card just calls it Infection. */
  infection?: boolean;
  poisonMod?: number;
  poisonEffect?: 'fatigue' | 'shaken' | 'incapacitated' | 'paralyzed';
  /** Lobbed with Athletics (an oil lamp, a grenade) rather than fired. */
  thrown?: boolean;
  /** What the move looks like and why it does what it does — shown on the
   *  attack card. Avoid the words the engine reads out of notes ("thrown",
   *  "RoF n", "improvised") unless they are meant. */
  notes?: string;
  /** Ignores up to 4 points of Scale penalty against something smaller. */
  swat?: boolean;
  /** Templates can be dived away from by default (see the builder below);
   *  set false for one that is too fast or too total to escape. */
  evadable?: boolean;
}
type Attack = [string, 'Fighting' | 'Shooting' | 'Athletics', string, string, number, AttackMeta?]; // name, skill, damage, dtype, range ft
type Armor = [string, number, number];
interface GearMech { heal?: boolean; qty?: number; rangeFt?: number }                  // name, armor, parryBonus

interface Row {
  name: string;
  category: string;
  tier: number;
  wild: boolean;
  attrs: Attrs;
  skills: Skill[];
  attacks: Attack[];
  armor?: Armor[];
  /** Racial traits granting a flat Toughness bonus (Size, mainly), as
   *  [name, bonus] — feeds the same derived-stat path Edges use. */
  traits?: [string, number][];
  /** Edge names; their live modifier columns are pulled from the compendium
   *  so a named Edge actually moves the sheet (Mr. Fix It's +2 Repair, …). */
  edges?: string[];
  /** [name, severity] — Hindrances are roleplay guidance plus any modifier
   *  columns the compendium entry carries. */
  hindrances?: [string, 'Minor' | 'Major'][];
  /** Non-weapon kit: [name, notes, mech?]. Rollable weapons belong in
   *  `attacks`. `mech` makes a row a real action: `heal` is a Healing roll
   *  (a success mends a Wound, a raise two) spent from `qty` uses. */
  gear?: [string, string, GearMech?][];
  /**
   * An arcane caster's background, skill and pool — and the powers it knows.
   *
   * Existing arcane rows describe their magic in the note, which reads fine
   * and rolls nothing. A row that gives its powers HERE gets them on the
   * sheet's Powers list instead, where the DM can actually cast them: the
   * same list a player's caster uses, so range, resisting trait and inflicted
   * condition all run through the machinery that already exists.
   */
  arcane?: {
    background: string;
    skill: string;
    pp: number;
    powers: Array<{
      name: string; cost: number; notes: string;
      damage?: string; dtype?: string; range?: number;
      save?: 'agility' | 'smarts' | 'spirit' | 'strength' | 'vigor';
      onSave?: 'negate' | 'half';
      condition?: string; duration?: string;
      aoeShape?: 'sphere' | 'cone' | 'line' | 'cube'; aoeSize?: number;
    }>;
  };
  pace?: number;
  /** Comma list of damage types the engine shifts by 4 (sheet `resist`). */
  resist?: string;
  /** Comma list of damage types the engine zeroes (sheet `immune` field). */
  immune?: string;
  /** Comma list of damage types that come in 4 higher — and, for an
   *  Invulnerable creature, the only things that can Wound it at all. */
  vulnerable?: string;
  /** Being Shaken twice does not become a Wound. */
  hardy?: boolean;
  /** No Fear checks, and Intimidation finds nothing to grip. */
  fearless?: boolean;
  /** Only Heavy Weapons can hurt it. Gargantuan (Size 12+) creatures get this
   *  from their Size and need not state it; the flag is for the armoured
   *  thing that is merely Huge, like a tank. */
  heavyArmor?: boolean;
  /** Heals a Wound on a Vigor roll — every round (fast) or on the DM's call. */
  regeneration?: 'fast' | 'slow';
  /**
   * This row is a MACHINE: it gets the vehicle sheet (Handling, Top Speed,
   * Toughness-with-Armor, Crew) instead of a creature's, takes damage on the
   * vehicle ladder, and spawns already rideable with this many seats.
   */
  vehicle?: {
    kind: 'ground' | 'watercraft' | 'aircraft' | 'spacecraft';
    size: number; handling: number; topSpeed: number;
    toughness: number; armor: number;
    crew: number; passengers?: number;
    cost?: string; features?: string[];
  };
  /** Never alive: repaired, not healed. */
  construct?: boolean;
  /** Physically dead and still going: +2 Toughness, magic mends it. */
  undead?: boolean;
  /** Nothing Wounds it except what its `vulnerable` list names. */
  invulnerable?: boolean;
  /** An elite Extra: one Wound before it drops, or two. */
  resilient?: 'resilient' | 'veryResilient';
  /** Ignores the Dim/Dark attack penalty (not Pitch Darkness). */
  lowLightVision?: boolean;
  /** Halves illumination penalties against anything that gives off heat. */
  infravision?: boolean;
  note?: string;
}

const ROWS: Row[] = [
  // ---------- People ----------
  { name: 'Townsfolk', category: 'People', tier: 0, wild: false, attrs: ['d6', 'd6', 'd6', 'd6', 'd6'], skills: [['Common Knowledge', 'd6'], ['Notice', 'd4'], ['Persuasion', 'd6']], attacks: [['Fists', 'Fighting', '1d6!', 'bludgeoning', 5]], note: 'An ordinary citizen.' },
  { name: 'Thug', category: 'People', tier: 1, wild: false, attrs: ['d6', 'd4', 'd6', 'd8', 'd6'], skills: [['Fighting', 'd6'], ['Intimidation', 'd6'], ['Stealth', 'd4']], attacks: [['Club', 'Fighting', '1d8!+1d4!', 'bludgeoning', 5]], note: 'Hired muscle.' },
  { name: 'Bandit', category: 'People', tier: 1, wild: false, attrs: ['d8', 'd6', 'd6', 'd6', 'd6'], skills: [['Fighting', 'd6'], ['Shooting', 'd6'], ['Stealth', 'd8'], ['Notice', 'd6']], attacks: [['Short Sword', 'Fighting', '1d6!+1d6!', 'slashing', 5], ['Bow', 'Shooting', '2d6!', 'piercing', 60]], armor: [['Leather Jacket', 1, 0]], note: 'Highway robber.' },
  { name: 'Cultist', category: 'People', tier: 1, wild: false, attrs: ['d6', 'd6', 'd8', 'd6', 'd6'], skills: [['Fighting', 'd6'], ['Occult', 'd6'], ['Stealth', 'd6']], attacks: [['Ritual Dagger', 'Fighting', '1d6!+1d4!', 'piercing', 5]], note: 'Fanatic — fights to the death.' },
  { name: 'Cult Leader', category: 'People', tier: 3, wild: true, attrs: ['d6', 'd8', 'd10', 'd6', 'd8'], skills: [['Fighting', 'd6'], ['Occult', 'd10'], ['Spellcasting', 'd10'], ['Intimidation', 'd8']], attacks: [['Sacrificial Blade', 'Fighting', '1d6!+1d6!', 'slashing', 5], ['Bolt', 'Shooting', '2d6!', 'energy', 288]], note: 'Wild Card. Arcane Background (Magic), 15 PP.' },
  { name: 'Gunslinger', category: 'People', tier: 3, wild: true, attrs: ['d10', 'd6', 'd8', 'd6', 'd8'], skills: [['Shooting', 'd10'], ['Fighting', 'd6'], ['Notice', 'd8'], ['Intimidation', 'd8']], attacks: [['.44 Magnum', 'Shooting', '2d6!+1', 'kinetic', 60], ['Knife', 'Fighting', '1d6!+1d4!', 'piercing', 5]], note: 'Wild Card. Quick; Marksman.' },

  // ---------- Soldiers & Lawmen ----------
  { name: 'Town Guard', category: 'Soldiers & Lawmen', tier: 1, wild: false, attrs: ['d6', 'd6', 'd6', 'd6', 'd6'], skills: [['Fighting', 'd6'], ['Shooting', 'd6'], ['Notice', 'd6'], ['Intimidation', 'd6']], attacks: [['Spear', 'Fighting', '1d6!+1d6!', 'piercing', 10], ['Crossbow', 'Shooting', '2d6!', 'piercing', 60]], armor: [['Chain Mail', 3, 0], ['Medium Shield', 0, 2]] },
  { name: 'Soldier', category: 'Soldiers & Lawmen', tier: 2, wild: false, attrs: ['d6', 'd6', 'd6', 'd6', 'd6'], skills: [['Athletics', 'd6'], ['Common Knowledge', 'd6'], ['Fighting', 'd6'], ['Intimidation', 'd6'], ['Notice', 'd6'], ['Persuasion', 'd6'], ['Shooting', 'd6'], ['Stealth', 'd4']], attacks: [['Weapon', 'Fighting', '1d6!+1d6!', 'slashing', 5]], edges: ['Soldier'], note: 'Savage Worlds bestiary. Goons, grunts, soldiers or others with basic training who serve as foot soldiers for more powerful characters. They should be customized and outfitted for their particular role.', pace: 6 },
  { name: 'Knight', category: 'Soldiers & Lawmen', tier: 3, wild: false, attrs: ['d6', 'd6', 'd8', 'd10', 'd8'], skills: [['Fighting', 'd10'], ['Riding', 'd8'], ['Intimidation', 'd8']], attacks: [['Long Sword', 'Fighting', '1d10!+1d8!', 'slashing', 5]], armor: [['Plate Corselet', 4, 0], ['Large Shield', 0, 3]] },
  { name: 'Veteran Officer', category: 'Soldiers & Lawmen', tier: 3, wild: true, attrs: ['d8', 'd8', 'd8', 'd8', 'd8'], skills: [['Fighting', 'd8'], ['Shooting', 'd8'], ['Battle', 'd8'], ['Notice', 'd8'], ['Intimidation', 'd8']], attacks: [['9mm Pistol', 'Shooting', '2d6!', 'kinetic', 60], ['Saber', 'Fighting', '1d8!+1d6!', 'slashing', 5]], armor: [['Kevlar Vest', 2, 0]], note: 'Wild Card. Command; Hold the Line.' },

  // ---------- Creatures ----------
  { name: 'Wolf', category: 'Creatures', tier: 1, wild: false, attrs: ['d8', 'd6', 'd6', 'd6', 'd6'], skills: [['Athletics', 'd8'], ['Fighting', 'd6'], ['Notice', 'd6'], ['Stealth', 'd8']], attacks: [['Bite', 'Fighting', '1d6!+1d4!', 'piercing', 5]], traits: [['Size -1', -1]], edges: ['Alertness'], note: 'Savage Worlds bestiary, the Dog/Wolf entry. Covers large attack dogs such as Rottweilers and Dobermans, as well as wolves, hyenas and the like. Speed: d10 running die. Size -1: their heads come to an average human\u2019s waist and they weigh about 60 lbs.', pace: 8, lowLightVision: true },
  { name: 'Bear', category: 'Creatures', tier: 3, wild: false, attrs: ['d6', 'd6', 'd8', 'd12', 'd12'], skills: [['Athletics', 'd8'], ['Fighting', 'd8'], ['Notice', 'd8'], ['Stealth', 'd8']], attacks: [['Bite/Claws', 'Fighting', '1d12!+2+1d6!', 'slashing', 5]], traits: [['Size +2', 2]], edges: ['Brute'], note: 'Savage Worlds bestiary. The larger ursines: grizzlies, Kodiaks and polar bears. A favored tactic is to grapple and bite. Size 2: these creatures can stand up to 8 feet tall and weigh over 1,000 lbs. Strength d12+2 is baked into the damage.', pace: 8 },
  { name: 'Lion', category: 'Creatures', tier: 2, wild: false, attrs: ['d8', 'd6', 'd6', 'd12', 'd8'], skills: [['Athletics', 'd10'], ['Fighting', 'd8'], ['Notice', 'd8'], ['Stealth', 'd10']], attacks: [['Bite/Claws', 'Fighting', '1d12!+1d6!', 'slashing', 5]], traits: [['Size +1', 1]], edges: ['Frenzy (Improved)'], note: 'Savage Worlds bestiary. The kings of the jungle, fierce predators in open grassland where their prey cannot seek refuge. Low Light Vision: lions ignore penalties for Dim and Dark Illumination. Pounce: a lion that leaps at least a few feet into a Wild Attack adds +4 to its damage instead of +2. Size 1: typical males are about 400 lbs.', pace: 8, lowLightVision: true },
  { name: 'Giant Spider', category: 'Creatures', tier: 2, wild: false, attrs: ['d10', 'd4', 'd6', 'd10', 'd6'], skills: [['Athletics', 'd10'], ['Fighting', 'd8'], ['Intimidation', 'd10'], ['Notice', 'd8'], ['Shooting', 'd10'], ['Stealth', 'd10']], attacks: [['Bite', 'Fighting', '1d10!+1d4!', 'piercing', 5, { poison: true, poisonMod: 0, poisonEffect: 'incapacitated' }], ['Web', 'Shooting', '0', 'kinetic', 6, { save: 'agility', onSave: 'negate', condition: 'entangled' }]], traits: [['Size -1', -1]], note: 'Savage Worlds bestiary. Giant spiders are about the size of large dogs and live in nests of 1d6+2 arachnids. They frequently go hunting in packs when prey is scarce in their lair, and their dens are littered with the bones and treasures of their victims. Poison: usually Mild or Lethal, the GM\u2019s call. Size -1: these spiders are dog-sized. Wall Walker: the creatures move at their full Pace on walls and ceilings. Webbing: the spiders can cast webs from their thorax that are the size of Small Blast Templates, a Shooting roll with a Range of 6. A hit means the victim is Entangled, or Bound with a raise.', pace: 8 },
  { name: 'Orc', category: 'Creatures', tier: 1, wild: false, attrs: ['d6', 'd6', 'd6', 'd8', 'd8'], skills: [['Athletics', 'd6'], ['Common Knowledge', 'd6'], ['Fighting', 'd6'], ['Intimidation', 'd8'], ['Notice', 'd6'], ['Persuasion', 'd4'], ['Shooting', 'd6'], ['Stealth', 'd6']], attacks: [['Scimitar', 'Fighting', '1d8!+1d8!', 'slashing', 5]], armor: [['Leather Armor', 1, 0]], traits: [['Size +1', 1]], edges: ['Brute'], note: 'Savage Worlds bestiary. Savage, green-skinned humanoids with pig-like features, including snouts and sometimes even tusks. They have foul tempers and rarely take prisoners. Infravision: halve penalties for Illumination when attacking warm targets. Size 1: orcs are slightly larger than humans.', pace: 6, infravision: true },
  { name: 'Orc Chieftain', category: 'Creatures', tier: 3, wild: true, attrs: ['d8', 'd8', 'd6', 'd10', 'd10'], skills: [['Athletics', 'd8'], ['Common Knowledge', 'd8'], ['Fighting', 'd12'], ['Intimidation', 'd10'], ['Notice', 'd6'], ['Persuasion', 'd6'], ['Shooting', 'd8'], ['Stealth', 'd6']], attacks: [['Great Axe', 'Fighting', '1d10!+1d10!', 'slashing', 5]], armor: [['Plate Corselet, Chain Arms & Legs', 4, 0]], traits: [['Size +1', 1]], edges: ['Brute', 'Sweep'], note: 'Savage Worlds bestiary. The leader of a small orc clan is always the most deadly brute in the bunch. Orc chieftains generally have a magical item or two in settings where such things are relatively common. Infravision: halve penalties for Illumination when attacking warm targets. Size 1: orcs are slightly larger than humans.', pace: 6, infravision: true },
  { name: 'Goblin', category: 'Creatures', tier: 0, wild: false, attrs: ['d8', 'd6', 'd6', 'd4', 'd6'], skills: [['Athletics', 'd6'], ['Common Knowledge', 'd10'], ['Fighting', 'd6'], ['Notice', 'd6'], ['Persuasion', 'd4'], ['Shooting', 'd6'], ['Stealth', 'd8'], ['Taunt', 'd6']], attacks: [['Short Spear', 'Fighting', '1d4!+1d4!', 'piercing', 5], ['Bow', 'Shooting', '2d6!', 'piercing', 12]], traits: [['Size -1', -1]], hindrances: [['Greedy', 'Major']], note: 'Savage Worlds bestiary. In the original tales, goblins were terrifying creatures that stole into homes in the middle of the night to steal and eat unruly children. Infravision: halve penalties for Illumination when attacking warm targets. Size -1: goblins stand 3 to 4 feet tall. Bow range 12/24/48.', pace: 5, infravision: true },
  { name: 'Ogre', category: 'Creatures', tier: 3, wild: false, attrs: ['d6', 'd4', 'd6', 'd12', 'd12'], skills: [['Athletics', 'd6'], ['Common Knowledge', 'd6'], ['Fighting', 'd8'], ['Intimidation', 'd8'], ['Notice', 'd4'], ['Persuasion', 'd4']], attacks: [['Massive Club', 'Fighting', '1d12!+2+1d8!', 'bludgeoning', 5]], armor: [['Thick Hide', 1, 0]], traits: [['Size +2', 2]], edges: ['Brute', 'Sweep'], note: 'Savage Worlds bestiary. Ogres are kin to orcs and lesser giants, often taken in by orc clans who respect the dumb brutes for their savagery and strength. Resilient: an ogre can take one Wound before it is Incapacitated. Size 2: most ogres are over 8 feet tall with pot-bellies and massive arms and legs. Strength d12+2 is baked into the damage.', pace: 7, resilient: 'resilient' },
  { name: 'Troll', category: 'Creatures', tier: 4, wild: false, attrs: ['d6', 'd4', 'd6', 'd12', 'd10'], skills: [['Athletics', 'd8'], ['Common Knowledge', 'd6'], ['Fighting', 'd8'], ['Intimidation', 'd10'], ['Notice', 'd6'], ['Stealth', 'd6']], attacks: [['Spiked Club', 'Fighting', '1d12!+2+1d8!', 'bludgeoning', 5], ['Bite/Claws', 'Fighting', '1d12!+2+1d4!', 'slashing', 5]], armor: [['Rubbery Hide', 1, 0]], traits: [['Size +1', 1]], edges: ['Brute', 'Sweep (Improved)'], note: 'Savage Worlds bestiary. Horrid, flesh-eating creatures who live in deep woods, beneath bridges, or in hidden mountain caves; in modern games and fiction they regenerate damage other than that caused by fire. Fast Regeneration: a troll may attempt a natural healing roll every round, even if Incapacitated, unless their Wounds were caused by fire or flame or they are put to the torch afterward. Resilient: a troll can take one Wound before it is Incapacitated. Size 1: trolls are tall, lanky creatures over 8 feet tall.', pace: 7, regeneration: 'fast', resilient: 'resilient' },
  { name: 'Young Dragon', category: 'Creatures', tier: 5, wild: true, attrs: ['d8', 'd8', 'd10', 'd12', 'd12'], skills: [['Fighting', 'd10'], ['Notice', 'd8'], ['Intimidation', 'd12'], ['Athletics', 'd8']], attacks: [['Claws & Bite', 'Fighting', '1d12!+1d8!', 'slashing', 10], ['Fiery Breath', 'Athletics', '3d6!', 'fire', 0, { save: 'agility', onSave: 'half', aoeShape: 'cone', aoeSize: 54 }]], armor: [['Scaly Hide', 4, 0]], pace: 8, note: 'Wild Card. Size 6; flight.' },

  // ---------- Undead & Horrors ----------
  { name: 'Skeleton', category: 'Undead & Horrors', tier: 1, wild: false, attrs: ['d8', 'd4', 'd4', 'd6', 'd6'], skills: [['Athletics', 'd6'], ['Fighting', 'd6'], ['Intimidation', 'd6'], ['Notice', 'd4'], ['Shooting', 'd6']], attacks: [['Claws', 'Fighting', '1d6!+1d4!', 'slashing', 5]], resist: 'piercing', note: 'Savage Worlds bestiary. The skin has already rotted from these risen dead, leaving them slightly quicker than their flesh-laden zombie counterparts. They are often found swarming in vile necromancers\u2019 legions. Gear varies. Fearless: immune to Fear and Intimidation. Undead: +2 Toughness, +2 to recover from being Shaken, no additional damage from Called Shots, ignores 1 point of Wound penalties, doesn\u2019t breathe, immune to disease and poison.', pace: 7, fearless: true, undead: true },
  { name: 'Zombie', category: 'Undead & Horrors', tier: 1, wild: false, attrs: ['d6', 'd4', 'd4', 'd6', 'd6'], skills: [['Athletics', 'd4'], ['Fighting', 'd6'], ['Intimidation', 'd6'], ['Notice', 'd4'], ['Shooting', 'd6']], attacks: [['Bite/Claws', 'Fighting', '1d6!', 'slashing', 5]], resist: 'piercing', note: 'Savage Worlds bestiary. These walking dead are typical groaning fiends looking for fresh meat. Fearless: immune to Fear and Intimidation. Undead: +2 Toughness, +2 to recover from being Shaken, no additional damage from Called Shots, ignores 1 point of Wound penalties, doesn\u2019t breathe, immune to disease and poison. Weakness (Head): Called Shots to a zombie\u2019s head do the usual +4 damage.', pace: 4, fearless: true, undead: true },
  { name: 'Ghost', category: 'Undead & Horrors', tier: 3, wild: false, attrs: ['d6', 'd6', 'd10', 'd6', 'd6'], skills: [['Athletics', 'd6'], ['Common Knowledge', 'd8'], ['Fighting', 'd6'], ['Intimidation', 'd12'], ['Notice', 'd12'], ['Stealth', 'd12'], ['Taunt', 'd10']], attacks: [['Thrown Object', 'Athletics', '1d6!+1d4!', 'bludgeoning', 10]], immune: 'slashing,piercing,bludgeoning', note: 'Savage Worlds bestiary. Specters, shades and phantoms sometimes return from death to haunt the living or fulfill some unfinished business. Ethereal: ghosts can become invisible and immaterial at will and can only be harmed by magical attacks. Fear (-2): ghosts cause Fear checks at -2 when they let themselves be seen.', pace: 6 },
  { name: 'Werewolf', category: 'Undead & Horrors', tier: 4, wild: true, attrs: ['d8', 'd6', 'd6', 'd12', 'd10'], skills: [['Athletics', 'd8'], ['Common Knowledge', 'd8'], ['Fighting', 'd12'], ['Intimidation', 'd10'], ['Notice', 'd12'], ['Stealth', 'd10'], ['Survival', 'd8']], attacks: [['Bite/Claws', 'Fighting', '1d12!+2+1d8!', 'slashing', 5, { infection: true, poisonMod: 0, poisonEffect: 'shaken' }]], traits: [['Size +1', 1]], note: 'Savage Worlds bestiary. When a full moon emerges, humans infected with lycanthropy lose control and become snarling creatures bent on murder. Some embrace their cursed state and revel in the destruction they cause. Fast Regeneration: a werewolf may attempt a natural healing roll every round unless the Wounds were caused by silvered objects. Fear (-2): werewolves chill the blood of all who see them. Infection: anyone slain by a werewolf has a 50% chance of rising as a werewolf themselves. Infravision: halve penalties for Illumination when attacking warm targets. Size 1: werewolves are stout creatures.', pace: 8, regeneration: 'fast', lowLightVision: true, infravision: true },
  // ---------- Animals ----------
  { name: 'Guard Dog', category: 'Animals', tier: 0, wild: false, attrs: ['d8', 'd4', 'd6', 'd6', 'd6'], skills: [['Fighting', 'd6'], ['Notice', 'd10']], attacks: [['Bite', 'Fighting', '1d6!+1d4!', 'piercing', 5]], pace: 8, note: 'Keen nose: +2 Notice by scent.' },
  { name: 'Riding Horse', category: 'Animals', tier: 1, wild: false, attrs: ['d8', 'd4', 'd6', 'd12', 'd8'], skills: [['Athletics', 'd6'], ['Fighting', 'd4'], ['Notice', 'd6']], attacks: [['Kick', 'Fighting', '1d12!+1d4!', 'bludgeoning', 5]], traits: [['Size +2', 2]], edges: ['Fleet-Footed'], note: 'Savage Worlds bestiary. Riding horses compromise speed with carrying capacity. Kick: to the front or rear as desired. Size 2: a typical quarter horse of about 1,000 lbs.', pace: 12 },
  { name: 'Warhorse', category: 'Animals', tier: 2, wild: false, attrs: ['d6', 'd4', 'd6', 'd12', 'd10'], skills: [['Athletics', 'd6'], ['Fighting', 'd8'], ['Notice', 'd6']], attacks: [['Kick', 'Fighting', '1d12!+2+1d4!', 'bludgeoning', 5]], traits: [['Size +3', 3]], edges: ['Fleet-Footed'], note: 'Savage Worlds bestiary. Large beasts trained for aggression and taught to fight with both hooves. Kick: to the front or rear as desired. Size 3: warhorses are large creatures bred for their power and stature. Strength d12+2 is baked into the damage.', pace: 8 },
  { name: 'Boar', category: 'Animals', tier: 1, wild: false, attrs: ['d8', 'd4', 'd8', 'd10', 'd10'], skills: [['Fighting', 'd8'], ['Notice', 'd6']], attacks: [['Tusks', 'Fighting', '1d10!+1d6!', 'slashing', 5]], armor: [['Thick Hide', 1, 0]], pace: 8, note: 'Berserk when wounded; fights past the point of sense.' },
  { name: 'Giant Snake', category: 'Animals', tier: 2, wild: false, attrs: ['d8', 'd4', 'd6', 'd10', 'd8'], skills: [['Fighting', 'd8'], ['Stealth', 'd10'], ['Notice', 'd6']], attacks: [['Bite', 'Fighting', '1d10!+1d4!', 'piercing', 5, { save: 'vigor', onSave: 'half', condition: 'distracted' }], ['Constrict', 'Fighting', '1d10!+1d6!', 'bludgeoning', 5, { save: 'strength', onSave: 'negate', condition: 'entangled' }]], pace: 6, note: 'Venomous bite; crushing coils.' },
  { name: 'Crocodile', category: 'Animals', tier: 2, wild: false, attrs: ['d4', 'd4', 'd6', 'd10', 'd10'], skills: [['Athletics', 'd6'], ['Fighting', 'd8'], ['Notice', 'd8'], ['Stealth', 'd8']], attacks: [['Bite', 'Fighting', '1d10!+1d6!', 'piercing', 5]], armor: [['Thick Skin', 2, 0]], traits: [['Size +1', 1]], note: 'Savage Worlds bestiary, covering both alligators and crocodiles at an average specimen of either. Aquatic: Pace 5 in water. Rollover: gators and crocs grasp prey in their vice-like jaws and roll with them, so a hit with a raise does bonus damage on a d10 instead of a d6. Size 1: common gators are about 6 to 7 feet long and weigh just under 500 lbs.', pace: 3 },
  { name: 'Shark', category: 'Animals', tier: 3, wild: false, attrs: ['d8', 'd4', 'd6', 'd10', 'd8'], skills: [['Athletics', 'd8'], ['Fighting', 'd8'], ['Notice', 'd12'], ['Stealth', 'd8']], attacks: [['Bite', 'Fighting', '1d10!+1d6!', 'piercing', 5]], traits: [['Size +1', 1]], note: 'Savage Worlds bestiary, covering bull sharks and white tips. A bull shark uses Strength d12 instead. Aquatic: Pace 10. Size 1: sharks up to 500 lbs.', pace: 6 },
  { name: 'Eagle', category: 'Animals', tier: 0, wild: false, attrs: ['d10', 'd4', 'd6', 'd4', 'd6'], skills: [['Fighting', 'd6'], ['Notice', 'd12']], attacks: [['Talons', 'Fighting', '1d4!+1d4!', 'slashing', 5]], pace: 4, note: 'Size −1; flies at Pace 24. Exceptional eyesight.' },
  { name: 'Rat Swarm', category: 'Animals', tier: 1, wild: false, attrs: ['d8', 'd4', 'd6', 'd8', 'd6'], skills: [['Fighting', 'd8'], ['Notice', 'd6']], attacks: [['Swarming Bites', 'Fighting', '2d4!', 'piercing', 0, { aoeShape: 'sphere', aoeHexes: 1 }]], pace: 8, resist: 'slashing, piercing', note: 'Swarm: covers a small template and splits around blades — only area attacks hurt it properly.' },
  { name: 'Bat Swarm', category: 'Animals', tier: 1, wild: false, attrs: ['d10', 'd4', 'd6', 'd6', 'd6'], skills: [['Fighting', 'd8'], ['Notice', 'd10']], attacks: [['Swarming Bites', 'Fighting', '2d4!', 'piercing', 0, { aoeShape: 'sphere', aoeHexes: 1 }]], pace: 2, resist: 'slashing, piercing', note: 'Swarm; flies at Pace 12. Blinds and panics those it engulfs.' },
  { name: 'Great Ape', category: 'Animals', tier: 3, wild: false, attrs: ['d8', 'd6', 'd6', 'd12', 'd10'], skills: [['Fighting', 'd8'], ['Athletics', 'd10'], ['Intimidation', 'd10']], attacks: [['Slam', 'Fighting', '1d12!+1d6!', 'bludgeoning', 5]], note: 'Size 2. Climbs at full Pace.' },
  { name: 'Elephant', category: 'Animals', tier: 4, wild: false, attrs: ['d6', 'd6', 'd8', 'd12', 'd12'], skills: [['Fighting', 'd8'], ['Notice', 'd8']], attacks: [['Trample', 'Fighting', '1d12!+1d8!', 'bludgeoning', 5], ['Tusks', 'Fighting', '1d12!+1d6!', 'piercing', 10]], armor: [['Thick Hide', 3, 0]], pace: 8, note: 'Size 6; a charging elephant is nearly unstoppable.' },
  { name: 'Bull', category: 'Animals', tier: 2, wild: false, attrs: ['d6', 'd4', 'd6', 'd12', 'd12'], skills: [['Athletics', 'd8'], ['Fighting', 'd4'], ['Notice', 'd6']], attacks: [['Horns', 'Fighting', '1d12!+3+1d6!', 'piercing', 5]], traits: [['Size +3', 3]], note: 'Savage Worlds bestiary. Usually only aggressive toward humans when enraged. Size 3: most bulls weigh just under a ton. Strength d12+3 is baked into the damage.', pace: 7 },
  { name: 'Dire Wolf', category: 'Animals', tier: 3, wild: false, attrs: ['d8', 'd4', 'd6', 'd8', 'd8'], skills: [['Athletics', 'd8'], ['Fighting', 'd8'], ['Intimidation', 'd8'], ['Notice', 'd6'], ['Stealth', 'd8']], attacks: [['Bite', 'Fighting', '1d8!+1d6!', 'piercing', 5]], edges: ['Alertness'], note: 'Savage Worlds bestiary. Very large and feral canines, often used by orcs as attack dogs. They also roam in packs in the deepest, darkest woods. Speed: d10 running die.', pace: 10, lowLightVision: true },

  // ---------- More folk ----------
  { name: 'Cutpurse', category: 'People', tier: 0, wild: false, attrs: ['d8', 'd6', 'd6', 'd4', 'd6'], skills: [['Fighting', 'd4'], ['Stealth', 'd8'], ['Thievery', 'd8'], ['Notice', 'd6']], attacks: [['Knife', 'Fighting', '1d4!+1d4!', 'piercing', 5]], note: 'Runs the moment a fight looks even.' },
  { name: 'Assassin', category: 'People', tier: 4, wild: true, attrs: ['d10', 'd8', 'd8', 'd6', 'd8'], skills: [['Fighting', 'd10'], ['Shooting', 'd8'], ['Stealth', 'd12'], ['Thievery', 'd8'], ['Notice', 'd8']], attacks: [['Poisoned Blade', 'Fighting', '1d6!+1d6!', 'piercing', 5, { save: 'vigor', onSave: 'half', condition: 'distracted' }], ['Crossbow', 'Shooting', '2d6!', 'piercing', 60]], armor: [['Leather Jacket', 1, 0]], note: 'Wild Card. +2 damage against a foe unaware of them.' },
  { name: 'Priest', category: 'People', tier: 2, wild: false, attrs: ['d6', 'd8', 'd10', 'd6', 'd6'], skills: [['Faith', 'd8'], ['Persuasion', 'd8'], ['Occult', 'd6'], ['Healing', 'd8']], attacks: [['Mace', 'Fighting', '1d6!+1d6!', 'bludgeoning', 5]], note: 'Arcane Background (Miracles), 10 Power Points.' },
  { name: 'Hedge Wizard', category: 'People', tier: 2, wild: false, attrs: ['d4', 'd10', 'd6', 'd4', 'd6'], skills: [['Spellcasting', 'd8'], ['Academics', 'd8'], ['Occult', 'd8'], ['Notice', 'd6']], attacks: [['Staff', 'Fighting', '1d4!+1d4!', 'bludgeoning', 10], ['Bolt', 'Shooting', '2d6!', 'energy', 144]], note: 'Arcane Background (Magic), 10 Power Points.' },
  { name: 'Noble', category: 'People', tier: 1, wild: false, attrs: ['d6', 'd8', 'd6', 'd6', 'd6'], skills: [['Persuasion', 'd10'], ['Common Knowledge', 'd8'], ['Fighting', 'd6'], ['Riding', 'd8']], attacks: [['Rapier', 'Fighting', '1d6!+1d4!', 'piercing', 5]], note: 'Travels with retainers and expects deference.' },
  { name: 'Sheriff', category: 'Soldiers & Lawmen', tier: 3, wild: true, attrs: ['d6', 'd8', 'd8', 'd8', 'd8'], skills: [['Shooting', 'd10'], ['Fighting', 'd8'], ['Intimidation', 'd8'], ['Notice', 'd8']], attacks: [['Revolver', 'Shooting', '2d6!+1', 'kinetic', 60], ['Rifle Butt', 'Fighting', '1d8!+1d4!', 'bludgeoning', 5]], note: 'Wild Card. Knows every face in town.' },
  { name: 'Archer', category: 'Soldiers & Lawmen', tier: 2, wild: false, attrs: ['d8', 'd6', 'd6', 'd6', 'd6'], skills: [['Shooting', 'd10'], ['Fighting', 'd6'], ['Notice', 'd8']], attacks: [['Longbow', 'Shooting', '2d6!', 'piercing', 60], ['Short Sword', 'Fighting', '1d6!+1d6!', 'slashing', 5]], armor: [['Leather Armor', 2, 0]], note: 'Aims from cover and falls back rather than trade blows.' },
  { name: 'Mercenary Captain', category: 'Soldiers & Lawmen', tier: 4, wild: true, attrs: ['d8', 'd8', 'd8', 'd10', 'd8'], skills: [['Fighting', 'd10'], ['Shooting', 'd8'], ['Battle', 'd8'], ['Intimidation', 'd10']], attacks: [['Battle Axe', 'Fighting', '1d10!+1d8!', 'slashing', 5]], armor: [['Chain Mail', 3, 0], ['Medium Shield', 0, 2]], note: 'Wild Card. Commands: nearby allies get +1 to recover from Shaken.' },
  { name: 'Sniper', category: 'Soldiers & Lawmen', tier: 3, wild: false, attrs: ['d8', 'd8', 'd6', 'd6', 'd6'], skills: [['Shooting', 'd12'], ['Stealth', 'd10'], ['Notice', 'd10']], attacks: [['Sniper Rifle', 'Shooting', '2d10!', 'kinetic', 300]], armor: [['Kevlar Vest', 2, 0]], note: 'Ignores the Aim penalty; strikes from well outside reply range.' },

  // ---------- Fantasy creatures ----------
  { name: 'Kobold', category: 'Creatures', tier: 0, wild: false, attrs: ['d8', 'd6', 'd4', 'd4', 'd6'], skills: [['Fighting', 'd6'], ['Stealth', 'd8'], ['Notice', 'd6'], ['Thievery', 'd6']], attacks: [['Spear', 'Fighting', '1d4!+1d6!', 'piercing', 10]], note: 'Size −1; fights dirty, sets traps, and flees when outmatched.' },
  { name: 'Hobgoblin', category: 'Creatures', tier: 2, wild: false, attrs: ['d8', 'd6', 'd6', 'd8', 'd8'], skills: [['Fighting', 'd8'], ['Shooting', 'd6'], ['Battle', 'd6'], ['Intimidation', 'd8']], attacks: [['Long Sword', 'Fighting', '1d8!+1d8!', 'slashing', 5]], armor: [['Chain Mail', 3, 0], ['Medium Shield', 0, 2]], note: 'Drilled and disciplined — fights in formation.', infravision: true },
  { name: 'Gnoll', category: 'Creatures', tier: 2, wild: false, attrs: ['d8', 'd4', 'd6', 'd10', 'd8'], skills: [['Fighting', 'd8'], ['Notice', 'd8'], ['Intimidation', 'd8']], attacks: [['Flail', 'Fighting', '1d10!+1d6!', 'bludgeoning', 5], ['Bite', 'Fighting', '1d10!+1d4!', 'piercing', 5]], armor: [['Hide Armor', 2, 0]], note: 'Size 1; hyena-kin that hunt in cackling packs.' },
  { name: 'Minotaur', category: 'Creatures', tier: 4, wild: true, attrs: ['d8', 'd6', 'd8', 'd12', 'd12'], skills: [['Athletics', 'd8'], ['Common Knowledge', 'd6'], ['Fighting', 'd10'], ['Intimidation', 'd12'], ['Notice', 'd10'], ['Persuasion', 'd4'], ['Stealth', 'd8']], attacks: [['Spear', 'Fighting', '1d12!+3+1d6!', 'piercing', 10], ['Horns', 'Fighting', '1d12!+3+1d4!', 'piercing', 5]], armor: [['Leather Armor', 1, 0]], traits: [['Size +3', 3]], edges: ['Fleet-Footed'], note: 'Savage Worlds bestiary. Minotaurs stand over seven feet tall and have massive, bull-like heads and horns. In many fantasy worlds they guard labyrinths; in all cases they are fierce beasts eager for battle and the taste of their opponents\u2019 flesh. Resilient: a minotaur can take one Wound before it is Incapacitated. The spear has Reach 1 and grants +1 Parry. Size 3: minotaurs stand over 7 feet tall and have the mass of bulls.', pace: 8, resilient: 'resilient' },
  { name: 'Harpy', category: 'Creatures', tier: 2, wild: false, attrs: ['d10', 'd6', 'd8', 'd6', 'd6'], skills: [['Fighting', 'd6'], ['Performance', 'd10'], ['Notice', 'd8']], attacks: [['Talons', 'Fighting', '1d6!+1d4!', 'slashing', 5], ['Beguiling Song', 'Athletics', '0', '', 72, { save: 'spirit', onSave: 'negate', condition: 'distracted' }]], pace: 4, note: 'Flies at Pace 12. Its song draws victims toward the cliffs.' },
  { name: 'Centaur', category: 'Creatures', tier: 3, wild: false, attrs: ['d8', 'd6', 'd8', 'd10', 'd8'], skills: [['Fighting', 'd8'], ['Shooting', 'd10'], ['Survival', 'd8'], ['Notice', 'd8']], attacks: [['Longbow', 'Shooting', '2d6!', 'piercing', 60], ['Hooves', 'Fighting', '1d10!+1d6!', 'bludgeoning', 5]], pace: 12, note: 'Size 2; running die d10 and a mounted archer’s reach.' },
  { name: 'Griffon', category: 'Creatures', tier: 4, wild: false, attrs: ['d10', 'd6', 'd8', 'd12', 'd10'], skills: [['Fighting', 'd10'], ['Notice', 'd10'], ['Athletics', 'd8']], attacks: [['Beak', 'Fighting', '1d12!+1d6!', 'piercing', 5], ['Talons', 'Fighting', '1d12!+1d6!', 'slashing', 5]], pace: 8, note: 'Size 3; flies at Pace 24 and stoops on prey from above.' },
  { name: 'Wyvern', category: 'Creatures', tier: 4, wild: true, attrs: ['d8', 'd4', 'd8', 'd12', 'd10'], skills: [['Fighting', 'd10'], ['Notice', 'd8'], ['Intimidation', 'd10']], attacks: [['Bite', 'Fighting', '1d12!+1d8!', 'piercing', 5], ['Stinger', 'Fighting', '1d12!+1d6!', 'piercing', 10, { save: 'vigor', onSave: 'half', condition: 'distracted' }]], armor: [['Scaly Hide', 3, 0]], pace: 6, note: 'Wild Card. Size 4; flies at Pace 20. Venomous tail.' },
  { name: 'Basilisk', category: 'Creatures', tier: 4, wild: true, attrs: ['d6', 'd4', 'd10', 'd10', 'd12'], skills: [['Fighting', 'd8'], ['Notice', 'd8'], ['Intimidation', 'd10']], attacks: [['Bite', 'Fighting', '1d10!+1d8!', 'piercing', 5], ['Petrifying Gaze', 'Athletics', '0', '', 30, { save: 'vigor', onSave: 'negate', condition: 'paralyzed' }]], armor: [['Stony Hide', 4, 0]], pace: 4, note: 'Wild Card. Size 2; meeting its eyes turns flesh to stone.' },
  { name: 'Manticore', category: 'Creatures', tier: 5, wild: true, attrs: ['d10', 'd6', 'd10', 'd12', 'd10'], skills: [['Fighting', 'd10'], ['Shooting', 'd10'], ['Intimidation', 'd10'], ['Notice', 'd8']], attacks: [['Claws', 'Fighting', '1d12!+1d6!', 'slashing', 5], ['Tail Spikes', 'Shooting', '2d6!', 'piercing', 90]], armor: [['Thick Pelt', 2, 0]], pace: 8, note: 'Wild Card. Size 3; flies at Pace 16 and volleys spikes from its tail.' },
  { name: 'Chimera', category: 'Creatures', tier: 5, wild: true, attrs: ['d8', 'd4', 'd10', 'd12', 'd12'], skills: [['Fighting', 'd10'], ['Notice', 'd8'], ['Intimidation', 'd12']], attacks: [['Claws & Bite', 'Fighting', '1d12!+1d8!', 'slashing', 5], ['Fiery Breath', 'Athletics', '2d10!', 'fire', 0, { save: 'agility', onSave: 'half', aoeShape: 'cone', aoeSize: 54 }]], armor: [['Matted Hide', 3, 0]], pace: 8, note: 'Wild Card. Size 4; three heads, three sets of teeth, one foul temper.' },
  { name: 'Hydra', category: 'Creatures', tier: 6, wild: true, attrs: ['d6', 'd4', 'd12', 'd12', 'd12'], skills: [['Fighting', 'd10'], ['Notice', 'd8']], attacks: [['Many Bites', 'Fighting', '1d12!+1d8!', 'piercing', 10]], armor: [['Scaled Hide', 3, 0]], pace: 6, note: 'Wild Card. Size 5; ignores Multi-Action penalties for its heads and regrows Wounds unless fire seals them.' },
  { name: 'Stone Golem', category: 'Creatures', tier: 5, wild: false, attrs: ['d6', 'd4', 'd12', 'd12', 'd12'], skills: [['Fighting', 'd10'], ['Intimidation', 'd10']], attacks: [['Slam', 'Fighting', '1d12!+1d8!', 'bludgeoning', 5]], armor: [['Stone Body', 6, 0]], pace: 4, immune: 'poison', resist: 'piercing, slashing', note: 'Construct: no Wound penalties, needs no air, and must be repaired rather than healed.', fearless: true, construct: true },
  { name: 'Fire Elemental', category: 'Creatures', tier: 4, wild: false, attrs: ['d12', 'd8', 'd8', 'd4', 'd6'], skills: [['Athletics', 'd8'], ['Fighting', 'd10'], ['Notice', 'd6'], ['Shooting', 'd8'], ['Stealth', 'd6']], attacks: [['Fiery Touch', 'Fighting', '1d4!+1d6!', 'fire', 5], ['Flame Strike', 'Shooting', '3d6!', 'fire', 12, { aoeShape: 'cone', aoeSize: 54 }]], immune: 'fire', note: 'Savage Worlds bestiary. Fire elementals appear as man-shaped flame. Fiery Touch carries a chance of catching Fire. Flame Strike: the elemental projects a searing blast of flame using the Cone Template and its Shooting skill; those within take 3d6 and may Evade. Elemental: no additional damage from Called Shots, ignores 1 point of Wound penalties, doesn\u2019t breathe, immune to disease and poison. Immunity: immune to fire and heat-based attacks.', pace: 6, construct: true },
  { name: 'Earth Elemental', category: 'Creatures', tier: 4, wild: false, attrs: ['d4', 'd4', 'd6', 'd12', 'd10'], skills: [['Athletics', 'd6'], ['Fighting', 'd8'], ['Notice', 'd4'], ['Stealth', 'd6']], attacks: [['Bash', 'Fighting', '1d12!+1d6!', 'bludgeoning', 5]], armor: [['Rocky Hide', 4, 0]], immune: 'earth', note: 'Savage Worlds bestiary. Earth elementals manifest as five-foot-tall, vaguely man-shaped collections of earth and stone. Though strong, they are quite slow and ponderous. Burrow (10\u2033): earth elementals can meld into and out of the ground. Elemental: no additional damage from Called Shots, ignores 1 point of Wound penalties, doesn\u2019t breathe, immune to disease and poison. Immunity: immune to earth-based attacks, including thrown stones and powers with earth, mud, stone or sand Trappings. Resilient: an earth elemental can take one Wound before it is Incapacitated.', pace: 4, construct: true, resilient: 'resilient' },
  { name: 'Storm Elemental', category: 'Creatures', tier: 4, wild: false, attrs: ['d12', 'd6', 'd10', 'd6', 'd8'], skills: [['Fighting', 'd8'], ['Notice', 'd8']], attacks: [['Lightning Lash', 'Fighting', '1d6!+1d10!', 'lightning', 10]], pace: 12, immune: 'lightning, poison', resist: 'piercing, slashing, bludgeoning', note: 'Elemental; flies at Pace 24 and is nearly impossible to pin down.', construct: true },
  { name: 'Treant', category: 'Creatures', tier: 5, wild: true, attrs: ['d6', 'd8', 'd10', 'd12', 'd12'], skills: [['Fighting', 'd10'], ['Notice', 'd8'], ['Survival', 'd12']], attacks: [['Branch', 'Fighting', '1d12!+1d8!', 'bludgeoning', 10]], armor: [['Bark', 4, 0]], pace: 4, resist: 'piercing', note: 'Wild Card. Size 6; takes +4 damage from fire but shrugs off arrows.' },
  { name: 'Hill Giant', category: 'Creatures', tier: 5, wild: true, attrs: ['d6', 'd4', 'd8', 'd12', 'd12'], skills: [['Fighting', 'd8'], ['Intimidation', 'd10'], ['Athletics', 'd8']], attacks: [['Tree Trunk', 'Fighting', '1d12!+1d10!', 'bludgeoning', 10], ['Hurled Boulder', 'Shooting', '2d10!', 'bludgeoning', 60]], armor: [['Hides', 2, 0]], pace: 8, note: 'Wild Card. Size 6; Sweep hits everything within reach.' },
  { name: 'Ogre Chieftain', category: 'Creatures', tier: 4, wild: true, attrs: ['d8', 'd6', 'd8', 'd12', 'd12'], skills: [['Fighting', 'd10'], ['Intimidation', 'd10'], ['Battle', 'd4']], attacks: [['Iron Maul', 'Fighting', '1d12!+1d10!', 'bludgeoning', 10]], armor: [['Scavenged Plate', 3, 0]], note: 'Wild Card. Size 3; leads by being the biggest thing in the room.' },
  { name: 'Giant Scorpion', category: 'Creatures', tier: 3, wild: false, attrs: ['d8', 'd4', 'd6', 'd10', 'd8'], skills: [['Fighting', 'd8'], ['Notice', 'd6'], ['Stealth', 'd8']], attacks: [['Claws', 'Fighting', '1d10!+1d6!', 'slashing', 5, { save: 'strength', onSave: 'negate', condition: 'entangled' }], ['Sting', 'Fighting', '1d10!+1d4!', 'piercing', 5, { poison: true, poisonMod: -2, poisonEffect: 'incapacitated' }]], armor: [['Chitin', 3, 0]], note: 'Size 1; grabs with the claws, then stings.' },
  { name: 'Swarm of Insects', category: 'Creatures', tier: 2, wild: false, attrs: ['d10', 'd4', 'd12', 'd8', 'd10'], skills: [['Notice', 'd6']], attacks: [['Bite or Sting', 'Fighting', '2d4!', 'piercing', 5, { aoeShape: 'sphere', aoeHexes: 1 }]], note: 'Savage Worlds bestiary, the Swarm entry. Sometimes the most deadly foes come in the smallest packages. The swarm described here can be of most anything, from biting ants to stinging wasps to filthy rats. They cover an area equal to a Large, Medium or Small Blast Template and attack everyone within it every round. When a swarm is Incapacitated it is effectively dispersed. Bite or Sting: swarms inflict hundreds of tiny bites every round to their victims, hitting automatically and causing 2d4 damage to everyone in the template, applied to the least armored location (victims in completely sealed suits are immune). Split: some swarms split into two smaller swarms when Wounded, at the GM\u2019s call \u2014 reduce the Blast Template one size after a Wound; Small swarms are destroyed. Swarm: Parry +2. Because the swarm is composed of scores, hundreds or thousands of creatures, cutting and piercing weapons do no real damage. Area effect weapons work normally, and a character can attempt to inflict his damage in Strength each round. Some swarms may be foiled by total immersion in water.', pace: 10 },

  // ---------- More undead & horrors ----------
  { name: 'Ghoul', category: 'Undead & Horrors', tier: 2, wild: false, attrs: ['d8', 'd6', 'd6', 'd8', 'd8'], skills: [['Fighting', 'd8'], ['Stealth', 'd8'], ['Notice', 'd6']], attacks: [['Claws', 'Fighting', '1d8!+1d4!', 'slashing', 5, { save: 'vigor', onSave: 'negate', condition: 'paralyzed' }], ['Bite', 'Fighting', '1d8!+1d4!', 'piercing', 5]], armor: [['Undead Resilience', 2, 0]], pace: 8, resist: 'piercing', note: 'Undead: no Wound penalties. Its touch locks the limbs.', undead: true },
  { name: 'Wight', category: 'Undead & Horrors', tier: 4, wild: true, attrs: ['d8', 'd8', 'd10', 'd10', 'd10'], skills: [['Fighting', 'd10'], ['Intimidation', 'd10'], ['Notice', 'd8']], attacks: [['Grave-Cold Blade', 'Fighting', '1d10!+1d8!', 'cold', 5, { save: 'spirit', onSave: 'negate', condition: 'shaken' }]], armor: [['Ancient Mail', 3, 0], ['Undead Resilience', 2, 0]], resist: 'piercing, cold', note: 'Wild Card. Undead; a barrow-lord that commands lesser dead.', undead: true },
  { name: 'Wraith', category: 'Undead & Horrors', tier: 4, wild: true, attrs: ['d10', 'd6', 'd12', 'd6', 'd8'], skills: [['Fighting', 'd10'], ['Stealth', 'd12'], ['Intimidation', 'd12']], attacks: [['Draining Touch', 'Fighting', '1d6!+1d8!', 'necrotic', 5, { save: 'spirit', onSave: 'half', condition: 'distracted' }]], pace: 8, immune: 'slashing, piercing, bludgeoning, kinetic, poison', note: 'Wild Card. Incorporeal: only magic touches it. Flies and passes through walls.' },
  { name: 'Mummy', category: 'Undead & Horrors', tier: 4, wild: true, attrs: ['d6', 'd6', 'd10', 'd12', 'd12'], skills: [['Fighting', 'd8'], ['Intimidation', 'd12'], ['Occult', 'd8']], attacks: [['Rotting Fist', 'Fighting', '1d12!+1d6!', 'necrotic', 5, { save: 'vigor', onSave: 'negate', condition: 'distracted' }]], armor: [['Wrappings', 2, 0], ['Undead Resilience', 2, 0]], pace: 4, resist: 'piercing, slashing', note: 'Wild Card. Undead; burns readily but fears nothing else. Mummy rot lingers.', undead: true },
  { name: 'Banshee', category: 'Undead & Horrors', tier: 4, wild: true, attrs: ['d8', 'd8', 'd12', 'd4', 'd8'], skills: [['Fighting', 'd6'], ['Intimidation', 'd12'], ['Notice', 'd10']], attacks: [['Chilling Touch', 'Fighting', '1d4!+1d6!', 'cold', 5], ['Keening Wail', 'Athletics', '2d8!', 'psychic', 0, { save: 'spirit', onSave: 'half', aoeShape: 'cone', aoeSize: 54, condition: 'frightened' }]], pace: 8, immune: 'slashing, piercing, bludgeoning', note: 'Wild Card. Incorporeal; its wail is heard long before it is seen.' },
  { name: 'Skeletal Warrior', category: 'Undead & Horrors', tier: 3, wild: false, attrs: ['d8', 'd6', 'd6', 'd8', 'd8'], skills: [['Fighting', 'd10'], ['Intimidation', 'd8'], ['Notice', 'd6']], attacks: [['Ancient Blade', 'Fighting', '1d8!+1d8!', 'slashing', 5]], armor: [['Rusted Mail', 3, 0], ['Undead Resilience', 2, 0]], resist: 'piercing', note: 'Undead: no Wound penalties; drilled in life and still drilled in death.', fearless: true, undead: true },
  { name: 'Lich', category: 'Undead & Horrors', tier: 6, wild: true, attrs: ['d6', 'd12', 'd10', 'd10', 'd10'], skills: [['Athletics', 'd6'], ['Common Knowledge', 'd10'], ['Fighting', 'd8'], ['Intimidation', 'd12'], ['Notice', 'd10'], ['Occult', 'd12'], ['Persuasion', 'd8'], ['Spellcasting', 'd12']], attacks: [['Death Touch', 'Fighting', '1d10!+1d6!', 'necrotic', 5], ['Bolt', 'Shooting', '3d6!', 'necrotic', 144], ['Blast', 'Athletics', '2d6!', 'necrotic', 144, { aoeShape: 'sphere', aoeHexes: 5 }]], armor: [['Magical Armor', 6, 0]], edges: ['Concentration', 'Level Headed (Improved)', 'Wizard'], note: 'Savage Worlds bestiary. Perhaps the most diabolical creature in any fantasy land: a necromancer so consumed with the black arts that he eventually becomes undead himself. Death Touch: liches drain the lives of those around them with a touch. Instead of a normal attack a lich may make a Touch Attack, and every raise on its Fighting roll automatically inflicts one Wound on its target. Spells: liches have 50 Power Points and know most every spell available. Undead: +2 Toughness, +2 to recover from being Shaken, no additional damage from Called Shots, ignores 1 point of Wound penalties, doesn\u2019t breathe, immune to disease and poison. Zombie: liches are necromancers first and foremost, and the undead they raise through the zombie spell are permanent.', pace: 6, undead: true },
  { name: 'Zombie Horde', category: 'Undead & Horrors', tier: 3, wild: false, attrs: ['d6', 'd4', 'd6', 'd8', 'd8'], skills: [['Fighting', 'd6'], ['Intimidation', 'd8']], attacks: [['Clawing Mass', 'Fighting', '2d6!', 'slashing', 5, { aoeShape: 'sphere', aoeHexes: 3 }]], armor: [['Undead Resilience', 2, 0]], pace: 4, resist: 'piercing, slashing', note: 'A swarm of walking dead; area attacks and fire are the only efficient answer.', fearless: true, undead: true },

  // ---------- Modern & sci-fi ----------
  { name: 'Security Robot', category: 'Machines', tier: 3, wild: false, attrs: ['d6', 'd6', 'd6', 'd10', 'd10'], skills: [['Shooting', 'd8'], ['Fighting', 'd6'], ['Notice', 'd8']], attacks: [['Integral Stunner', 'Shooting', '2d6!', 'energy', 72, { save: 'vigor', onSave: 'negate', condition: 'stunned' }], ['Servo Fist', 'Fighting', '1d10!+1d6!', 'bludgeoning', 5]], armor: [['Armored Chassis', 4, 0]], immune: 'poison', note: 'Construct: no Wound penalties, needs no air, repaired rather than healed.', fearless: true, construct: true },
  { name: 'Combat Drone', category: 'Machines', tier: 2, wild: false, attrs: ['d10', 'd6', 'd4', 'd4', 'd6'], skills: [['Shooting', 'd10'], ['Notice', 'd10']], attacks: [['Autocannon', 'Shooting', '2d8!', 'kinetic', 144]], armor: [['Light Plating', 2, 0]], pace: 4, immune: 'poison', note: 'Size −1; flies at Pace 20. Construct.', fearless: true, construct: true },
  { name: 'War Mech', category: 'Machines', tier: 6, wild: true, attrs: ['d6', 'd8', 'd8', 'd12', 'd12'], skills: [['Shooting', 'd10'], ['Fighting', 'd8'], ['Notice', 'd8']], attacks: [['Heavy Autocannon', 'Shooting', '2d10!', 'kinetic', 300], ['Missile Pod', 'Shooting', '4d8!', 'fire', 288, { heavy: true, aoeShape: 'sphere', aoeHexes: 5 }], ['Crushing Foot', 'Fighting', '1d12!+1d10!', 'bludgeoning', 10]], armor: [['Composite Armor', 8, 0]], pace: 10, immune: 'poison', note: 'Wild Card. Size 8; a walking weapons platform. Construct.', fearless: true, construct: true },
  { name: 'Alien Warrior', category: 'Creatures', tier: 4, wild: false, attrs: ['d10', 'd6', 'd8', 'd10', 'd10'], skills: [['Fighting', 'd10'], ['Athletics', 'd10'], ['Stealth', 'd10'], ['Notice', 'd8']], attacks: [['Claws', 'Fighting', '1d10!+1d6!', 'slashing', 5], ['Barbed Tail', 'Fighting', '1d10!+1d6!', 'piercing', 10]], armor: [['Chitinous Shell', 4, 0]], pace: 10, resist: 'acid', note: 'Size 1; climbs at full Pace and hunts in the dark.' },
  { name: 'Mutant Brute', category: 'Creatures', tier: 3, wild: false, attrs: ['d6', 'd4', 'd8', 'd12', 'd12'], skills: [['Fighting', 'd8'], ['Intimidation', 'd10']], attacks: [['Malformed Fists', 'Fighting', '1d12!+1d6!', 'bludgeoning', 5]], armor: [['Rubbery Flesh', 2, 0]], resist: 'radiant', note: 'Size 2; shrugs off radiation and refuses to stay down.' },
  { name: 'Cyborg Enforcer', category: 'Machines', tier: 4, wild: true, attrs: ['d10', 'd6', 'd8', 'd12', 'd10'], skills: [['Shooting', 'd10'], ['Fighting', 'd10'], ['Intimidation', 'd10'], ['Notice', 'd8']], attacks: [['Arm Cannon', 'Shooting', '2d10!', 'energy', 144], ['Power Fist', 'Fighting', '1d12!+1d8!', 'bludgeoning', 5]], armor: [['Subdermal Plating', 4, 0]], pace: 8, immune: 'poison', note: 'Wild Card. Half machine: ignores one level of Wound penalties.' },

  { name: 'Vampire', category: 'Undead & Horrors', tier: 5, wild: true, attrs: ['d8', 'd8', 'd8', 'd12', 'd10'], skills: [['Athletics', 'd8'], ['Common Knowledge', 'd8'], ['Fighting', 'd8'], ['Intimidation', 'd8'], ['Notice', 'd8'], ['Persuasion', 'd8'], ['Stealth', 'd10']], attacks: [['Bite/Claws', 'Fighting', '1d12!+1+1d4!', 'piercing', 5]], edges: ['Frenzy', 'Level Headed'], note: 'Savage Worlds bestiary. Blood-drinkers of lore, common in many fantasy games; this is a relatively young vampire minion. For weaker vampires, ignore the Invulnerability Special Ability. Invulnerability: can only be slain by sunlight or a stake through the heart. They may be Shaken by other attacks, but never Wounded. Sire: anyone slain by a vampire has a 50% chance of rising as a vampire in 1d4 days. Undead: +2 Toughness, +2 to recover from being Shaken, no additional damage from Called Shots, ignores 1 point of Wound penalties, doesn\u2019t breathe, immune to disease and poison. Weaknesses: a displayed holy symbol keeps them at bay, holy water Fatigues them, they cannot enter a private dwelling uninvited, a staked heart makes them roll Vigor versus the damage or disintegrate, and sunlight burns them for 2d4 a round.', pace: 6, undead: true, invulnerable: true, vulnerable: 'radiant' },

  // ---------- Dinosaurs ----------
  // Tiers 0-2 are built for a Novice party: Toughness they can chew through and
  // damage that Shakes more often than it Wounds. Tier 3+ entries are set-pieces.
  { name: 'Compsognathus Pack', category: 'Dinosaurs', tier: 0, wild: false, attrs: ['d10', 'd4', 'd6', 'd4', 'd6'], skills: [['Fighting', 'd6'], ['Notice', 'd8'], ['Stealth', 'd8']], attacks: [['Swarming Bites', 'Fighting', '2d4!', 'piercing', 0, { aoeShape: 'sphere', aoeHexes: 1 }]], pace: 8, resist: 'slashing, piercing', note: 'Swarm of chicken-sized hunters; only area attacks clear them off. Individually harmless, collectively not.' },
  { name: 'Coelophysis', category: 'Dinosaurs', tier: 0, wild: false, attrs: ['d10', 'd4', 'd6', 'd6', 'd6'], skills: [['Fighting', 'd6'], ['Notice', 'd6'], ['Stealth', 'd6'], ['Athletics', 'd8']], attacks: [['Bite', 'Fighting', '1d6!+1d4!', 'piercing', 5]], pace: 10, note: 'Size −1; a slender pack hunter that darts in and out. Gang Up bonuses add fast.' },
  { name: 'Gallimimus', category: 'Dinosaurs', tier: 0, wild: false, attrs: ['d10', 'd4', 'd6', 'd8', 'd8'], skills: [['Athletics', 'd10'], ['Notice', 'd8'], ['Fighting', 'd4']], attacks: [['Kick', 'Fighting', '1d8!+1d4!', 'bludgeoning', 5]], pace: 14, note: 'Size 1; running die d10. Bolts at the first sign of trouble — a stampede hazard more than a fight.' },
  { name: 'Microraptor', category: 'Dinosaurs', tier: 0, wild: false, attrs: ['d10', 'd4', 'd4', 'd4', 'd4'], skills: [['Fighting', 'd6'], ['Stealth', 'd10'], ['Notice', 'd8']], attacks: [['Claws', 'Fighting', '1d4!+1d4!', 'slashing', 5]], pace: 4, note: 'Size −2; glides between trees at Pace 12. Ambushes from above.' },
  { name: 'Troodon', category: 'Dinosaurs', tier: 1, wild: false, attrs: ['d10', 'd6', 'd6', 'd6', 'd6'], skills: [['Fighting', 'd8'], ['Notice', 'd10'], ['Stealth', 'd10'], ['Survival', 'd8']], attacks: [['Sickle Claw', 'Fighting', '1d6!+1d6!', 'slashing', 5], ['Bite', 'Fighting', '1d6!+1d4!', 'piercing', 5]], pace: 8, note: 'Size −1; the cleverest of the small theropods. Works doors, avoids traps, and hunts by night.' },
  { name: 'Velociraptor', category: 'Dinosaurs', tier: 1, wild: false, attrs: ['d10', 'd6', 'd6', 'd8', 'd8'], skills: [['Fighting', 'd8'], ['Notice', 'd8'], ['Stealth', 'd10'], ['Athletics', 'd10']], attacks: [['Sickle Claw', 'Fighting', '1d8!+1d6!', 'slashing', 5], ['Bite', 'Fighting', '1d8!+1d4!', 'piercing', 5]], pace: 10, note: 'Pack hunter: may Gang Up to a maximum of +4 instead of +2. Flanks by instinct.' },
  { name: 'Dilophosaurus', category: 'Dinosaurs', tier: 1, wild: false, attrs: ['d8', 'd4', 'd6', 'd8', 'd8'], skills: [['Fighting', 'd8'], ['Notice', 'd8'], ['Stealth', 'd8']], attacks: [['Bite', 'Fighting', '1d8!+1d6!', 'piercing', 5], ['Venom Spit', 'Athletics', '0', '', 0, { save: 'agility', onSave: 'negate', condition: 'blinded', aoeShape: 'cone', aoeSize: 18 }]], pace: 8, note: 'Size 1; flares its frill and spits blinding venom before closing.' },
  { name: 'Protoceratops', category: 'Dinosaurs', tier: 1, wild: false, attrs: ['d6', 'd4', 'd6', 'd8', 'd8'], skills: [['Fighting', 'd6'], ['Notice', 'd6']], attacks: [['Beak', 'Fighting', '1d8!+1d4!', 'piercing', 5]], armor: [['Bony Frill', 2, 0]], pace: 6, note: 'Size 1; stubborn herbivore that stands its ground rather than run.' },
  { name: 'Pteranodon', category: 'Dinosaurs', tier: 1, wild: false, attrs: ['d10', 'd4', 'd6', 'd6', 'd6'], skills: [['Fighting', 'd6'], ['Notice', 'd10'], ['Athletics', 'd8']], attacks: [['Beak', 'Fighting', '1d6!+1d4!', 'piercing', 5]], pace: 4, note: 'Size 1; flies at Pace 20. Snatches at anything small enough to carry off.' },
  { name: 'Dimetrodon', category: 'Dinosaurs', tier: 1, wild: false, attrs: ['d6', 'd4', 'd6', 'd8', 'd8'], skills: [['Fighting', 'd8'], ['Notice', 'd6']], attacks: [['Bite', 'Fighting', '1d8!+1d6!', 'piercing', 5]], armor: [['Scaled Hide', 1, 0]], pace: 6, note: 'Size 1; sail-backed and slow to warm — sluggish in the first round of a cold morning.' },
  { name: 'Parasaurolophus', category: 'Dinosaurs', tier: 1, wild: false, attrs: ['d6', 'd4', 'd6', 'd10', 'd8'], skills: [['Fighting', 'd6'], ['Notice', 'd10'], ['Athletics', 'd8']], attacks: [['Tail Lash', 'Fighting', '1d10!+1d4!', 'bludgeoning', 5]], pace: 10, note: 'Size 2; its crest-horn alarm call carries for miles and draws every predator nearby.' },
  { name: 'Deinonychus', category: 'Dinosaurs', tier: 2, wild: false, attrs: ['d10', 'd6', 'd6', 'd8', 'd8'], skills: [['Fighting', 'd10'], ['Notice', 'd8'], ['Stealth', 'd8'], ['Athletics', 'd10']], attacks: [['Sickle Claw', 'Fighting', '1d8!+1d8!', 'slashing', 5], ['Bite', 'Fighting', '1d8!+1d6!', 'piercing', 5]], pace: 10, note: 'Size 1; bigger and bolder than a velociraptor. Leaps onto larger prey and holds on.' },
  { name: 'Pachycephalosaurus', category: 'Dinosaurs', tier: 2, wild: false, attrs: ['d6', 'd4', 'd8', 'd10', 'd10'], skills: [['Fighting', 'd8'], ['Notice', 'd6']], attacks: [['Head Ram', 'Fighting', '1d10!+1d6!', 'bludgeoning', 5, { save: 'vigor', onSave: 'negate', condition: 'stunned' }]], armor: [['Skull Dome', 2, 0]], pace: 8, note: 'Size 2; +4 damage on a charge and the ram rattles helmets loose.' },
  { name: 'Iguanodon', category: 'Dinosaurs', tier: 2, wild: false, attrs: ['d6', 'd4', 'd6', 'd12', 'd10'], skills: [['Fighting', 'd8'], ['Notice', 'd6']], attacks: [['Thumb Spike', 'Fighting', '2d8!', 'piercing', 5]], pace: 8, note: 'Size 3; placid until cornered, then drives that thumb spike like a stiletto.' },
  { name: 'Ankylosaurus', category: 'Dinosaurs', tier: 2, wild: false, attrs: ['d4', 'd4', 'd8', 'd12', 'd12'], skills: [['Fighting', 'd8'], ['Notice', 'd6']], attacks: [['Tail Club', 'Fighting', '2d8!', 'bludgeoning', 10, { save: 'vigor', onSave: 'negate', condition: 'stunned' }]], armor: [['Bony Plates', 2, 0]], pace: 4, note: 'Size 3; a walking fortress. Slow, heavily armored, and the tail hits like a wrecking ball.' },
  { name: 'Stegosaurus', category: 'Dinosaurs', tier: 3, wild: false, attrs: ['d6', 'd4', 'd8', 'd12', 'd10'], skills: [['Fighting', 'd8'], ['Notice', 'd6']], attacks: [['Thagomizer', 'Fighting', '2d8!', 'piercing', 10]], armor: [['Bony Plates', 3, 0]], pace: 6, note: 'Size 4; the spiked tail has Reach 2 and swats anything that flanks it.' },
  { name: 'Triceratops', category: 'Dinosaurs', tier: 3, wild: false, attrs: ['d4', 'd4', 'd8', 'd12', 'd12'], skills: [['Athletics', 'd8'], ['Fighting', 'd6'], ['Notice', 'd6']], attacks: [['Gore', 'Fighting', '2d10!', 'piercing', 5, { ap: 2 }], ['Stomp', 'Fighting', '2d8!', 'bludgeoning', 5]], armor: [['Hide & Bony Frill', 2, 0]], traits: [['Size +5', 2]], pace: 7, note: 'Size +5; Reach 1 on the horns. Fearless once committed; Hardy — a second Shaken result never wounds it. Stampeding Charge: +4 damage after moving 6″ straight into a Gore, and a wounded target rolls Strength or is knocked prone and shoved 2″ away. Strength d12+3 (baked into damage).' },
  { name: 'Brachiosaurus', category: 'Dinosaurs', tier: 3, wild: false, attrs: ['d4', 'd4', 'd8', 'd12', 'd12'], skills: [['Fighting', 'd6'], ['Notice', 'd8']], attacks: [['Stomp', 'Fighting', '2d10!', 'bludgeoning', 5], ['Tail Sweep', 'Fighting', '2d6!', 'bludgeoning', 0, { aoeShape: 'sphere', aoeHexes: 3 }]], armor: [['Thick Hide', 3, 0]], pace: 8, note: 'Size 12; placid and nearly unkillable. A terrain feature that can step on you, not an enemy.' },
  { name: 'Tyrannosaurus Rex', category: 'Dinosaurs', tier: 5, wild: true, attrs: ['d8', 'd4', 'd10', 'd12', 'd12'], skills: [['Fighting', 'd10'], ['Notice', 'd10'], ['Intimidation', 'd12'], ['Athletics', 'd8']], attacks: [['Bite', 'Fighting', '2d10!', 'piercing', 10, { save: 'strength', onSave: 'negate', condition: 'bound' }], ['Tail Sweep', 'Fighting', '2d6!', 'bludgeoning', 0, { aoeShape: 'sphere', aoeHexes: 3 }], ['Terrifying Roar', 'Athletics', '0', '', 0, { save: 'spirit', onSave: 'negate', condition: 'frightened', aoeShape: 'cone', aoeSize: 54 }]], armor: [['Thick Hide', 4, 0]], pace: 12, note: 'Wild Card. Size 7; far beyond a Novice party. The bite holds prey fast — escape needs an opposed Strength roll.' },
  { name: 'Alamosaurus', category: 'Dinosaurs', tier: 5, wild: false, attrs: ['d4', 'd4', 'd6', 'd12', 'd12'], skills: [['Athletics', 'd6'], ['Fighting', 'd6'], ['Notice', 'd6']], attacks: [['Stomp', 'Fighting', '2d10!', 'bludgeoning', 5], ['Tail Smash', 'Fighting', '2d8!', 'bludgeoning', 15], ['Tail Sweep', 'Fighting', '2d8!', 'bludgeoning', 0, { aoeShape: 'sphere', aoeHexes: 3 }], ['Trample', 'Fighting', '2d10!', 'bludgeoning', 5, { save: 'agility', onSave: 'negate', condition: 'prone' }]], armor: [['Thick Hide', 4, 0]], traits: [['Size +8 (Huge)', 0]], pace: 8, note: 'Huge herbivore: Size +8, attackers gain +4 to hit. Massive — immune to most Tests from creatures smaller than Large. Slow Reactions: one Action Card, never Quick or Level Headed. Reach 3 on the tail. Normally peaceful; attacks only if startled, its calves are threatened, or loud weapons and timeline anomalies spook a stampede. Strength d12+6, Vigor d12+2 (baked into damage and Toughness).' },
  { name: 'Spinosaurus', category: 'Dinosaurs', tier: 4, wild: false, attrs: ['d6', 'd6', 'd6', 'd12', 'd10'], skills: [['Athletics', 'd8'], ['Fighting', 'd8'], ['Notice', 'd8'], ['Stealth', 'd6']], attacks: [['Bite', 'Fighting', '2d10!', 'piercing', 5, { ap: 1, save: 'strength', onSave: 'negate', condition: 'bound' }], ['Claws', 'Fighting', '2d8!', 'slashing', 10], ['Tail Sweep', 'Fighting', '2d6!', 'bludgeoning', 0, { aoeShape: 'sphere', aoeHexes: 3 }]], armor: [['Thick Scales', 2, 0]], traits: [['Size +5', 2]], pace: 8, note: 'Large semi-aquatic predator: Size +5, Reach 2. Aquatic Hunter — swims at Pace 10, +2 Athletics in water, ignores shallow-water difficult ground. Fear (−1) roar; Low-Light Vision. A wounding Bite grapples unless the target wins a Strength roll. Strength d12+2 (baked into damage).' },
  { name: 'Triceratops Cub', category: 'Dinosaurs', tier: 0, wild: false, attrs: ['d6', 'd4', 'd6', 'd6', 'd6'], skills: [['Athletics', 'd6'], ['Fighting', 'd4'], ['Notice', 'd6']], attacks: [['Tiny Gore', 'Fighting', '1d6!+1d4!', 'piercing', 5], ['Headbutt', 'Fighting', '1d6!', 'bludgeoning', 5]], armor: [['Developing Frill', 1, 0]], pace: 7, note: 'Size +1; young herbivore, cannot charge. Skittish: when Shaken it runs its full Pace from the danger. A narrative creature more than a combat threat — the real danger is what happens if its mother hears it.' },

  // ---------- Chrono Rivals ----------
  // Time-meddling rivals for the dinosaur scenario: a fixer who talks to the
  // machines and a loudmouth who talks to everyone else.
  { name: 'Dimon', category: 'Chrono Rivals', tier: 3, wild: true,
    attrs: ['d6', 'd10', 'd8', 'd4', 'd6'],
    skills: [['Academics', 'd10'], ['Electronics', 'd10'], ['Hacking', 'd10'], ['Fighting', 'd4'], ['Notice', 'd6'], ['Repair', 'd10'], ['Research', 'd8'], ['Shooting', 'd6'], ['Weird Science', 'd8']],
    attacks: [['Compact Energy Pistol', 'Shooting', '2d4!+1', 'energy', 60]],
    edges: ['Mr. Fix It', 'Scholar', 'Common Bond'],
    hindrances: [['Cautious', 'Minor'], ['Habit', 'Minor'], ['Curious', 'Major']],
    gear: [
      ['Remote Control Device', 'Action: pick a Robo-Dinosaur within 18″ and roll Electronics — success Distracts it, a raise leaves it Shaken, a critical failure gives it +2 Fighting until your next turn.'],
      ['Drone Repair Kit', 'Action on an adjacent robot or ally: a Healing roll made with Repair. Clears Shaken on robots and mends one Wound on robotic targets.'],
    ],
    pace: 6,
    note: 'Wild Card. “Do you realize what these dinosaurs will be worth after six million years of compound appreciation?” The pack’s technician: talks to machines, not people. Fighting d4 is what puts his Parry at 4 — he has no interest in using it.' },
  { name: 'Simon', category: 'Chrono Rivals', tier: 3, wild: true,
    attrs: ['d8', 'd6', 'd6', 'd6', 'd6'],
    skills: [['Athletics', 'd8'], ['Common Knowledge', 'd6'], ['Fighting', 'd6'], ['Notice', 'd8'], ['Persuasion', 'd8'], ['Shooting', 'd8'], ['Stealth', 'd6'], ['Taunt', 'd10']],
    attacks: [
      ['Pulse Carbine', 'Shooting', '2d6!', 'energy', 60],
      ['Chrono Grenade', 'Athletics', '0', '', 60, { aoeShape: 'sphere', aoeHexes: 1, condition: 'distracted' }],
    ],
    armor: [['Light Future Jacket', 1, 0]],
    edges: ['Quick', 'Level Headed', 'Charismatic'],
    hindrances: [['Overconfident', 'Major'], ['Young', 'Minor'], ['Arrogant', 'Minor']],
    gear: [
      ['Chrono Grenade (2)', 'Two uses. Small Blast Template of temporal distortion: no damage, but everyone inside is Distracted AND Vulnerable until the end of their next turn.'],
      ['Emergency Chrono Beacon', 'One use. If Simon is Incapacitated he may teleport away — only if you want him to escape.'],
    ],
    pace: 6,
    note: 'Wild Card. “Bro, imagine having ACTUAL dinosaurs and still losing.” Trash Talk: as an action he may Taunt; on a raise the target is Distracted AND Shaken. The Chrono Grenade attack applies Distracted automatically — add Vulnerable by hand.' },

  // ---------- Robo-Dinosaurs ----------
  // A step up from the organic line: more Armor, ranged options, and Construct
  // immunities. Tuned for a party that has a few Advances under its belt.
  { name: 'Robo-Compy Swarm', category: 'Robo-Dinosaurs', tier: 1, wild: false, attrs: ['d10', 'd4', 'd6', 'd6', 'd6'], skills: [['Fighting', 'd8'], ['Notice', 'd8']], attacks: [['Shredding Bites', 'Fighting', '2d4!', 'slashing', 0, { aoeShape: 'sphere', aoeHexes: 1 }]], armor: [['Alloy Shells', 2, 0]], pace: 10, immune: 'poison', resist: 'slashing, piercing', note: 'Construct swarm: no Wound penalties, needs no air. Strips a target to the bone in seconds.' },
  { name: 'Robo-Velociraptor', category: 'Robo-Dinosaurs', tier: 2, wild: false, attrs: ['d10', 'd6', 'd8', 'd8', 'd10'], skills: [['Fighting', 'd10'], ['Notice', 'd10'], ['Stealth', 'd8'], ['Athletics', 'd10']], attacks: [['Shock Claws', 'Fighting', '2d6!', 'lightning', 5, { save: 'vigor', onSave: 'negate', condition: 'stunned' }], ['Servo Bite', 'Fighting', '1d8!+1d6!', 'piercing', 5]], armor: [['Alloy Plating', 1, 0]], pace: 12, immune: 'poison', note: 'Construct: no Wound penalties. Networked pack — Gang Up to a maximum of +4.' },
  { name: 'Robo-Dilophosaur', category: 'Robo-Dinosaurs', tier: 2, wild: false, attrs: ['d8', 'd6', 'd6', 'd8', 'd10'], skills: [['Fighting', 'd8'], ['Shooting', 'd8'], ['Notice', 'd8']], attacks: [['Servo Bite', 'Fighting', '1d8!+1d6!', 'piercing', 5], ['Acid Spray', 'Athletics', '2d6!', 'acid', 0, { save: 'agility', onSave: 'half', condition: 'blinded', aoeShape: 'cone', aoeSize: 18 }]], armor: [['Alloy Plating', 1, 0]], pace: 8, immune: 'poison, acid', note: 'Construct; the frill is a pressurized reservoir. Acid eats 1 point of Armor per hit.' },
  { name: 'Robo-Troodon', category: 'Robo-Dinosaurs', tier: 2, wild: false, attrs: ['d10', 'd8', 'd6', 'd6', 'd8'], skills: [['Fighting', 'd8'], ['Shooting', 'd10'], ['Notice', 'd12'], ['Hacking', 'd6']], attacks: [['Targeting Laser', 'Shooting', '0', '', 300, { save: 'agility', onSave: 'negate', condition: 'vulnerable' }], ['Claws', 'Fighting', '1d6!+1d6!', 'slashing', 5]], armor: [['Light Plating', 1, 0]], pace: 10, immune: 'poison', note: 'Construct spotter: paints a target so the rest of the pack shoots it at +2. Kill it first.' },
  { name: 'Robo-Pteranodon', category: 'Robo-Dinosaurs', tier: 3, wild: false, attrs: ['d12', 'd6', 'd6', 'd8', 'd8'], skills: [['Fighting', 'd8'], ['Shooting', 'd8'], ['Notice', 'd10']], attacks: [['Dive Talons', 'Fighting', '1d8!+1d6!', 'slashing', 5], ['Wing Cannon', 'Shooting', '2d6!', 'energy', 144]], armor: [['Light Plating', 1, 0]], pace: 4, immune: 'poison', note: 'Construct; flies at Pace 24. +4 damage on a diving attack from Medium range or higher.' },
  { name: 'Robo-Stegosaur', category: 'Robo-Dinosaurs', tier: 3, wild: false, attrs: ['d6', 'd6', 'd8', 'd12', 'd10'], skills: [['Fighting', 'd8'], ['Shooting', 'd10'], ['Notice', 'd8']], attacks: [['Spike Launcher', 'Shooting', '2d6!', 'piercing', 300], ['Thagomizer', 'Fighting', '2d8!', 'piercing', 10]], armor: [['Ablative Plates', 3, 0]], pace: 8, immune: 'poison', note: 'Construct artillery: the back plates fire in volleys. Reach 2 on the tail.' },
  { name: 'Robo-Ankylosaur', category: 'Robo-Dinosaurs', tier: 3, wild: false, attrs: ['d4', 'd6', 'd8', 'd12', 'd12'], skills: [['Fighting', 'd8'], ['Notice', 'd6']], attacks: [['Piston Tail Club', 'Fighting', '2d8!', 'bludgeoning', 10, { save: 'vigor', onSave: 'negate', condition: 'stunned' }], ['Seismic Slam', 'Athletics', '2d6!', 'bludgeoning', 0, { save: 'agility', onSave: 'negate', condition: 'prone', aoeShape: 'sphere', aoeHexes: 3 }]], armor: [['Ablative Plates', 2, 0]], pace: 6, immune: 'poison', resist: 'piercing', note: 'Construct bunker; the slam knocks everyone nearby off their feet. Slow enough to outmaneuver.' },
  { name: 'Robo-Raptor Alpha', category: 'Robo-Dinosaurs', tier: 3, wild: true, attrs: ['d12', 'd8', 'd8', 'd10', 'd10'], skills: [['Fighting', 'd12'], ['Notice', 'd10'], ['Stealth', 'd10'], ['Athletics', 'd10'], ['Intimidation', 'd8']], attacks: [['Shock Claws', 'Fighting', '2d8!', 'lightning', 5, { save: 'vigor', onSave: 'negate', condition: 'stunned' }], ['Servo Bite', 'Fighting', '2d6!', 'piercing', 5]], armor: [['Hardened Plating', 3, 0]], pace: 12, immune: 'poison', note: 'Wild Card construct. Pack uplink: every Robo-Velociraptor within 12" attacks at +1. Destroying it scatters the pack.' },
  { name: 'Robo-Triceratops', category: 'Robo-Dinosaurs', tier: 4, wild: false, attrs: ['d6', 'd6', 'd8', 'd12', 'd12'], skills: [['Fighting', 'd10'], ['Notice', 'd8'], ['Intimidation', 'd10']], attacks: [['Piston Horns', 'Fighting', '2d10!', 'piercing', 5], ['Ram', 'Fighting', '2d8!', 'bludgeoning', 5, { save: 'strength', onSave: 'negate', condition: 'prone' }]], armor: [['Heavy Plating', 3, 0]], pace: 10, immune: 'poison', note: 'Construct battering ram. Size 4; +4 damage on a charge and it does not stop for cover.' },
  { name: 'Robo T-Rex', category: 'Robo-Dinosaurs', tier: 5, wild: true, attrs: ['d8', 'd8', 'd12', 'd12', 'd12'], skills: [['Fighting', 'd12'], ['Shooting', 'd10'], ['Notice', 'd10'], ['Intimidation', 'd12'], ['Athletics', 'd8']], attacks: [['Hydraulic Bite', 'Fighting', '2d10!', 'piercing', 10, { save: 'strength', onSave: 'negate', condition: 'bound' }], ['Tail Sweep', 'Fighting', '2d6!', 'bludgeoning', 0, { save: 'agility', onSave: 'negate', condition: 'prone', aoeShape: 'sphere', aoeHexes: 3 }], ['Missile Pod', 'Shooting', '2d8!', 'fire', 300, { aoeShape: 'sphere', aoeHexes: 3 }], ['Terror Klaxon', 'Athletics', '0', '', 0, { save: 'spirit', onSave: 'negate', condition: 'frightened', aoeShape: 'cone', aoeSize: 54 }]], armor: [['Composite Battle Plating', 4, 0]], pace: 14, immune: 'poison, fire', note: 'BOSS. Wild Card construct, Size 8. Acts on two Action Cards each round. Weak point: exposed coolant lines at the throat — a called shot at −4 ignores 6 Armor and the vented plasma leaves it Vulnerable for a round.' },

  // ---------- Vehicles ----------
  // Modeled as spawnable tokens: Agility stands in for Handling, Pace for road speed,
  // Toughness/Armor for the chassis. Crew and top speed are noted on each entry.
  { name: 'Horse Cart', category: 'Vehicles', tier: 0, wild: false, attrs: ['d4', 'd4', 'd4', 'd10', 'd10'], skills: [['Driving', 'd4']], attacks: [], armor: [['Wooden Frame', 2, 0]], pace: 8, immune: 'poison', note: 'Size 3. Handling −1, Top Speed 10, Crew 1+5. Vehicle: no Wound penalties.', vehicle: { kind: 'ground', size: 3, handling: -1, topSpeed: 10, toughness: 6, armor: 1, crew: 1, passengers: 5, cost: '1-3K' } },
  { name: 'Rowboat', category: 'Vehicles', tier: 0, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Boating', 'd4']], attacks: [], armor: [['Planking', 1, 0]], pace: 4, immune: 'poison', note: 'Size 2. Handling 0, Top Speed 5, Crew 1+3. Vehicle.', vehicle: { kind: 'watercraft', size: 0, handling: -2, topSpeed: 5, toughness: 8, armor: 1, crew: 1, passengers: 3, cost: '500' } },
  { name: 'Sailing Ship', category: 'Vehicles', tier: 3, wild: false, attrs: ['d4', 'd4', 'd4', 'd12', 'd12'], skills: [['Boating', 'd6']], attacks: [['Deck Cannon', 'Shooting', '3d10!', 'kinetic', 600, { heavy: true, aoeShape: 'sphere', aoeHexes: 1 }]], armor: [['Oak Hull', 4, 0]], pace: 6, immune: 'poison', note: 'Size 12. Handling −2, Top Speed 20, Crew 1+40. Vehicle; broadside fires two cannon per side. Heavy Armor: Gargantuan, so only Heavy Weapons hurt her.', vehicle: { kind: 'watercraft', size: 12, handling: -2, topSpeed: 20, toughness: 20, armor: 4, crew: 20, passengers: 40, cost: '150K', features: ['Heavy Armor'] } },
  { name: 'Motorcycle', category: 'Vehicles', tier: 1, wild: false, attrs: ['d10', 'd4', 'd4', 'd6', 'd8'], skills: [['Driving', 'd6']], attacks: [], armor: [['Frame', 2, 0]], pace: 40, immune: 'poison', note: 'Size 1. Handling +2, Top Speed 60, Crew 1+1. Vehicle; riders take falling damage in a wreck.', vehicle: { kind: 'ground', size: 1, handling: 2, topSpeed: 120, toughness: 8, armor: 1, crew: 1, passengers: 1, cost: '3K' } },
  { name: 'Sedan', category: 'Vehicles', tier: 1, wild: false, attrs: ['d6', 'd4', 'd4', 'd10', 'd10'], skills: [['Driving', 'd6']], attacks: [], armor: [['Steel Body', 3, 0]], pace: 40, immune: 'poison', note: 'Size 4. Handling 0, Top Speed 55, Crew 1+4. Vehicle: no Wound penalties.', vehicle: { kind: 'ground', size: 4, handling: 0, topSpeed: 120, toughness: 11, armor: 2, crew: 1, passengers: 4, cost: '30K' } },
  { name: 'Pickup Truck', category: 'Vehicles', tier: 2, wild: false, attrs: ['d6', 'd4', 'd4', 'd12', 'd10'], skills: [['Driving', 'd6']], attacks: [], armor: [['Steel Body', 3, 0]], pace: 36, immune: 'poison', note: 'Size 5. Handling −1, Top Speed 50, Crew 1+2 plus a bed. Vehicle.', vehicle: { kind: 'ground', size: 5, handling: 0, topSpeed: 120, toughness: 12, armor: 2, crew: 1, passengers: 2, cost: '25K', features: ['Four-Wheel Drive'] } },
  { name: 'Armored Car', category: 'Vehicles', tier: 3, wild: false, attrs: ['d6', 'd4', 'd4', 'd12', 'd12'], skills: [['Driving', 'd8'], ['Shooting', 'd8']], attacks: [['Roof Machine Gun', 'Shooting', '2d8!', 'kinetic', 300]], armor: [['Hardened Plate', 6, 0]], pace: 32, immune: 'poison', note: 'Size 5. Handling −1, Top Speed 45, Crew 1+5. Vehicle; the gun has a 360° arc.', vehicle: { kind: 'ground', size: 5, handling: -1, topSpeed: 45, toughness: 16, armor: 6, crew: 1, passengers: 5, cost: '100K' } },
  { name: 'Main Battle Tank', category: 'Vehicles', tier: 6, wild: false, attrs: ['d4', 'd6', 'd4', 'd12', 'd12'], skills: [['Driving', 'd8'], ['Shooting', 'd10']], attacks: [['Main Gun', 'Shooting', '4d10!', 'kinetic', 600, { heavy: true, aoeShape: 'sphere', aoeHexes: 5 }], ['Coaxial MG', 'Shooting', '2d8!', 'kinetic', 300]], armor: [['Composite Armor', 12, 0]], pace: 24, immune: 'poison', note: 'Size 8. Handling −2, Top Speed 40, Crew 4. Vehicle; main gun is a Heavy Weapon, AP 30. Heavy Armor: only Heavy Weapons hurt it, which is the whole point of a tank.', heavyArmor: true, vehicle: { kind: 'ground', size: 9, handling: -1, topSpeed: 40, toughness: 57, armor: 37, crew: 4, cost: '4M', features: ['Heavy Armor', 'Night Vision', 'Tracked', 'Stabilizer'] } },
  { name: 'APC', category: 'Vehicles', tier: 5, wild: false, attrs: ['d4', 'd6', 'd4', 'd12', 'd12'], skills: [['Driving', 'd8'], ['Shooting', 'd8']], attacks: [['Turret Autocannon', 'Shooting', '2d10!', 'kinetic', 450, { heavy: true }]], armor: [['Welded Plate', 8, 0]], pace: 28, immune: 'poison', note: 'Size 7. Handling −2, Top Speed 40, Crew 2+10. Vehicle; amphibious.', vehicle: { kind: 'ground', size: 6, handling: -1, topSpeed: 49, toughness: 20, armor: 5, crew: 2, passengers: 8, cost: '700K', features: ['Heavy Armor', 'Amphibious', 'Four-Wheel Drive'] } },
  { name: 'Helicopter', category: 'Vehicles', tier: 4, wild: false, attrs: ['d8', 'd6', 'd4', 'd12', 'd10'], skills: [['Piloting', 'd8'], ['Shooting', 'd8']], attacks: [['Door Gun', 'Shooting', '2d8!', 'kinetic', 300]], armor: [['Airframe', 4, 0]], pace: 60, immune: 'poison', note: 'Size 6. Handling 0, Top Speed 150, Crew 2+8. Vehicle; hovers. A wrecked rotor means a crash.', vehicle: { kind: 'aircraft', size: 4, handling: 0, topSpeed: 130, toughness: 12, armor: 2, crew: 1, passengers: 3, cost: '500K+' } },
  { name: 'Attack Helicopter', category: 'Vehicles', tier: 6, wild: false, attrs: ['d8', 'd8', 'd4', 'd12', 'd12'], skills: [['Piloting', 'd10'], ['Shooting', 'd10']], attacks: [['Chin Gun', 'Shooting', '2d10!', 'kinetic', 450], ['Rocket Pods', 'Shooting', '4d8!', 'fire', 600, { heavy: true, aoeShape: 'sphere', aoeHexes: 5 }]], armor: [['Hardened Airframe', 8, 0]], pace: 64, immune: 'poison', note: 'Size 6. Handling +1, Top Speed 170, Crew 2. Vehicle; rockets are Heavy Weapons.', vehicle: { kind: 'aircraft', size: 8, handling: 0, topSpeed: 225, toughness: 20, armor: 4, crew: 2, cost: '35M', features: ['Heavy Armor', 'Night Vision'] } },
  { name: 'Fighter Jet', category: 'Vehicles', tier: 6, wild: false, attrs: ['d10', 'd8', 'd4', 'd12', 'd12'], skills: [['Piloting', 'd12'], ['Shooting', 'd10']], attacks: [['Nose Cannon', 'Shooting', '3d10!', 'kinetic', 600, { heavy: true }], ['Air-to-Air Missile', 'Shooting', '5d10!', 'fire', 1200, { heavy: true, aoeShape: 'sphere', aoeHexes: 5 }]], armor: [['Airframe', 6, 0]], pace: 200, immune: 'poison', note: 'Size 7. Handling +2, Top Speed 1200, Crew 1. Vehicle; missiles are Heavy Weapons.', vehicle: { kind: 'aircraft', size: 9, handling: 2, topSpeed: 1875, toughness: 18, armor: 4, crew: 1, cost: '30M', features: ['Night Vision'] } },
  { name: 'Speedboat', category: 'Vehicles', tier: 2, wild: false, attrs: ['d8', 'd4', 'd4', 'd10', 'd8'], skills: [['Boating', 'd8']], attacks: [], armor: [['Fiberglass Hull', 2, 0]], pace: 40, immune: 'poison', note: 'Size 4. Handling +1, Top Speed 60, Crew 1+5. Vehicle.', vehicle: { kind: 'watercraft', size: 4, handling: 1, topSpeed: 90, toughness: 10, armor: 1, crew: 1, passengers: 3, cost: '60K+' } },
  { name: 'Hover Bike', category: 'Vehicles', tier: 3, wild: false, attrs: ['d12', 'd6', 'd4', 'd8', 'd8'], skills: [['Piloting', 'd8']], attacks: [], armor: [['Light Plating', 1, 0]], pace: 60, immune: 'poison', note: 'Size 2. Handling +2, Top Speed 120, Crew 1+1. Vehicle; hovers a meter off any surface.', vehicle: { kind: 'ground', size: 2, handling: 2, topSpeed: 120, toughness: 10, armor: 3, crew: 1, passengers: 1, cost: '75K', features: ['Hover'] } },
  { name: 'Starfighter', category: 'Vehicles', tier: 6, wild: false, attrs: ['d10', 'd8', 'd4', 'd12', 'd12'], skills: [['Piloting', 'd12'], ['Shooting', 'd10']], attacks: [['Laser Cannons', 'Shooting', '4d10!', 'energy', 900, { heavy: true }], ['Torpedo', 'Shooting', '5d10!', 'fire', 1500, { heavy: true, aoeShape: 'sphere', aoeHexes: 5 }]], armor: [['Ablative Plating', 8, 0]], pace: 200, immune: 'poison, cold', note: 'Size 7. Handling +2, Crew 1. Vehicle; rated for vacuum and atmosphere alike.', vehicle: { kind: 'spacecraft', size: 7, handling: 2, topSpeed: 900, toughness: 22, armor: 8, crew: 1, features: ['Heavy Armor', 'Atmospheric'] } },
  { name: 'Cargo Shuttle', category: 'Vehicles', tier: 4, wild: false, attrs: ['d6', 'd6', 'd4', 'd12', 'd12'], skills: [['Piloting', 'd8']], attacks: [['Defense Turret', 'Shooting', '2d10!', 'energy', 450]], armor: [['Hull Plating', 6, 0]], pace: 100, immune: 'poison, cold', note: 'Size 10. Handling −1, Crew 2+20. Vehicle; vacuum-rated with a cargo hold.', vehicle: { kind: 'spacecraft', size: 10, handling: -1, topSpeed: 300, toughness: 26, armor: 6, crew: 2, passengers: 20, features: ['Atmospheric'] } },
  { name: 'Bicycle', category: 'Vehicles', tier: 0, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Athletics', 'd4']], attacks: [], pace: 8, immune: 'poison', note: 'Human-powered: doubles the rider\'s Pace and running die. Half of all shots at the rider hit the bike instead.', vehicle: { kind: 'ground', size: -1, handling: 1, topSpeed: 4, toughness: 4, armor: 0, crew: 1, cost: '250' } },
  { name: 'Carriage', category: 'Vehicles', tier: 0, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Driving', 'd4']], attacks: [], pace: 8, immune: 'poison', note: 'Drawn by one or two horses; kill the team and it stops.', vehicle: { kind: 'ground', size: 3, handling: -2, topSpeed: 16, toughness: 6, armor: 0, crew: 1, passengers: 3, cost: '1-3K' } },
  { name: 'Early Car', category: 'Vehicles', tier: 0, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Driving', 'd4']], attacks: [], pace: 12, immune: 'poison', note: 'Model Ts and the like: loud, slow, and everywhere by 1920.', vehicle: { kind: 'ground', size: 3, handling: -1, topSpeed: 40, toughness: 7, armor: 0, crew: 1, passengers: 3, cost: '1K' } },
  { name: 'Dirt Bike', category: 'Vehicles', tier: 1, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Driving', 'd4']], attacks: [], pace: 20, immune: 'poison', note: 'Built for off-road: treats rough ground as Four-Wheel Drive does. Half of all uncalled shots hit the rider.', vehicle: { kind: 'ground', size: 0, handling: 1, topSpeed: 80, toughness: 7, armor: 1, crew: 1, cost: '2K', features: ['Four-Wheel Drive'] } },
  { name: 'Compact Car', category: 'Vehicles', tier: 1, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Driving', 'd4']], attacks: [], pace: 30, immune: 'poison', note: 'A Civic or similar.', vehicle: { kind: 'ground', size: 4, handling: 0, topSpeed: 120, toughness: 10, armor: 2, crew: 1, passengers: 3, cost: '5-14K' } },
  { name: 'Minivan', category: 'Vehicles', tier: 1, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Driving', 'd4']], attacks: [], pace: 24, immune: 'poison', note: 'The family hauler: air bags, sliding doors, seven seats behind the driver.', vehicle: { kind: 'ground', size: 4, handling: 0, topSpeed: 90, toughness: 12, armor: 2, crew: 1, passengers: 7, cost: '25K' } },
  { name: 'SUV', category: 'Vehicles', tier: 1, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Driving', 'd4']], attacks: [], pace: 30, immune: 'poison', note: 'Luxury features and Four-Wheel Drive.', vehicle: { kind: 'ground', size: 5, handling: 0, topSpeed: 120, toughness: 12, armor: 2, crew: 1, passengers: 7, cost: '50K', features: ['Four-Wheel Drive'] } },
  { name: 'Sports Car', category: 'Vehicles', tier: 2, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Driving', 'd4']], attacks: [], pace: 36, immune: 'poison', note: 'A Mustang or similar: fast, low, and loud.', vehicle: { kind: 'ground', size: 4, handling: 2, topSpeed: 160, toughness: 10, armor: 2, crew: 1, passengers: 3, cost: '15-300K' } },
  { name: 'Semi-Truck', category: 'Vehicles', tier: 2, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Driving', 'd4']], attacks: [], pace: 20, immune: 'poison', note: 'Handling -2 with a trailer attached (the trailer is Size 7, Toughness 14).', vehicle: { kind: 'ground', size: 9, handling: 0, topSpeed: 75, toughness: 14, armor: 2, crew: 1, passengers: 2, cost: '200K' } },
  { name: 'Jeep', category: 'Vehicles', tier: 1, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Driving', 'd4']], attacks: [['Heavy MG', 'Shooting', '2d8!', 'kinetic', 300, { ap: 2 }]], pace: 18, immune: 'poison', note: 'Four-Wheel Drive, and a pintle-mounted gun anyone in the back can work.', vehicle: { kind: 'ground', size: 4, handling: 1, topSpeed: 65, toughness: 10, armor: 2, crew: 2, passengers: 3, cost: '1K', features: ['Four-Wheel Drive'] } },
  { name: 'M4 Sherman', category: 'Vehicles', tier: 4, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Driving', 'd4']], attacks: [['75mm Gun', 'Shooting', '3d10!', 'kinetic', 600, { heavy: true, ap: 6 }], ['Coaxial MG', 'Shooting', '2d8!', 'kinetic', 300, { ap: 2 }]], pace: 10, immune: 'poison', note: 'The Allied workhorse. Heavy Armor and Tracked; the 75mm is a Heavy Weapon.', vehicle: { kind: 'ground', size: 8, handling: -1, topSpeed: 30, toughness: 24, armor: 8, crew: 5, cost: '45K', features: ['Heavy Armor', 'Tracked', 'Stabilizer'] } },
  { name: 'M5A1 Stuart', category: 'Vehicles', tier: 3, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Driving', 'd4']], attacks: [['37mm Gun', 'Shooting', '3d8!', 'kinetic', 600, { heavy: true, ap: 4 }], ['Coaxial MG', 'Shooting', '2d8!', 'kinetic', 300, { ap: 2 }]], pace: 12, immune: 'poison', note: 'A light tank: fast, thin, and everywhere.', vehicle: { kind: 'ground', size: 7, handling: 0, topSpeed: 36, toughness: 21, armor: 7, crew: 4, cost: '30K', features: ['Heavy Armor', 'Tracked', 'Stabilizer'] } },
  { name: 'T-34/76', category: 'Vehicles', tier: 4, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Driving', 'd4']], attacks: [['76mm Gun', 'Shooting', '3d10!', 'kinetic', 600, { heavy: true, ap: 5 }], ['Coaxial MG', 'Shooting', '2d8!', 'kinetic', 300, { ap: 2 }]], pace: 12, immune: 'poison', note: 'Sloped armor deflects what it does not stop: direct-fire shots at the hull take -2.', vehicle: { kind: 'ground', size: 7, handling: -1, topSpeed: 35, toughness: 24, armor: 8, crew: 4, cost: '30K', features: ['Heavy Armor', 'Tracked', 'Sloped Armor'] } },
  { name: 'Panzer IVJ', category: 'Vehicles', tier: 4, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Driving', 'd4']], attacks: [['75mm Gun', 'Shooting', '3d10!', 'kinetic', 600, { heavy: true, ap: 6 }], ['Coaxial MG', 'Shooting', '2d8!', 'kinetic', 300, { ap: 2 }]], pace: 9, immune: 'poison', note: 'The backbone of the panzer divisions.', vehicle: { kind: 'ground', size: 7, handling: -1, topSpeed: 25, toughness: 26, armor: 10, crew: 5, cost: '45K', features: ['Heavy Armor', 'Tracked'] } },
  { name: 'Tiger II', category: 'Vehicles', tier: 5, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Driving', 'd4']], attacks: [['88mm Gun', 'Shooting', '4d10!', 'kinetic', 600, { heavy: true, ap: 8 }], ['Coaxial MG', 'Shooting', '2d8!', 'kinetic', 300, { ap: 2 }]], pace: 9, immune: 'poison', note: 'The King Tiger: slow, half-broken, and nearly impossible to kill from the front.', vehicle: { kind: 'ground', size: 8, handling: -2, topSpeed: 25, toughness: 34, armor: 16, crew: 5, cost: '120K', features: ['Heavy Armor', 'Tracked'] } },
  { name: 'M2 Bradley', category: 'Vehicles', tier: 5, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Driving', 'd4']], attacks: [['25mm Autocannon', 'Shooting', '2d10!', 'kinetic', 600, { heavy: true, ap: 4 }], ['Coaxial MG', 'Shooting', '2d8!', 'kinetic', 300, { ap: 2 }]], pace: 14, immune: 'poison', note: 'Fighting vehicle: a squad in the back and an autocannon up top.', vehicle: { kind: 'ground', size: 7, handling: 0, topSpeed: 40, toughness: 22, armor: 6, crew: 3, passengers: 7, cost: '3M', features: ['Heavy Armor', 'Tracked', 'Night Vision'] } },
  { name: 'T-72', category: 'Vehicles', tier: 5, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Driving', 'd4']], attacks: [['125mm Gun', 'Shooting', '4d10!', 'kinetic', 600, { heavy: true, ap: 10 }], ['Coaxial MG', 'Shooting', '2d8!', 'kinetic', 300, { ap: 2 }]], pace: 18, immune: 'poison', note: 'The export tank of half the world.', vehicle: { kind: 'ground', size: 9, handling: -1, topSpeed: 50, toughness: 43, armor: 25, crew: 3, cost: '1M', features: ['Heavy Armor', 'Tracked', 'Night Vision'] } },
  { name: 'T-80', category: 'Vehicles', tier: 6, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Driving', 'd4']], attacks: [['125mm Gun', 'Shooting', '4d10!', 'kinetic', 600, { heavy: true, ap: 10 }], ['Coaxial MG', 'Shooting', '2d8!', 'kinetic', 300, { ap: 2 }]], pace: 15, immune: 'poison', note: 'Faster and better-plated than the T-72 it grew from.', vehicle: { kind: 'ground', size: 8, handling: -1, topSpeed: 43, toughness: 52, armor: 32, crew: 3, cost: '2.2M', features: ['Heavy Armor', 'Tracked', 'Night Vision', 'Improved Stabilizer'] } },
  { name: 'Hover Tank', category: 'Vehicles', tier: 6, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Driving', 'd4']], attacks: [['Heavy Laser', 'Shooting', '4d10!', 'kinetic', 600, { heavy: true, ap: 12 }]], pace: 16, immune: 'poison', note: 'Futuristic: rides a meter off any surface, and its laser answers fire on its own (Reaction Fire).', vehicle: { kind: 'ground', size: 7, handling: 0, topSpeed: 45, toughness: 38, armor: 22, crew: 4, cost: '1.2M', features: ['Heavy Armor', 'Hover', 'Night Vision', 'Reaction Fire'] } },
  { name: 'Hover APC', category: 'Vehicles', tier: 5, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Driving', 'd4']], attacks: [['Gatling Laser', 'Shooting', '3d10!', 'energy', 450, { heavy: true, ap: 6 }]], pace: 26, immune: 'poison', note: 'A grav-carrier with a squad bay.', vehicle: { kind: 'ground', size: 7, handling: 0, topSpeed: 75, toughness: 26, armor: 10, crew: 2, passengers: 14, cost: '75K', features: ['Heavy Armor', 'Hover'] } },
  { name: 'Biplane', category: 'Vehicles', tier: 1, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Piloting', 'd4']], attacks: [], pace: 30, immune: 'poison', note: 'Wood, wire and canvas.', vehicle: { kind: 'aircraft', size: 4, handling: 1, topSpeed: 125, toughness: 12, armor: 1, crew: 1, passengers: 1, cost: '150K+' } },
  { name: 'Cessna Skyhawk', category: 'Vehicles', tier: 1, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Piloting', 'd4']], attacks: [], pace: 34, immune: 'poison', note: 'The flight-school airplane of the whole world.', vehicle: { kind: 'aircraft', size: 5, handling: 1, topSpeed: 140, toughness: 12, armor: 2, crew: 1, passengers: 3, cost: '150K+' } },
  { name: 'Learjet', category: 'Vehicles', tier: 2, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Piloting', 'd4']], attacks: [], pace: 80, immune: 'poison', note: 'Private and fast.', vehicle: { kind: 'aircraft', size: 8, handling: 2, topSpeed: 540, toughness: 16, armor: 2, crew: 2, passengers: 10, cost: '20M+' } },
  { name: 'Space Shuttle', category: 'Vehicles', tier: 4, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Piloting', 'd4']], attacks: [], pace: 100, immune: 'poison', note: 'Atmospheric re-entry and a cargo bay: the workhorse orbiter.', vehicle: { kind: 'spacecraft', size: 13, handling: 0, topSpeed: 17000, toughness: 20, armor: 4, crew: 1, passengers: 40, cost: '250M+', features: ['Atmospheric'] } },
  { name: 'B-17 Flying Fortress', category: 'Vehicles', tier: 4, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Piloting', 'd4']], attacks: [['Turret MGs (linked)', 'Shooting', '2d8!+1', 'kinetic', 300, { ap: 2 }], ['Bombs', 'Shooting', '5d10!', 'fire', 60, { heavy: true, aoeShape: 'sphere', aoeHexes: 5 }]], pace: 28, immune: 'poison', note: 'Ten men and thirteen guns; fire the turrets as linked pairs.', vehicle: { kind: 'aircraft', size: 10, handling: -2, topSpeed: 115, toughness: 19, armor: 2, crew: 10, cost: '250K' } },
  { name: 'BF-109', category: 'Vehicles', tier: 3, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Piloting', 'd4']], attacks: [['20mm Cannon', 'Shooting', '3d8!', 'kinetic', 450, { heavy: true, ap: 4 }]], pace: 90, immune: 'poison', note: 'The Luftwaffe fighter, nose cannon and all.', vehicle: { kind: 'aircraft', size: 6, handling: 1, topSpeed: 380, toughness: 13, armor: 2, crew: 1, cost: '35K' } },
  { name: 'P-51 Mustang', category: 'Vehicles', tier: 3, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Piloting', 'd4']], attacks: [['6x Heavy MG (linked)', 'Shooting', '2d8!+2', 'kinetic', 300, { ap: 2 }]], pace: 100, immune: 'poison', note: 'Six linked fifties and the range to escort anywhere.', vehicle: { kind: 'aircraft', size: 6, handling: 1, topSpeed: 437, toughness: 14, armor: 2, crew: 1, cost: '50K' } },
  { name: 'Japanese Zero', category: 'Vehicles', tier: 3, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Piloting', 'd4']], attacks: [['2x 20mm Cannon (linked)', 'Shooting', '3d8!+1', 'kinetic', 450, { heavy: true, ap: 4 }]], pace: 85, immune: 'poison', note: 'Lighter than anything it fought, and it turned like it.', vehicle: { kind: 'aircraft', size: 6, handling: 1, topSpeed: 350, toughness: 12, armor: 2, crew: 1, cost: '30K' } },
  { name: 'Spitfire Mk IIA', category: 'Vehicles', tier: 3, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Piloting', 'd4']], attacks: [['8x MG (linked x4)', 'Shooting', '2d8!+2', 'kinetic', 300, { ap: 2 }]], pace: 88, immune: 'poison', note: 'Eight Brownings in the wings, fired as two linked sets of four.', vehicle: { kind: 'aircraft', size: 6, handling: 1, topSpeed: 360, toughness: 14, armor: 1, crew: 1, cost: '40K' } },
  { name: 'AV-8B Harrier', category: 'Vehicles', tier: 5, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Piloting', 'd4']], attacks: [['25mm Cannon', 'Shooting', '3d10!', 'kinetic', 600, { heavy: true, ap: 6 }], ['Sidewinder', 'Shooting', '5d10!', 'fire', 1200, { heavy: true, aoeShape: 'sphere', aoeHexes: 3 }]], pace: 120, immune: 'poison', note: 'VTOL jump-jet: -1 Handling while hovering.', vehicle: { kind: 'aircraft', size: 7, handling: 1, topSpeed: 630, toughness: 17, armor: 3, crew: 1, cost: '28M', features: ['Night Vision'] } },
  { name: 'SU-27', category: 'Vehicles', tier: 6, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Piloting', 'd4']], attacks: [['30mm Cannon', 'Shooting', '3d10!', 'kinetic', 600, { heavy: true, ap: 6 }], ['AA Missile', 'Shooting', '5d10!', 'fire', 1200, { heavy: true, aoeShape: 'sphere', aoeHexes: 3 }]], pace: 200, immune: 'poison', note: 'The Soviet answer to the Eagle.', vehicle: { kind: 'aircraft', size: 9, handling: 2, topSpeed: 1550, toughness: 16, armor: 4, crew: 1, cost: '30M', features: ['Night Vision'] } },
  { name: 'UH-1 Huey', category: 'Vehicles', tier: 3, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Piloting', 'd4']], attacks: [['Door Gun', 'Shooting', '2d8!', 'kinetic', 300, { ap: 2 }]], pace: 30, immune: 'poison', note: 'The air-cavalry bus, door guns and all.', vehicle: { kind: 'aircraft', size: 7, handling: 2, topSpeed: 120, toughness: 14, armor: 2, crew: 4, passengers: 12, cost: '25M' } },
  { name: 'Galleon', category: 'Vehicles', tier: 4, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Boating', 'd4']], attacks: [['Broadside', 'Shooting', '3d10!', 'kinetic', 600, { heavy: true, aoeShape: 'sphere', aoeHexes: 1 }]], pace: 6, immune: 'poison', note: 'A floating fortress of the age of sail: up to 46 guns.', vehicle: { kind: 'watercraft', size: 14, handling: -2, topSpeed: 9, toughness: 20, armor: 4, crew: 20, passengers: 80, cost: '300K+', features: ['Heavy Armor'] } },
  { name: 'Galley', category: 'Vehicles', tier: 3, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Boating', 'd4']], attacks: [['Catapult', 'Shooting', '3d6!', 'bludgeoning', 450, { heavy: true, aoeShape: 'sphere', aoeHexes: 1 }]], pace: 6, immune: 'poison', note: 'Oars and sails both; a catapult forward.', vehicle: { kind: 'watercraft', size: 13, handling: -1, topSpeed: 20, toughness: 20, armor: 4, crew: 20, passengers: 100, cost: '150K', features: ['Heavy Armor'] } },
  { name: 'Hydrofoil', category: 'Vehicles', tier: 3, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Boating', 'd4']], attacks: [], pace: 24, immune: 'poison', note: 'Rises onto its foils past 30 knots and skims.', vehicle: { kind: 'watercraft', size: 10, handling: 0, topSpeed: 70, toughness: 15, armor: 3, crew: 1, passengers: 9, cost: '400K+' } },
  { name: 'River Patrol Boat', category: 'Vehicles', tier: 3, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Boating', 'd4']], attacks: [['Twin Heavy MG', 'Shooting', '2d8!+1', 'kinetic', 300, { ap: 2 }]], pace: 12, immune: 'poison', note: 'Shallow-draft gunboat: brown-water work.', vehicle: { kind: 'watercraft', size: 7, handling: 1, topSpeed: 32, toughness: 15, armor: 4, crew: 4, cost: '700K', features: ['Heavy Armor'] } },
  { name: 'PT Boat', category: 'Vehicles', tier: 4, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Boating', 'd4']], attacks: [['50cal MG', 'Shooting', '2d8!', 'kinetic', 300, { ap: 2 }], ['Torpedo', 'Shooting', '5d10!', 'kinetic', 900, { heavy: true }]], pace: 14, immune: 'poison', note: 'Plywood, three engines, and four torpedoes.', vehicle: { kind: 'watercraft', size: 12, handling: 1, topSpeed: 40, toughness: 14, armor: 2, crew: 10, cost: '250K', features: ['Heavy Armor'] } },
  { name: 'Small Yacht', category: 'Vehicles', tier: 2, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Boating', 'd4']], attacks: [], pace: 12, immune: 'poison', note: 'Sleeps eight in comfort.', vehicle: { kind: 'watercraft', size: 8, handling: 0, topSpeed: 35, toughness: 14, armor: 2, crew: 1, passengers: 9, cost: '500K+' } },

  // ---------- Egypt ----------
  // The Khemet-Prime intervention team: a rival timeline's soldiers, sent to
  // keep a tomb unrobbed. They are not here to kill Agents — a dead time
  // traveller in the Eighteenth Dynasty is a variable nobody can model.
  { name: 'Nekhet, Khemet Field Commander', category: 'Egypt', tier: 4, wild: true,
    attrs: ['d8', 'd8', 'd10', 'd6', 'd8'],
    skills: [['Athletics', 'd6'], ['Battle', 'd10'], ['Common Knowledge', 'd8'], ['Fighting', 'd8'], ['Intimidation', 'd8'], ['Notice', 'd10'], ['Persuasion', 'd10'], ['Research', 'd6'], ['Shooting', 'd8'], ['Stealth', 'd6'], ['Taunt', 'd8']],
    attacks: [
      ['Ceremonial Staff', 'Fighting', '1d6!+1d4!', 'bludgeoning', 10],
      ['Concealed Pulse Projector', 'Shooting', '2d6!', 'energy', 60, { ap: 2 }],
    ],
    armor: [['Concealed Khemet Mesh', 2, 0]],
    edges: ['Command', 'Command Presence', 'Level Headed', 'Strong Willed'],
    hindrances: [['Code of Honor', 'Major'], ['Cautious', 'Minor'], ['Loyal', 'Minor']],
    gear: [
      ['Scarab Pendant (temporal communicator)', 'Reaches the rest of the Khemet team anywhere in the operating window. Looks like devotional jewellery to anyone who has not seen one before.'],
      ['Chronometric Scanner', 'Reads temporal signatures at close range — how he sometimes seems to know what the Agents are about to do. An Agent carrying active futuretech is far easier for him to pick out of a crowd.'],
      ['Forged Administrative Seals & Period Documents', 'Passes any ordinary inspection by ancient authority, and lets him order Egyptians about with every appearance of the right to do it.'],
      ['Translation Implant', 'Speaks and reads whatever is spoken to him, flawlessly and without a tell.'],
      ['Compact Medical Patch', 'One use: a Healing roll on himself or an adjacent Khemet operative — a success heals a Wound, a raise two, and either steadies the Shaken.', { heal: true, qty: 1 }],
      ['Egyptian Currency', 'Deben of copper and silver — bribes, passage, and the appearance of legitimate office.'],
    ],
    pace: 6,
    note: 'Wild Card. \u201CMy civilization is no less real than yours.\u201D Commander of the Khemet-Prime intervention team, out of a 27th-century Earth where an Egyptian-descended civilization never fell; he considers the CSB\u2019s \u201Cprime timeline\u201D designation arbitrary, and believes keeping this tomb intact until its historical robbery window closes saves billions of lives. He will negotiate, lie, and fight \u2014 but he does not want Agents dead, because killing time travellers here introduces variables nobody can control.\n\nPLAYER-FACING: a high-ranking official of the royal necropolis, impeccable in dress, language and custom, controlled and very hard to surprise. More interested in learning who the Agents are than in arresting them.\n\nMOVESET \u2014 Opening: stays behind the Enforcer and opens with Battle and Tests rather than attacking. Command the Room: supports Khemet allies and manoeuvres them into position; allies in Command Range get +1 to recover from Shaken. Expose Them: loves Tests against Agents while Egyptians are watching \u2014 \u201CShow them what you are carrying\u201D \u2014 trying to force futuretech into the open. Pulse Shot: the concealed weapon only comes out if things are deteriorating, and firing it before ancient witnesses may cost Timeline Integrity. Withdrawal: once two Khemet Wild Cards are carrying 2+ Wounds he organises a retreat.\n\nThe staff reads as entirely historical and has Reach 1; the pulse projector is built into it. Strong Willed is why Tests against him with Smarts or Spirit are +2 harder.' },
  { name: 'Sabu, Khemet Priest-Infiltrator', category: 'Egypt', tier: 3, wild: true,
    attrs: ['d8', 'd10', 'd8', 'd6', 'd6'],
    skills: [['Athletics', 'd6'], ['Common Knowledge', 'd10'], ['Fighting', 'd6'], ['Notice', 'd8'], ['Occult', 'd8'], ['Performance', 'd8'], ['Persuasion', 'd10'], ['Research', 'd8'], ['Stealth', 'd10'], ['Taunt', 'd8'], ['Thievery', 'd8']],
    attacks: [
      ['Bronze Ritual Knife', 'Fighting', '1d6!+1d4!', 'piercing', 5],
      ['Neural Stunner Ring', 'Shooting', '0', 'energy', 10, { save: 'vigor', onSave: 'negate', condition: 'stunned' }],
    ],
    armor: [['Concealed Protective Weave', 1, 0]],
    edges: ['Charismatic', 'Connections', 'Investigator', 'Thief'],
    hindrances: [['Curious', 'Major'], ['Pacifist', 'Minor'], ['Secret', 'Minor']],
    gear: [
      ['Ankh Communicator', 'Encrypted, and indistinguishable from devotional jewellery. Reaches Nekhet and the rest of the Khemet team.'],
      ['Sensor Incense', 'The smoke carries microscopic particles. Anywhere he has censed, Khemet can see \u2014 which is most of the necropolis by now.'],
      ['Forged Priestly Seals', 'Open doors no stranger should be able to open, and explain his presence anywhere in the complex.'],
      ['Lockpicks, Rope, Chalk', 'The infiltrator\u2019s trade, none of it anachronistic. Chalk marks the route back out.'],
      ['Small Oil Lamp', 'Period-correct light, and a reason to be walking a corridor at night.'],
      ['Egyptian Medical Supplies', 'Linen, honey, resin \u2014 a Healing roll he can make in front of witnesses without a single question.'],
      ['Hidden Temporal Beacon', 'His way home, cached rather than carried. Finding it is worth more to the Agents than finding him.'],
    ],
    pace: 6,
    note: 'Wild Card. \u201CHistory is negotiable.\u201D Khemet-Prime\u2019s primary infiltrator, embedded almost eight months \u2014 and the operative the Agents have least reason to suspect.\n\nPLAYER-FACING: a friendly priest of the necropolis. Where the guards are suspicious and the administrators officious, Sabu is helpful: he knows the gossip, knows which officials take bribes, and may warn the party about patrols. He seems genuinely to want people kept safe.\n\nDM-ONLY: the friendliness is the operation. He is counting their numbers, cataloguing their equipment, working out their extraction method, learning what CSB knows, and above all which artifacts SYSTEM believes must disappear. If it serves that, he will genuinely help them reach the tomb \u2014 and then tell Nekhet.\n\nMOVESET \u2014 he should almost never stand and trade Fighting rolls. Disappear: Stealth d10 to break line of sight. Test: Taunt or Persuasion to make an Agent hesitate or look the wrong way. Stunner: the ring, for Agents who have got themselves isolated \u2014 no visible projectile, but an ancient witness watching someone drop for no reason is its own problem. Support: Persuasion and the right skill to prop up Nekhet or the Engineer. Human Shield Without A Human Shield: his nastiest habit is moving among civilians and priests. The Agents can shoot him. Across a temple full of witnesses, with a plasma weapon?\n\nThe knife is an ordinary ancient blade; he deliberately carries almost nothing incriminating. Of all the Khemet operatives, he is the one most likely to come round to the Agents\u2019 side.' },
  { name: 'Khay, Khemet Security Engineer', category: 'Egypt', tier: 3, wild: true,
    attrs: ['d6', 'd12', 'd6', 'd4', 'd6'],
    skills: [['Academics', 'd8'], ['Athletics', 'd4'], ['Common Knowledge', 'd8'], ['Electronics', 'd12'], ['Fighting', 'd4'], ['Hacking', 'd12'], ['Notice', 'd10'], ['Repair', 'd12'], ['Research', 'd10'], ['Science', 'd10'], ['Stealth', 'd6'], ['Thievery', 'd8'], ['Weird Science', 'd10']],
    attacks: [
      ['Tool Rod', 'Fighting', '1d4!+1d4!', 'bludgeoning', 5],
      ['Emergency Pulse Pistol', 'Shooting', '2d6!', 'energy', 60, { ap: 2 }],
    ],
    edges: ['Arcane Background', 'McGyver', 'Mr. Fix It', 'Scholar'],
    hindrances: [['Yellow', 'Major'], ['Quirk', 'Minor'], ['Loyal', 'Minor']],
    arcane: {
      background: 'Weird Science', skill: 'Weird Science', pp: 15,
      powers: [
        { name: 'Scarab Restraint (Entangle)', cost: 2, range: 60, save: 'agility', onSave: 'negate', condition: 'entangled', duration: 'Special', notes: 'Tiny scarab machines throw a near-invisible filament around the target. Entangled, or Bound with a raise; the target breaks free with Athletics or Strength.' },
        { name: 'Neural Pulse (Stun)', cost: 2, range: 60, save: 'vigor', onSave: 'negate', condition: 'stunned', duration: 'Instant', notes: 'A concealed emitter fires a directed pulse. Vigor or Stunned — which in SWADE also puts them Prone.' },
        { name: 'Chronometric Scanner (Detect Arcana)', cost: 2, range: 30, duration: '5', notes: 'Reads anomalous or futuristic technology, which is exactly what a CSB Agent is carrying. Conceal, cast the other way, hides Khemet\u2019s own kit from a scan.' },
        { name: 'Reactive Field (Protection)', cost: 2, range: 0, duration: '5', notes: '+2 Armor, or +4 with a raise. Khay\u2019s only defence — he wears no armour at all.' },
        { name: 'Survival Field (Environmental Protection)', cost: 2, range: 0, duration: '1H', notes: 'Emergency temporal-environment suit: heat, cold, bad air, and whatever a tomb has been sealed with for three centuries.' },
      ],
    },
    gear: [
      ['Engineer\u2019s Toolkit', 'With McGyver, this is a device waiting to be improvised out of whatever is in the room.'],
      ['Scarab Drone Controller', 'Commands the swarm hidden in the tomb\u2019s carvings.'],
      ['Holographic Interface', 'Disguised as a scribe\u2019s writing tablet, and the reason he is always holding one.'],
      ['Portable Scanner & Spare Sensor Modules', 'For placing more security, and for finding the security someone else has moved.'],
      ['Measuring Cord, Chisels, Microfilament', 'A surveyor\u2019s kit that stands up to inspection \u2014 and the filament his restraints are spun from.'],
      ['Temporal Diagnostic Device', 'Tells him how badly the timeline has been disturbed. Tells the Agents the same, if they take it.'],
    ],
    pace: 6,
    note: 'Wild Card. \u201CI surrender!\u201D \u2014 and he means it. The engineer behind virtually every covert system in the tomb, which is why it feels like ancient Egypt designed by someone who has played Portal: his work is camouflaged as scarabs, carvings, lamps, statues, jewellery and architecture.\n\nPLAYER-FACING: an awkward young scribe or surveyor, carrying tablets, measuring cords and tools. He avoids conversation, watches everything, and some of his instruments look\u2026 odd.\n\nDM-ONLY: brilliant, anxious, and absolutely not willing to die for Nekhet. Captured, he is the easiest Khemet operative to interrogate \u2014 no ideology, he just wants to go home.\n\nMOVESET \u2014 Khay makes the environment fight for him. Round 1: Reactive Field. Round 2: Scarab Restraint on the most dangerous melee PC. Round 3 onward: instead of attacking, an Electronics or Hacking roll to work whatever the DM has placed on the map \u2014 seal a stone door, kill the lamps, wake the scarab drones, start a Guardian Statue, lock a chamber, floodlight the intruders, raise the alarm, or brick stolen Khemet equipment. Cornered, he surrenders honestly.\n\nParry 4 and Toughness 5 with no armour: he is a puzzle, not a fight. Powers are on the Powers tab and cast with Weird Science; the pulse pistol is a last resort he hates.' },
  { name: 'Menka, Khemet Enforcer', category: 'Egypt', tier: 4, wild: true,
    attrs: ['d8', 'd6', 'd8', 'd10', 'd10'],
    skills: [['Athletics', 'd10'], ['Battle', 'd6'], ['Fighting', 'd10'], ['Intimidation', 'd10'], ['Notice', 'd8'], ['Shooting', 'd8'], ['Stealth', 'd6'], ['Survival', 'd6']],
    attacks: [
      ['Egyptian War Club', 'Fighting', '1d10!+1d6!', 'bludgeoning', 5],
      ['Khemet Shock Baton', 'Fighting', '1d10!+1d6!+2', 'energy', 5, { ap: 2, save: 'vigor', onSave: 'negate', condition: 'stunned' }],
      ['Concealed Pulse Sidearm', 'Shooting', '2d6!', 'energy', 60, { ap: 2 }],
    ],
    armor: [['Khemet Reactive Mesh', 3, 0]],
    edges: ['Brawny', 'Block', 'Combat Reflexes', 'First Strike'],
    hindrances: [['Loyal', 'Major'], ['Mean', 'Minor'], ['Vengeful', 'Minor']],
    gear: [
      ['Restraints Disguised As Rope', 'He would rather take an Agent than kill one.'],
      ['Emergency Medical Patch', 'One use, on himself or an ally beside him: a Healing roll heals a Wound, two on a raise, and steadies the Shaken.', { heal: true, qty: 1 }],
      ['Khemet Communicator', 'Nekhet hears whatever Menka sees.'],
      ['Egyptian Shield, Rope, Water, Period Currency', 'The kit of an ordinary necropolis guard, maintained far better than an ordinary guard maintains anything.'],
    ],
    pace: 6,
    note: 'Wild Card. Nekhet\u2019s bodyguard, and the only Khemet operative cleared to use serious force without asking first. This is the one your combat characters get to properly fight.\n\nPLAYER-FACING: an unusually imposing necropolis guard who speaks little. His gear looks Egyptian but is extraordinarily well kept, and unlike the other guards he watches the Agents\u2019 hands and equipment rather than their faces.\n\nDM-ONLY: he likes CSB\u2019s mission least, for a personal reason \u2014 in Khemet-Prime\u2019s history his hometown exists because Egypt stayed dominant, and restoring the CSB timeline erases it. He is defending a family who will not be born for three thousand years.\n\nTHE ARMOUR IS THE REVEAL. A PC shoots him, the shot lands, there is a small blue shimmer, and Menka looks down at the flattened round and then back up. Then call for Notice. Do not explain the +3 mesh before that moment.\n\nMOVESET \u2014 his logic is simple: protect Nekhet, and intercept anyone who reaches him. Shove: an Athletics Test to move a PC away from artifacts, stairs or a doorway rather than hurt them. Grapple: Strength d10 and Athletics d10 make him the team\u2019s capture specialist. Shock Baton: his preferred answer to CSB \u2014 Stunned, not dead. The war club is genuinely historical, which he prefers, and the pulse sidearm is an absolute last resort.\n\nINTERPOSE (optional, and very much worth using): once per round, when an adjacent Khemet ally is hit, Menka may make himself the target instead. Nothing teaches a party what he is for faster.' },


  { name: 'Golden Scarab, Necropolis Guardian', category: 'Egypt', tier: 4, wild: true,
    attrs: ['d10', 'd8', 'd8', 'd8', 'd10'],
    skills: [['Athletics', 'd10'], ['Fighting', 'd8'], ['Intimidation', 'd8'], ['Notice', 'd12'], ['Shooting', 'd8'], ['Stealth', 'd10']],
    attacks: [
      ['Blinding Solar Flash', 'Shooting', '0', 'energy', 27, { aoeShape: 'cone', aoeSize: 54, save: 'agility', saveMod: -2, onSave: 'negate', condition: 'distracted' }],
      ['Stun Pulse', 'Shooting', '0', 'energy', 30, { save: 'vigor', saveMod: -2, onSave: 'negate', condition: 'stunned' }],
      ['Ram', 'Fighting', '1d8!+1d6!', 'bludgeoning', 5],
      ['Mechanical Mandibles', 'Fighting', '1d8!+1d4!', 'piercing', 5],
    ],
    armor: [['Golden Carapace', 4, 0]],
    traits: [['Size -1', -1]],
    edges: ['Alertness'],
    pace: 8,
    construct: true,
    immune: 'poison',
    infravision: true,
    note: 'Wild Card. A dog-sized autonomous security drone built in the shape of a sacred scarab and left to guard the necropolis. A polished golden shell over sensors, articulated limbs, folded flight systems and nonlethal weapons \u2014 and the reason tomb robbers tell stories about a divine guardian.\n\nPLAYER-FACING: an enormous golden scarab, motionless, somewhere no insect should be. It does not breathe and it does not blink, and it is watching. A close inspection finds seams, articulated plates, sensor lenses and materials the New Kingdom could not make.\n\nDM-ONLY: it escalates, it does not murder. Blinding Solar Flash to open, Stun Pulse on anyone who keeps coming, shoving to move people off ledges and away from artifacts \u2014 and it bites only if restrained, badly damaged, robbed of a funerary object, or if someone threatens whoever it recognises as its controller.\n\nNOT ON THE SHEET \u2014 apply these yourself. FLIGHT: Flying Pace 12 in short violent bursts, staying low along cliffs and walls, which is what keeps the divine-guardian story alive. WALL CRAWLER: it climbs sheer rock, mudbrick and ceilings at full Pace with no Athletics roll \u2014 its best trick is being found already clinging to the cliff above the party. ADVANCED SENSORS: on top of the Infravision on the sheet, it ignores up to 4 points of penalty from darkness, smoke or dust when making Notice rolls, and reads motion, body heat, unusual metal, live electronics and futuretech emissions. FEARSOME DISPLAY: when it unfolds its wings, lights its eyes and starts the buzzing, anyone seeing it for the first time may owe a Fear check \u2014 ancient Egyptians certainly, CSB Agents normally not. RAM: +2 damage if it moved at least 4\u2033 first, and it is often better as an Athletics Test to shove someone than as an attack that hurts them.\n\nWHAT THE SHEET CANNOT SAY \u2014 the \u22122 on both ranged weapons IS on the sheet now (Agility \u22122 against the Flash, Vigor \u22122 against the Pulse) and rolls itself. The Flash leaves targets Vulnerable as well as Distracted, and an attack carries one condition, so add Vulnerable by hand. A target who makes the Pulse\u2019s Vigor roll should end up Distracted rather than untouched; the sheet can only negate it outright.\n\nToughness 10 (4) from Vigor d10, +4 carapace and Size \u22121: ordinary hand weapons and weak firearms scratch it without making it invulnerable. Construct IS live here \u2014 +2 to shake off Shaken, one Wound level ignored, nothing extra from a Called Shot, never Bleeds Out, and it is repaired rather than healed. Immune to poison, and to disease, which the engine has no damage type for. Speed: d8 running die.' },

  // ---------- Egypt: the KV20 delve ----------
  // Four waves down Hatshepsut's tomb, tuned for six Novice Agents with one or
  // two Advances. Khemet tech is nonlethal by default and escalates on THE
  // DESECRATION CLOCK: once an Agent picks up a funerary object, every Khemet
  // construct that can see them switches to its lethal weapon against them
  // (+1 to hit). KV20 is cut through rotten shale — any blast template inside
  // the tomb makes everyone within 2″ of it roll Agility or take 2d6 and be
  // Entangled under the fall.

  // --- Wave 1: the cliff entrance ---
  { name: 'Tomb Robber', category: 'Egypt', tier: 1, wild: false,
    attrs: ['d6', 'd6', 'd6', 'd6', 'd6'],
    skills: [['Athletics', 'd6'], ['Common Knowledge', 'd6'], ['Fighting', 'd6'], ['Notice', 'd6'], ['Stealth', 'd8'], ['Thievery', 'd6']],
    attacks: [
      ['Copper Chisel', 'Fighting', '1d6!+1d4!', 'piercing', 5, { notes: 'A stonecutter’s chisel, sharpened for prising gold leaf off coffins and just as good for the soft parts of a person. Copper is soft, so it is a stab rather than a cut: piercing, and no better than a knife.' }],
      ['Sling', 'Athletics', '1d6!+1d4!', 'bludgeoning', 20, { notes: 'A strip of plaited flax and a pouch of river stones every boy on the west bank learns to use. The robber’s Strength puts the weight behind the stone, so it bruises rather than cuts.' }],
    ],
    hindrances: [['Greedy', 'Minor']],
    gear: [
      ['Torch', 'An hour of light in a 4″ radius — and the thing every guard on the valley floor is looking for.'],
      ['Mallet, Rope & Grain Sacks', 'For the blocking, the shaft, and the gold leaf scraped off the coffins.'],
    ],
    pace: 6,
    note: 'Necropolis workmen gone bad: stonecutters and labourers who know the valley better than the guards do. Breaking the seal of KV20 at night when the Agents arrive.\n\nMORALE: they break and run once half the gang is down, and they will happily lead the Agents into whatever stopped the LAST gang that went in. The robbery trials of the late New Kingdom are full of men exactly like these.' },
  { name: 'Amenpanefer, Stonemason & Gang Boss', category: 'Egypt', tier: 3, wild: true,
    attrs: ['d6', 'd6', 'd8', 'd8', 'd8'],
    skills: [['Athletics', 'd6'], ['Common Knowledge', 'd6'], ['Fighting', 'd8'], ['Intimidation', 'd6'], ['Notice', 'd6'], ['Persuasion', 'd6'], ['Stealth', 'd6'], ['Thievery', 'd8']],
    attacks: [
      ['Bronze Adze', 'Fighting', '1d8!+1d6!', 'slashing', 5, { notes: 'The tool he cut tombs with for twenty years: a heavy bronze blade lashed across a wooden haft. He swings it the way he dressed limestone, down and through, and his mason’s arms put a Strength d8 behind every blow.' }],
      ['Copper Chisel', 'Fighting', '1d8!+1d4!', 'piercing', 5, { notes: 'Kept in his belt for the blocking stones and the coffin lids. In a scuffle it goes in short and under the ribs.' }],
    ],
    edges: ['Brawny'],
    hindrances: [['Greedy', 'Major'], ['Phobia', 'Minor']],
    gear: [
      ['Stonemason’s Tools', 'He cut tombs in this valley for twenty years before he started opening them.'],
      ['Copper Deben & a Gold Ring', 'Last week’s takings. A bribe, if the Agents ask the right way.'],
    ],
    pace: 6,
    note: 'Wild Card. Named for the real stonemason whose confession survives among the Ramesside tomb-robbery papyri.\n\nPLAYER-FACING: a broad, scarred quarryman with a mason’s squint, running a crew that is clearly not supposed to be here.\n\nDM-ONLY: he has already been inside. Something gold with wings flashed light in his eyes and two of his men stopped moving; he thinks it was a god. Spare him and he will sell the Agents his route past the first niches (Wave 2 starts with the Agents knowing where the canopic jars are) — or follow them in to steal what they uncover.\n\nMOVESET — stays behind two robbers, fights with the adze, and surrenders the moment he is Wounded.' },
  { name: 'Medjay Patrolman', category: 'Egypt', tier: 2, wild: false,
    attrs: ['d6', 'd6', 'd6', 'd6', 'd6'],
    skills: [['Athletics', 'd6'], ['Fighting', 'd8'], ['Intimidation', 'd6'], ['Notice', 'd8'], ['Shooting', 'd6'], ['Survival', 'd6']],
    attacks: [
      ['Khopesh', 'Fighting', '1d6!+1d8!', 'slashing', 5, { notes: 'The sickle-sword of the New Kingdom: a bronze blade curved like a forearm, made to hook a shield aside and cut whatever was behind it. A long sword’s weight in a policeman’s hand.' }],
      ['Bow', 'Shooting', '2d6!', 'piercing', 60, { notes: 'A self bow and reed arrows, for the man running off across the scree with a sack of gold. The Medjay grew up as desert scouts, and they do not miss much at twelve inches.' }],
    ],
    armor: [['Hide Cuirass', 1, 0], ['Small Shield', 0, 1]],
    gear: [
      ['Signal Horn', 'One blast brings the rest of the patrol. Three blasts brings the necropolis.'],
      ['Torch & Water Skin', 'A night on the valley floor.'],
    ],
    pace: 6,
    note: 'The desert police who patrol the royal necropolis — whose job is precisely to stop people breaking into tombs at night.\n\nTHE CLOCK: they arrive 3 rounds after the first gunshot, scream or explosion at the entrance, four of them, from behind. They arrest rather than kill, and anyone who is not a robber gets the chance to talk. Futuretech in plain view makes that conversation very short.' },

  // --- Wave 2: the descending corridor ---
  { name: 'Khepri Swarm (Golden Scarabs)', category: 'Egypt', tier: 2, wild: false,
    attrs: ['d10', 'd4', 'd12', 'd8', 'd10'],
    skills: [['Fighting', 'd4'], ['Notice', 'd6']],
    attacks: [
      ['Shock Swarm', 'Fighting', '2d4!', 'lightning', 0, { aoeShape: 'sphere', aoeHexes: 3, evadable: false, notes: 'Thousands of scarabs pour over everyone under the swarm. Each one carries a capacitor the size of a lentil and discharges it on contact. No single sting matters, but hundreds a second do: 2d4 electrical damage to everyone in the template, and there is nowhere to dive because the swarm moves with you.' }],
      ['Filament Snare', 'Shooting', '0', '', 0, { aoeShape: 'sphere', aoeHexes: 3, save: 'agility', onSave: 'negate', condition: 'entangled', evadable: false, notes: 'The scarabs stop biting and start running laps, spinning a near-invisible microfilament around legs and wrists. Anyone in the swarm rolls Agility to tear free before the loops close. Failing leaves them Entangled, wrapped like a mummy in a line finer than hair and stronger than rope.' }],
    ],
    pace: 6,
    construct: true,
    fearless: true,
    immune: 'poison',
    resist: 'slashing, piercing',
    vulnerable: 'lightning',
    note: 'Swarm. Thousands of thumbnail-sized golden scarabs, Khay’s work: each one a sensor, a capacitor and six legs.\n\nPLAYER-FACING: golden scarab amulets, scattered on the corridor floor and packed into the cracks in the shale. Then they all turn over at once.\n\nMOVESET — on its turn the swarm does ONE of: Shock Swarm (2d4 to everyone under it, no to-hit, no diving clear) or Filament Snare (everyone under it rolls Agility or is Entangled). Move it over the Agents first; the template rides on the swarm.\n\nNOT ON THE SHEET — FLIGHT: Pace 10 flying. SPLIT: when Wounded it becomes two swarms on Small templates (aoeHexes 1); a Small swarm that is Wounded is gone. STOMP: an Agent standing in it can do their Strength damage to it as an action. SWARM: cutting and piercing barely touch it (resisted on the sheet); blasts work normally — and in KV20 a blast brings the ceiling down. Electricity and EMP are what it fears (+4, on the sheet).' },
  { name: 'Ushabti Drone', category: 'Egypt', tier: 1, wild: false,
    attrs: ['d6', 'd4', 'd6', 'd6', 'd6'],
    skills: [['Athletics', 'd8'], ['Fighting', 'd6'], ['Notice', 'd6']],
    attacks: [
      ['Faience Hoe', 'Fighting', '1d6!+1d4!', 'bludgeoning', 5, { notes: 'The tiny hoe every shabti carries for its work in the fields of the afterlife. Glazed ceramic over an alloy core, swung at kneecaps by something that does not tire.' }],
      ['Clinging Grab', 'Fighting', '1d6!', 'bludgeoning', 5, { riderSave: 'strength', condition: 'entangled', notes: 'The figurine drops its tools and wraps both arms round an ankle, with servos built to lift ten times its own weight. The grab itself barely hurts. Then the target rolls Strength to shake it off, and failing leaves them Entangled with a ceramic servant locked onto their leg while the jars line up a shot.' }],
    ],
    armor: [['Glazed Faience Shell', 2, 0]],
    traits: [['Size -2', -2]],
    pace: 6,
    construct: true,
    fearless: true,
    immune: 'poison',
    note: 'A knee-high blue-faience servant figurine with a hoe in one hand and a basket in the other — the shabti buried by the hundred to do the dead’s work for them. These ones get up.\n\nPLAYER-FACING: rows of little blue mummiform figures in the niches. On activation every one of them stands and answers, in Middle Egyptian, “Here I am.”\n\nMOVESET — they are there to hold Agents still while the canopic jars work. Gang up three to an Agent and use Clinging Grab: a hit, then Strength or Entangled. Size −2 means attacks against them are at −2.\n\nPILE ON (not on the sheet): their Gang Up bonus counts double when they Grapple.' },
  { name: 'Canopic Turret (Imsety)', category: 'Egypt', tier: 1, wild: false,
    attrs: ['d4', 'd6', 'd6', 'd4', 'd8'],
    skills: [['Notice', 'd8'], ['Shooting', 'd8']],
    attacks: [
      ['Neural Pulse', 'Shooting', '0', 'energy', 60, { save: 'vigor', saveMod: -1, onSave: 'negate', condition: 'stunned', notes: 'The human-headed lid opens its painted mouth and a directed pulse scrambles the motor nerves. No to-hit roll: the target rolls Vigor −1 or is Stunned, dropping and twitching. It is resisted at −1 because a corridor-mounted emitter runs hotter than a hand-held one.' }],
      ['Pulse Bolt (Desecration)', 'Shooting', '2d6!', 'energy', 60, { notes: 'The jar stops apologising. A tight bolt of energy for the Agent carrying a funerary object: 2d6, aimed to wound. Khay built it in and hoped nobody would ever make him use it.' }],
    ],
    armor: [['Alabaster over Alloy', 2, 0]],
    traits: [['Size -1', -1]],
    pace: 0,
    construct: true,
    fearless: true,
    immune: 'poison',
    infravision: true,
    note: 'One of four canopic jars set into the corridor niches; this lid is the human head of Imsety. Stationary — Pace 0, Parry 2.\n\nNEURAL PULSE: the target rolls Vigor −1 or is Stunned. PULSE BOLT is the Desecration Clock weapon: use it only against an Agent carrying a funerary object.\n\nThe jars murmur polite apologies in Middle Egyptian while they fire. Smashing the lid is a Called Shot (−4) that removes the weapon.' },
  { name: 'Canopic Turret (Hapy)', category: 'Egypt', tier: 1, wild: false,
    attrs: ['d4', 'd6', 'd6', 'd4', 'd8'],
    skills: [['Notice', 'd8'], ['Shooting', 'd8']],
    attacks: [
      ['Sonic Shriek', 'Shooting', '0', '', 0, { aoeShape: 'cone', aoeSize: 54, save: 'spirit', saveMod: -1, onSave: 'negate', condition: 'shaken', evadable: false, notes: 'The baboon head throws back its jaw and screams a tuned frequency down the corridor in a cone. It hurts nothing, but the shriek gets behind the eyes and makes every instinct say run. Everyone in the cone rolls Spirit −1 or is Shaken. Nobody can dive clear of a sound, and the −1 is how loud stone corridors make it.' }],
      ['Pulse Bolt (Desecration)', 'Shooting', '2d6!', 'energy', 60, { notes: 'The jar stops apologising. A tight bolt of energy for the Agent carrying a funerary object: 2d6, aimed to wound.' }],
    ],
    armor: [['Alabaster over Alloy', 2, 0]],
    traits: [['Size -1', -1]],
    pace: 0,
    construct: true,
    fearless: true,
    immune: 'poison',
    infravision: true,
    note: 'A canopic jar whose lid is the baboon head of Hapy. Stationary — Pace 0, Parry 2.\n\nSONIC SHRIEK: a Cone Template from the jar; everyone in it rolls Spirit −1 or is Shaken. Nobody dives clear of a sound. Fired down a corridor it reaches the whole party.\n\nPULSE BOLT is the Desecration Clock weapon, for an Agent carrying a funerary object.' },
  { name: 'Canopic Turret (Duamutef)', category: 'Egypt', tier: 1, wild: false,
    attrs: ['d4', 'd6', 'd6', 'd4', 'd8'],
    skills: [['Notice', 'd8'], ['Shooting', 'd8']],
    attacks: [
      ['Tracking Dart', 'Shooting', '1d4!', 'piercing', 60, { condition: 'vulnerable', notes: 'The jackal head spits a fine dart. It barely breaks the skin (1d4), but its tip is a beacon. Every other jar, drone and scarab in the tomb now knows exactly where that Agent is, so a hit leaves them Vulnerable until they spend an action digging it out.' }],
      ['Pulse Bolt (Desecration)', 'Shooting', '2d6!', 'energy', 60, { notes: 'The jar stops apologising. A tight bolt of energy for the Agent carrying a funerary object: 2d6, aimed to wound.' }],
    ],
    armor: [['Alabaster over Alloy', 2, 0]],
    traits: [['Size -1', -1]],
    pace: 0,
    construct: true,
    fearless: true,
    immune: 'poison',
    infravision: true,
    note: 'A canopic jar whose lid is the jackal head of Duamutef. Stationary — Pace 0, Parry 2.\n\nTRACKING DART: a Shooting roll; a hit does 1d4 and leaves the target Vulnerable, so every other jar and drone has an easier shot at them. Pulling the dart out costs the Agent an action.\n\nPULSE BOLT is the Desecration Clock weapon, for an Agent carrying a funerary object.' },
  { name: 'Canopic Turret (Qebehsenuef)', category: 'Egypt', tier: 1, wild: false,
    attrs: ['d4', 'd6', 'd6', 'd4', 'd8'],
    skills: [['Notice', 'd8'], ['Shooting', 'd8']],
    attacks: [
      ['Falcon Glare', 'Shooting', '0', 'energy', 60, { save: 'agility', onSave: 'negate', condition: 'distracted', notes: 'The falcon’s eyes flare with a focused solar-white flash at one face. There is no to-hit roll: the target rolls Agility to look away in time, and failing leaves them Distracted, seeing green suns for the next few seconds.' }],
      ['Pulse Bolt (Desecration)', 'Shooting', '2d6!', 'energy', 60, { notes: 'The jar stops apologising. A tight bolt of energy for the Agent carrying a funerary object: 2d6, aimed to wound.' }],
    ],
    armor: [['Alabaster over Alloy', 2, 0]],
    traits: [['Size -1', -1]],
    pace: 0,
    construct: true,
    fearless: true,
    immune: 'poison',
    infravision: true,
    note: 'A canopic jar whose lid is the falcon head of Qebehsenuef. Stationary — Pace 0, Parry 2.\n\nFALCON GLARE: a focused solar flash at one Agent; Agility or Distracted. Pair it with Duamutef’s dart and the target is both easy to hit and bad at hitting back.\n\nPULSE BOLT is the Desecration Clock weapon, for an Agent carrying a funerary object.' },

  // --- Wave 3: the antechamber ---
  { name: 'Sahu Frame (Techno-Mummy)', category: 'Egypt', tier: 2, wild: false,
    attrs: ['d6', 'd4', 'd6', 'd10', 'd8'],
    skills: [['Athletics', 'd6'], ['Fighting', 'd8'], ['Intimidation', 'd8'], ['Notice', 'd6']],
    attacks: [
      ['Crushing Grip', 'Fighting', '1d10!+1d6!', 'bludgeoning', 5, { riderSave: 'agility', condition: 'entangled', notes: 'Linen-wrapped hands close with exoskeleton force, a Strength d10 squeeze that grinds bone. Once the grip lands, the target rolls Agility to twist out before the fingers lock. Failing leaves them Entangled in the mummy’s arms.' }],
      ['Natron Mist', 'Shooting', '0', '', 0, { aoeShape: 'cone', aoeSize: 30, save: 'vigor', onSave: 'negate', condition: 'distracted', notes: 'A hiss from the wrappings: a short cone of embalmers’ natron salt laced with a sedative aerosol. It stings the eyes and slows the thoughts. Everyone in the cone rolls Vigor or is Distracted, coughing salt.' }],
    ],
    armor: [['Resin-Soaked Linen over Alloy', 2, 0]],
    pace: 4,
    construct: true,
    fearless: true,
    immune: 'poison',
    vulnerable: 'fire',
    note: 'A linen-wrapped alloy exoskeleton around a gel core, laid out on a bier like a burial. It is not a body. Nobody has told the Egyptians that.\n\nPLAYER-FACING: a mummy, sitting up.\n\nMOVESET — Crushing Grip: a hit, then the target rolls Agility or is Entangled in its hands. Natron Mist: a short cone of salt-and-sedative; Vigor or Distracted. Two frames on one Agent is the plan.\n\nNOT ON THE SHEET — THE REVEAL: the first time a frame is Wounded or hit by fire, the wrappings burn or slough off. Drop the armour to +1 (Toughness 7), and it stops pretending: Pace 8, +1 to Fighting. FEAR: Egyptians who see one move make a Fear check at −2; Agents make one ordinary Fear check the first time. Fire is +4 damage against it (on the sheet) — the wrappings are resin.' },
  { name: 'Inpu Sentinel', category: 'Egypt', tier: 4, wild: true,
    attrs: ['d8', 'd6', 'd8', 'd10', 'd10'],
    skills: [['Athletics', 'd8'], ['Fighting', 'd10'], ['Intimidation', 'd8'], ['Notice', 'd10'], ['Stealth', 'd8']],
    attacks: [
      ['Basalt Jaws', 'Fighting', '1d10!+1d6!', 'piercing', 5, { ap: 2, notes: 'A jackal’s bite in polished basalt over steel. The teeth are machined edges driven by hydraulic jaws, and they punch through 2 points of armour as though it were linen.' }],
      ['Pounce', 'Fighting', '1d10!+1d6!+4', 'piercing', 5, { ap: 2, riderSave: 'agility', condition: 'prone', notes: 'Use only after the Sentinel has run at least 4″ straight at its target. A quarter-ton of black stone leaves the plinth like a hunting dog: +4 damage from the momentum, then the target rolls Agility to keep their feet and is knocked Prone on a failure. Anubis weighing the heart, with the scales tipped.' }],
    ],
    armor: [['Basalt Shell', 3, 0]],
    edges: ['Alertness'],
    pace: 8,
    construct: true,
    fearless: true,
    immune: 'poison',
    infravision: true,
    note: 'Wild Card. A life-size black jackal lying on a gilded shrine-chest, ears up, exactly like the Anubis that guarded Tutankhamun’s treasury. It is guarding this one.\n\nPLAYER-FACING: a magnificent statue of Anubis, black and gold, watching the doorway to the burial chamber.\n\nDM-ONLY — THE WEIGHING: it does nothing at all until someone touches a funerary object. Then it comes off the plinth for THAT Agent, at +2 to every roll against them, and ignores everyone else unless attacked. It is the Desecration Clock with teeth.\n\nMOVESET — Pounce only after moving at least 4″ straight at the target (the +4 is on the sheet; the hit leaves them rolling Agility or Prone). Then Basalt Jaws every round. If its target drops the object and backs away, it returns to the plinth.' },

  // --- Wave 4: burial chamber J ---
  { name: 'Ba-Bird Drone', category: 'Egypt', tier: 2, wild: false,
    attrs: ['d8', 'd4', 'd6', 'd4', 'd6'],
    skills: [['Athletics', 'd6'], ['Notice', 'd10'], ['Shooting', 'd8']],
    attacks: [
      ['Akh Light', 'Shooting', '0', 'energy', 60, { save: 'agility', onSave: 'negate', condition: 'vulnerable', notes: 'The ba-bird’s human face blazes with a searchlight, the akh, the soul made light, pinned on one Agent. They roll Agility to get out of the beam. Failing leaves them Vulnerable: lit up in a dark tomb, with every other guardian now able to see exactly where to strike.' }],
      ['Ba Lance', 'Shooting', '2d6!', 'energy', 60, { notes: 'A lance of gold light from between the drone’s talons: 2d6 energy. The ba-birds hold it back until the Desecration Clock flips or someone has started smashing things, because their first job is to watch.' }],
    ],
    armor: [['Gilded Feathers', 1, 0]],
    traits: [['Size -1', -1]],
    pace: 12,
    construct: true,
    fearless: true,
    immune: 'poison',
    infravision: true,
    note: 'A hawk with a human face, the ba-soul exactly as the tomb paintings show it, hovering under the burial chamber ceiling. Its Pace is flight; it never lands.\n\nMOVESET — AKH LIGHT: a searchlight pinned on one Agent; Agility or Vulnerable, and while it holds the beam the Golden Scarab and the frames ignore darkness against that Agent. BA LANCE: 2d6 energy, but hold it for the Desecration Clock or once the Agents have smashed something.\n\nThe eyes of the room: kill these first and the rest of the wave is fighting in the dark.' },
  { name: 'Servant of the Shining Khepri', category: 'Egypt', tier: 1, wild: false,
    attrs: ['d6', 'd6', 'd6', 'd6', 'd6'],
    skills: [['Athletics', 'd6'], ['Faith', 'd4'], ['Fighting', 'd6'], ['Notice', 'd6']],
    attacks: [
      ['Mallet', 'Fighting', '1d6!+1d4!', 'bludgeoning', 5, { notes: 'A carpenter’s wooden mallet from the workmen’s village, swung by someone who believes the sun god is watching. Bludgeoning, Strength plus a d4.' }],
      ['Thrown Oil Lamp', 'Athletics', '2d4!', 'fire', 15, { aoeShape: 'sphere', aoeHexes: 1, thrown: true, notes: 'A lit clay lamp full of sesame oil, lobbed with Athletics into a Small template. It bursts and spreads burning oil: 2d4 fire to everyone it splashes. In a tomb full of resin-soaked linen, that fire may well spread.' }],
    ],
    hindrances: [['Delusional', 'Major']],
    gear: [['Oil Lamps', 'Three of them, lit; each one is a thrown lamp.']],
    pace: 6,
    note: 'Necropolis workmen who have seen the Golden Scarab fly and decided it is Khepri, the rising sun, come down to guard the dead king. Sabu has been encouraging them.\n\nTHE CLOCK: four of them come down the corridor behind the Agents once Wave 4 begins.\n\nFANATIC: they do not flee while the Golden Scarab is still moving. PROOF: an Agent who shows them the machine underneath (a Called Shot that cracks the Scarab’s shell, or holding up a dead scarab drone) and makes a Persuasion roll breaks their nerve, and they stop fighting.' },

  // ---------- Rome, 39 AD (CSB Chapter 3: Stable Government) ----------
  // A social comedy: nobody here is meant to be fought, so the stat blocks
  // lead with Persuasion, Notice and Spirit — the dice the Agents roll
  // against — and the notes carry each character's goal, fear, tell and
  // weakness. Combat numbers exist for the optional encounters only.
  { name: 'Emperor Caligula', category: 'Rome', tier: 2, wild: true,
    attrs: ['d6', 'd6', 'd8', 'd6', 'd6'],
    skills: [['Academics', 'd6'], ['Athletics', 'd4'], ['Common Knowledge', 'd6'], ['Fighting', 'd4'], ['Intimidation', 'd10'], ['Notice', 'd6'], ['Performance', 'd8'], ['Persuasion', 'd8'], ['Riding', 'd8'], ['Taunt', 'd8']],
    attacks: [['Ceremonial Gladius', 'Fighting', '1d6!+1d6!', 'slashing', 5, { notes: 'Gilded, jewelled, and sharpened only because nobody dared hand the emperor a blunt one.' }]],
    armor: [['Ceremonial Cuirass', 2, 0]],
    edges: ['Aristocrat', 'Filthy Rich', 'Command', 'Menacing'],
    hindrances: [['Overconfident', 'Major'], ['Thin Skinned', 'Minor'], ['Quirk', 'Minor']],
    gear: [
      ['Imperial Signet', 'Whatever it seals is law until he changes his mind.'],
      ['Report on Roman Sanitation', 'Forty wax tablets. He will read from them unless stopped.'],
    ],
    pace: 6,
    note: 'Wild Card. Gaius Caesar Augustus Germanicus, twenty-six, and — thanks to Severin — currently a diligent, slightly dull administrator.\n\nPLAYER-FACING: a young emperor presenting drainage statistics with real enthusiasm to a room struggling to stay awake.\n\nEGO METER: his behaviour follows the Imperial Ego Meter (0–2 responsible administrator, 3–4 interested in recognition, 5–6 grandiose and competitive, 7–8 convinced of his destiny, 9–10 ready for unprecedented decisions). Starts at 3. The crossing needs 7; the consul announcement needs 9.\n\nLEVERS: Vanity — suggest another emperor will be remembered more fondly. Competitiveness — present an apparently impossible challenge. Superstition — a prophecy about his destiny. Theatricality — promise an audience of thousands. Love of Incitatus — the horse deserves greater recognition. Hatred of embarrassment — imply someone doubts him.\n\nVOICE: “Three miles? Across the sea? On a horse? ... How many people could watch?” · “I have conquered the sea! What else has nobody conquered?” · “Neither can half my army.”' },
  { name: 'Marcus Severin, ex-Agent 0006', category: 'Rome', tier: 4, wild: true,
    attrs: ['d8', 'd10', 'd10', 'd6', 'd8'],
    skills: [['Academics', 'd10'], ['Athletics', 'd6'], ['Common Knowledge', 'd10'], ['Electronics', 'd8'], ['Fighting', 'd8'], ['Healing', 'd8'], ['Intimidation', 'd6'], ['Notice', 'd10'], ['Persuasion', 'd12'], ['Research', 'd8'], ['Shooting', 'd8'], ['Stealth', 'd8'], ['Taunt', 'd10']],
    attacks: [
      ['Physician’s Scalpel', 'Fighting', '1d6!+1d4!', 'piercing', 5, { notes: 'The only blade a court physician can carry anywhere in the palace.' }],
      ['CSB Stun Pistol', 'Shooting', '0', 'energy', 30, { save: 'vigor', onSave: 'negate', condition: 'stunned', notes: 'Bureau issue, serial number filed off. He would much rather talk.' }],
    ],
    armor: [['Bureau Underweave', 2, 0]],
    edges: ['Charismatic', 'Connections', 'Strong Willed', 'Level Headed', 'Retort', 'Healer'],
    hindrances: [['Stubborn', 'Minor'], ['Secret', 'Major'], ['Loyal', 'Minor']],
    gear: [
      ['Stolen CSB Time Device', 'His way in and his way out. Evidence of time travel: it leaves Rome with the Agents or not at all.'],
      ['CSB Jammer', 'Remotely interferes with compatible Bureau equipment — his answer to any Agent who reaches for futuretech.'],
      ['Physician’s Case', 'Period instruments on top, modern pharmacology underneath. How he keeps the emperor rested and even-tempered.', { heal: true, qty: 3 }],
      ['Imperial Guest Lists', 'A copy of every list crosses his desk. He saw the Agents coming.'],
    ],
    pace: 6,
    note: 'Wild Card. “Triple Oh Six.” A former Bureau agent, listed by S.Y.S.T.E.M. as missing, presumed erased. After dozens of missions like Thebes he concluded the line between legitimate and illegitimate timelines was arbitrary, stole equipment, and came to Rome to test whether a “necessary” atrocity could be prevented without catastrophe. Caligula is the test case, and it is working. On an earlier mission he rescued Caligula’s infant daughter, Julia Drusilla, and raised her in the future.\n\nPLAYER-FACING: the emperor’s physician and chief adviser — charismatic, sarcastic, and far too well informed about the Agents.\n\nHOW HE PLAYS: a rival, never a boss fight. One counterplay per hurdle, always legitimate: a more credible oracle, a real promotion for the bribed official, a competing event, an exposed inconsistency, a dinner invitation. He never cancels a success outright; he creates a new problem. He cannot openly forbid the crossing without alienating Caligula. He wants the consulship himself.\n\nWEAKNESS: cannot emotionally handle losing to a horse.\n\nVOICE: “Six agents? To get a horse a government job? Good to see the Bureau hasn’t lost its sense of proportion.” · “How many people have you erased already? Did any of them ask you to remember them?” · “It’s a road made of boats.” · “You know what? Fine. Build your bloody bridge.”' },
  { name: 'Julia Drusilla', category: 'Rome', tier: 2, wild: true,
    attrs: ['d6', 'd8', 'd8', 'd4', 'd6'],
    skills: [['Academics', 'd6'], ['Athletics', 'd4'], ['Common Knowledge', 'd8'], ['Fighting', 'd4'], ['Notice', 'd8'], ['Persuasion', 'd10'], ['Riding', 'd6'], ['Stealth', 'd6']],
    attacks: [],
    edges: ['Aristocrat', 'Charismatic', 'Attractive'],
    hindrances: [['Loyal', 'Minor'], ['Secret', 'Major'], ['Cautious', 'Minor']],
    gear: [['Bureau Translator (hidden)', 'Raised in the future; this is how she passes in the Rome she was born in.']],
    pace: 6,
    note: 'Wild Card. Caligula’s daughter, saved as an infant by Severin and raised outside her own century. Her existence is concealed from the Bureau.\n\nPLAYER-FACING: a young noblewoman at the emperor’s side, amused by almost everything and worried about him underneath it.\n\nWHAT SHE WANTS: Caligula safe. Preferably a crossing that never happens. She never threatens; she asks people to reconsider, requests safety reviews, and personally inspects the horse’s accommodations. She does not want to be consul — she is running only because Severin thinks one of them should hold office.\n\nHER OFFER (Hurdle 5): Caligula crosses by ship with Incitatus aboard, and the Agents leave Rome in peace. If refused, she argues to cancel on safety grounds.\n\nVOICE: “You’ve built a three-mile bridge for a horse. I don’t know whether to be impressed or deeply concerned.” · “Marcus, I think you’re losing.” · “He listens attentively, doesn’t interrupt, has never threatened anyone and is generally pleased to see me. That puts him ahead of most of the Senate.”' },
  { name: 'Incitatus', category: 'Rome', tier: 2, wild: true,
    attrs: ['d8', 'd4', 'd10', 'd12', 'd8'],
    skills: [['Athletics', 'd8'], ['Fighting', 'd4'], ['Notice', 'd6']],
    attacks: [['Kick', 'Fighting', '1d12!+1d4!', 'bludgeoning', 5, { notes: 'Delivered without malice and without warning, usually at whoever moved his oats.' }]],
    traits: [['Size +2', 2]],
    edges: ['Fleet-Footed'],
    pace: 12,
    note: 'Wild Card. The emperor’s horse, retired to a private estate with marble stables, imported oats, musicians and a dedicated massage therapist. Arguably the happiest creature in the Empire, with no interest in leaving.\n\nPLAYER-FACING: an immaculately groomed stallion who does absolutely nothing, with great dignity.\n\nAT THE TABLE: his Spirit d10 is what Persuasion, lures and omens roll against. He never reacts; Lucius interprets. He can be ridden (Size 2, Pace 12).\n\nCOMPLICATIONS HE CAUSES: refuses the first ship; stops halfway to eat the decorations; eats an important engineering document; fouls the Senate floor at the end.' },
  { name: 'Lucius Equitius Maximus', category: 'Rome', tier: 2, wild: true,
    attrs: ['d6', 'd6', 'd10', 'd6', 'd8'],
    skills: [['Athletics', 'd6'], ['Common Knowledge', 'd6'], ['Fighting', 'd6'], ['Healing', 'd6'], ['Intimidation', 'd6'], ['Notice', 'd8'], ['Persuasion', 'd6'], ['Riding', 'd10'], ['Survival', 'd6']],
    attacks: [['Riding Crop', 'Fighting', '1d6!+1d4!', 'bludgeoning', 5, { notes: 'Never once used on Incitatus. Occasionally used on people who suggest it.' }]],
    edges: ['Beast Bond', 'Strong Willed'],
    hindrances: [['Stubborn', 'Minor'], ['Loyal', 'Minor'], ['Quirk', 'Minor']],
    gear: [
      ['Incitatus’s Daily Schedule', 'Breakfast, grooming, poetry, grazing, nap, massage, second breakfast, private contemplation.'],
      ['Six-Foot Scroll of Recommendations', 'Every objection to the bridge, in order of gravity.'],
    ],
    pace: 6,
    note: 'Wild Card. Incitatus’s stablemaster and caretaker, who treats the horse as a temperamental celebrity, speaks on his behalf and interprets his expressions. Any public appearance needs his approval.\n\nPLAYER-FACING: a deeply serious man in a spotless tunic, standing between the Agents and a horse.\n\nRUNNING GAG: after every successful Persuasion roll against him he looks to the horse for approval. The horse does nothing. “He has reservations.”\n\nHURDLE 4: arrives to inspect the bridge and is appalled — the surface, the width, the colours, the percussion, the length, the spectators, the sea. Demands an equine refreshment station. If the Agents won him over in Hurdle 3 he brings helpful suggestions instead. Overruling him through Caligula costs his support in Hurdle 6.\n\nHURDLE 6: nominates himself for consul, then withdraws for a title — Chief Imperial Interpreter, Minister of Oats, Secretary of Equine Affairs, First Adviser to the Consul, Keeper of the Imperial Mane, Consular Chief of Staff — and becomes campaign manager for “the Consul-Designate.”\n\nWEAKNESS: cannot stop talking about horses.' },
  { name: 'Quintus Formulatus', category: 'Rome', tier: 1, wild: true,
    attrs: ['d4', 'd10', 'd8', 'd4', 'd6'],
    skills: [['Academics', 'd10'], ['Common Knowledge', 'd8'], ['Notice', 'd10'], ['Persuasion', 'd6'], ['Research', 'd10']],
    attacks: [],
    edges: ['Scholar', 'Strong Willed'],
    hindrances: [['Quirk', 'Minor'], ['Cautious', 'Minor'], ['Habit', 'Minor']],
    gear: [
      ['Stamp of Admissions', 'The most powerful object in Rome outside the imperial household, in his opinion.'],
      ['Forms VII through XXIV-B', 'Form XXIV-B-II — public entertainment involving livestock at sea — does not exist yet.'],
    ],
    pace: 5,
    note: 'Wild Card. Imperial Clerk of Admissions, a painfully meticulous bureaucrat who takes enormous pride in Severin’s administrative reforms.\n\nPLAYER-FACING: a small man behind a very tidy desk who licks his finger before turning every page, even when there is only one.\n\nGOAL: process every application in accordance with imperial regulations. FEAR: an application he has no form for. WEAKNESS: luxury cheese, compliments about his filing system, applicants who appreciate bureaucracy. ESCALATION: refers the Agents to another department, which is also staffed by him.\n\nHURDLE 4: he authorizes the bridge. He has never processed a temporary equestrian maritime thoroughfare, and somebody must design Form XXIV-B-II. If they impressed him in Hurdle 1 the paperwork is already half done: “I had a feeling you people would be back.”\n\nHURDLE 6: certifies Incitatus’s candidacy — once someone solves the fact that the form needs a signature, not a hoofprint.\n\nVOICE: “Your application for an imperial audience has been rejected because you haven’t applied for permission to apply.” · “This document is fraudulent. However, the margins are absolutely impeccable.” · “Normally, this would take six weeks. Is that imported cheese?”' },
  { name: 'Flavia Maritima', category: 'Rome', tier: 1, wild: true,
    attrs: ['d6', 'd10', 'd8', 'd4', 'd6'],
    skills: [['Academics', 'd6'], ['Boating', 'd6'], ['Common Knowledge', 'd8'], ['Gambling', 'd8'], ['Intimidation', 'd6'], ['Notice', 'd8'], ['Persuasion', 'd10']],
    attacks: [],
    edges: ['Rich', 'Connections', 'Streetwise'],
    hindrances: [['Greedy', 'Major'], ['Stubborn', 'Minor']],
    gear: [['Merchant Association Ledger', 'Every hull in the bay, who owns it, and what it earns per day.']],
    pace: 6,
    note: 'Wild Card. Merchant Association President. She controls most of the vessels in the bay. She is not against the crossing; she refuses to lose money on it.\n\nPLAYER-FACING: a Roman businesswoman who calculates profits on her fingers while you are still talking.\n\nGOAL: an enormous profit. FEAR: uncompensated government requisitions. WEAKNESS: innovative business ideas, exclusive commercial rights, imperial endorsements.\n\nIF THEY SUGGEST SPONSORSHIP she starts inventing the next two thousand years of commerce: Flavia’s Finest Garum (official sponsor), Imperial Gold Seating, Authentic Incitatus Collectibles, The Official Refreshments of Rome, Sponsor a Piece of History, Incitatus Approved Oats.\n\nHURDLE 6: sees the commercial potential of a horse consul and becomes his biggest financial backer.\n\nVOICE: “You want to borrow my ships to build a road for a horse?” · “I don’t see a logistical problem. I see a pricing problem.” · “Gentlemen, I believe we’ve just invented an entirely new industry.”' },
  { name: 'Pontius Maximus', category: 'Rome', tier: 1, wild: true,
    attrs: ['d6', 'd12', 'd6', 'd6', 'd6'],
    skills: [['Academics', 'd10'], ['Boating', 'd4'], ['Common Knowledge', 'd8'], ['Notice', 'd8'], ['Persuasion', 'd4'], ['Repair', 'd12'], ['Science', 'd10']],
    attacks: [],
    edges: ['Scholar', 'McGyver'],
    hindrances: [['Thin Skinned', 'Minor'], ['Driven', 'Major']],
    gear: [
      ['Scale Model of the Bridge', 'Painstaking. He is quite capable of destroying it himself.'],
      ['Chalk, Stylus, Wax Tablets', 'He draws diagrams on any available surface, including other people’s.'],
    ],
    pace: 6,
    note: 'Wild Card. Imperial engineer: a brilliant, insecure man who has spent a career on aqueducts, drains and structurally sound public toilets, and desperately wants to build something people remember.\n\nPLAYER-FACING: sceptical for exactly one sentence, then already sketching.\n\nGOAL: an engineering marvel worthy of history. FEAR: someone else getting the credit. WEAKNESS: flattery, ambitious challenges, naming rights. He welcomes advanced suggestions as long as he may claim them.\n\nENGINEERING CHALLENGES: aligning the ships (Boating, Athletics) · flexible connections (Repair, Science) · stabilizing against waves (Boating, Common Knowledge) · a riding surface (Repair, Survival) · coordinating hundreds of laborers (Persuasion, Intimidation) · a ceremonial entrance (Performance, Academics).\n\nHURDLE 6: backs Incitatus, who he believes will inspire similarly ambitious infrastructure.\n\nVOICE: “A floating bridge? That’s ridiculous. Give me a moment.” · “Nobody remembers who designed the imperial sewage system. Nobody!” · “That’s an extraordinary idea. I shall make a note that I thought of it.”' },
  { name: 'Praetorian Guard', category: 'Rome', tier: 2, wild: false,
    attrs: ['d6', 'd6', 'd8', 'd8', 'd8'],
    skills: [['Athletics', 'd6'], ['Fighting', 'd8'], ['Intimidation', 'd8'], ['Notice', 'd6']],
    attacks: [
      ['Gladius', 'Fighting', '1d8!+1d6!', 'slashing', 5],
      ['Pilum', 'Athletics', '1d8!+1d6!', 'piercing', 30, { thrown: true, notes: 'One heavy javelin, thrown before closing.' }],
    ],
    armor: [['Lorica Segmentata', 3, 0], ['Scutum', 0, 2]],
    pace: 6,
    note: 'Extra. The emperor’s household troops. Some are Severin’s recruits and quietly sympathetic to him. They detain rather than kill, and a credible document or a persuaded commander ends the matter.' },
  { name: 'Praetorian Commander', category: 'Rome', tier: 3, wild: true,
    attrs: ['d8', 'd6', 'd8', 'd8', 'd8'],
    skills: [['Athletics', 'd6'], ['Battle', 'd8'], ['Fighting', 'd10'], ['Intimidation', 'd8'], ['Notice', 'd8'], ['Persuasion', 'd6'], ['Riding', 'd6']],
    attacks: [['Gladius', 'Fighting', '1d8!+1d6!', 'slashing', 5]],
    armor: [['Muscle Cuirass', 3, 0], ['Scutum', 0, 2]],
    edges: ['Command', 'Soldier'],
    hindrances: [['Code of Honor', 'Major']],
    pace: 6,
    note: 'Wild Card. A tribune who answers to the emperor and listens to Severin. NON-COMBAT WAY OUT: produce credentials, or persuade him — he respects rank, paperwork and anyone the emperor has smiled at.' },
  { name: 'Rival Charioteer', category: 'Rome', tier: 2, wild: false,
    attrs: ['d8', 'd6', 'd8', 'd6', 'd6'],
    skills: [['Athletics', 'd8'], ['Driving', 'd10'], ['Fighting', 'd6'], ['Notice', 'd6'], ['Riding', 'd8'], ['Taunt', 'd8']],
    attacks: [['Whip', 'Fighting', '1d6!+1d4!', 'slashing', 10, { notes: 'Reach of two paces. Meant for the horses, used on rivals at the turns.' }]],
    armor: [['Leather Racing Harness', 1, 0]],
    pace: 6,
    note: 'Extra. A star of one of the racing factions, with a crowd behind him. NON-COMBAT WAY OUT: win the race, or negotiate a partnership.' },
  { name: 'Racing Chariot', category: 'Rome', tier: 0, wild: false,
    attrs: ['d4', 'd4', 'd4', 'd8', 'd8'], skills: [['Driving', 'd4']], attacks: [],
    armor: [['Light Wooden Frame', 1, 0]], pace: 16, immune: 'poison',
    note: 'Size 1. Handling +1, Top Speed 16, Crew 1. Two horses abreast and almost nothing to stand on. Vehicle: no Wound penalties.',
    vehicle: { kind: 'ground', size: 1, handling: 1, topSpeed: 16, toughness: 6, armor: 1, crew: 1, cost: '500' } },
  { name: 'Merchant Sailor', category: 'Rome', tier: 1, wild: false,
    attrs: ['d6', 'd4', 'd6', 'd8', 'd6'],
    skills: [['Athletics', 'd6'], ['Boating', 'd8'], ['Fighting', 'd6'], ['Notice', 'd6'], ['Persuasion', 'd4']],
    attacks: [['Belaying Pin', 'Fighting', '1d8!+1d4!', 'bludgeoning', 5]],
    pace: 6,
    note: 'Extra. Crew and captains of the merchant fleet. They will not move a hull without compensation, and one captain will not sail until his sponsorship banner is repositioned. NON-COMBAT WAY OUT: negotiate compensation.' },
  { name: 'Imperial Stable Guard', category: 'Rome', tier: 1, wild: false,
    attrs: ['d6', 'd6', 'd6', 'd6', 'd6'],
    skills: [['Athletics', 'd6'], ['Fighting', 'd6'], ['Intimidation', 'd6'], ['Notice', 'd8']],
    attacks: [['Spear', 'Fighting', '1d6!+1d6!', 'piercing', 10]],
    armor: [['Leather Cuirass', 1, 0], ['Small Shield', 0, 1]],
    pace: 6,
    note: 'Extra. Guards the estate gate and the stable doors. NON-COMBAT WAY OUT: obtain permission, or infiltrate around Incitatus’s schedule.' },
  { name: 'Imperial Stable Attendant', category: 'Rome', tier: 0, wild: false,
    attrs: ['d6', 'd6', 'd6', 'd6', 'd6'],
    skills: [['Common Knowledge', 'd6'], ['Healing', 'd4'], ['Notice', 'd6'], ['Performance', 'd6'], ['Riding', 'd6']],
    attacks: [],
    pace: 6,
    note: 'Extra. Grooms, musicians, the poetry reader and the equine massage therapist. Not fighters. They know the horse’s routine and favourite food, and they gossip.' },
  { name: 'Severin’s Private Security', category: 'Rome', tier: 2, wild: false,
    attrs: ['d8', 'd6', 'd6', 'd8', 'd8'],
    skills: [['Athletics', 'd6'], ['Fighting', 'd8'], ['Notice', 'd8'], ['Stealth', 'd6']],
    attacks: [['Cudgel', 'Fighting', '1d8!+1d6!', 'bludgeoning', 5]],
    armor: [['Padded Tunic', 1, 0]],
    pace: 6,
    note: 'Extra. Discreet hired men in plain tunics. Their orders are to follow and report, not to harm. NON-COMBAT WAY OUT: negotiate, distract, or expose their orders in public.' },
  { name: 'Roman Senator', category: 'Rome', tier: 0, wild: false,
    attrs: ['d4', 'd8', 'd8', 'd4', 'd6'],
    skills: [['Academics', 'd8'], ['Common Knowledge', 'd8'], ['Intimidation', 'd6'], ['Notice', 'd6'], ['Persuasion', 'd8']],
    attacks: [],
    pace: 5,
    note: 'Extra. Reconciled with the emperor at Severin’s banquets and anxious to stay that way. Angry in a group. NON-COMBAT WAY OUT: win over the crowd, or invoke imperial protection.' },
  { name: 'Roman Citizen', category: 'Rome', tier: 0, wild: false,
    attrs: ['d6', 'd6', 'd6', 'd6', 'd6'],
    skills: [['Common Knowledge', 'd6'], ['Notice', 'd4'], ['Persuasion', 'd6']],
    attacks: [['Fists', 'Fighting', '1d6!', 'bludgeoning', 5]],
    pace: 6,
    note: 'Extra. Crowds, vendors, bridge laborers, banquet guests and parade-goers. They adore whoever gave them the last spectacle.' },
  { name: 'Roman Priest', category: 'Rome', tier: 0, wild: false,
    attrs: ['d6', 'd8', 'd8', 'd4', 'd6'],
    skills: [['Academics', 'd6'], ['Faith', 'd8'], ['Notice', 'd6'], ['Performance', 'd8'], ['Persuasion', 'd8']],
    attacks: [],
    pace: 6,
    note: 'Extra. An augur with a sense of occasion. On crossing day he may declare the weather an unfavourable omen; omens can be reinterpreted by anyone who sounds confident enough.' },

  { name: 'Goat', category: 'Rome', tier: 0, wild: false,
    attrs: ['d8', 'd4', 'd6', 'd6', 'd6'],
    skills: [['Athletics', 'd6'], ['Fighting', 'd4'], ['Notice', 'd6']],
    attacks: [['Headbutt', 'Fighting', '1d6!', 'bludgeoning', 5]],
    pace: 8,
    note: 'Extra. A perfectly ordinary goat. It eats wax tablets, rope and applications, in that order of preference.' },

  // ---------- Nazareth (Scenario) ----------
  // NPCs for the first-century time-intrusion scenario. Novice-tuned: low
  // Toughness, simple actions. SWADE has no Throwing skill — thrown weapons
  // (the pilum) ride Athletics, per the book. Edges/Hindrances that have no
  // mechanical hook here live in the notes for the DM to adjudicate.
  { name: 'Typical Villager', category: 'Nazareth (Scenario)', tier: 0, wild: false, attrs: ['d6', 'd6', 'd6', 'd6', 'd6'], skills: [['Notice', 'd6'], ['Persuasion', 'd4'], ['Fighting', 'd4']], attacks: [['Simple Knife', 'Fighting', '1d6!+1d4!', 'piercing', 5]], pace: 6, note: 'Extra. Neutral crowd at the village well; turns hostile only if accused or attacked. Most carry no weapon at all.' },
  { name: 'Elder Miriam', category: 'Nazareth (Scenario)', tier: 0, wild: true, attrs: ['d6', 'd8', 'd8', 'd4', 'd6'], skills: [['Notice', 'd8'], ['Persuasion', 'd8'], ['Intimidation', 'd6']], attacks: [], edges: ['Scholar', 'Common Bond'], hindrances: [['Elderly', 'Major'], ['Pacifist', 'Minor']], pace: 5, note: 'Wild Card. Mary’s aunt, fiercely protective. Edges: Strong Willed (+2 vs Tests of Smarts/Spirit). Hindrances: Cautious. Knows every thread of village gossip; treats anyone she suspects of threatening Mary as an enemy.' },
  { name: 'Roman Legionary', category: 'Nazareth (Scenario)', tier: 2, wild: false, attrs: ['d6', 'd4', 'd6', 'd8', 'd8'], skills: [['Fighting', 'd8'], ['Notice', 'd6'], ['Athletics', 'd6']], attacks: [['Gladius', 'Fighting', '1d8!+1d6!', 'slashing', 5], ['Pilum', 'Athletics', '1d8!+1d6!', 'piercing', 60]], armor: [['Lorica Segmentata', 2, 0], ['Large Shield', 0, 2]], pace: 6, note: 'Extra; patrols in fours. Shield also grants −2 to ranged attacks against him (cover). Arrives if the players cause a public disturbance, leave future tech visible, or the mercenaries signal for help.' },
  { name: 'Decanus', category: 'Nazareth (Scenario)', tier: 3, wild: true, attrs: ['d6', 'd4', 'd8', 'd8', 'd8'], skills: [['Fighting', 'd10'], ['Notice', 'd6'], ['Athletics', 'd6'], ['Intimidation', 'd6']], attacks: [['Gladius', 'Fighting', '1d8!+1d6!', 'slashing', 5], ['Pilum', 'Athletics', '1d8!+1d6!', 'piercing', 60]], armor: [['Lorica Segmentata', 2, 0], ['Large Shield', 0, 2]], edges: ['Command', 'Soldier'], hindrances: [['Loyal', 'Minor'], ['Stubborn', 'Minor']], pace: 6, note: 'Wild Card sergeant of the patrol. Edge: Command (+1 to Extras’ recovery from Shaken within 5″). Tries to arrest first — lethal force only if attacked.' },
  { name: 'Lumen', category: 'Nazareth (Scenario)', tier: 2, wild: true, attrs: ['d8', 'd8', 'd8', 'd6', 'd6'], skills: [['Persuasion', 'd8'], ['Notice', 'd8'], ['Fighting', 'd6'], ['Stealth', 'd8']], attacks: [['Hidden Dagger', 'Fighting', '1d6!+1d4!', 'piercing', 5], ['Memory-Fog Sprayer', 'Shooting', '0', '', 48, { save: 'smarts', onSave: 'negate', condition: 'distracted' }]], edges: ['Charismatic', 'Connections'], hindrances: [['Curious', 'Major'], ['Cautious', 'Minor']], pace: 6, note: 'Wild Card. Temporal mercenary face. Edges: Charismatic. Hindrances: Overconfident. Sprayer has 3 charges; fogged victims lose recent memories of who they were just talking to. Chrono-veil cloak: −2 to Notice rolls to spot him when still.' },
  { name: 'Aegis', category: 'Nazareth (Scenario)', tier: 3, wild: true, attrs: ['d8', 'd6', 'd6', 'd8', 'd8'], skills: [['Fighting', 'd8'], ['Notice', 'd6'], ['Shooting', 'd6']], attacks: [['Stun Baton', 'Fighting', '1d8!+1d4!', 'bludgeoning', 5, { save: 'vigor', onSave: 'negate', condition: 'shaken' }], ['Stasis Grenade', 'Athletics', '0', '', 48, { save: 'vigor', onSave: 'negate', condition: 'stunned', aoeShape: 'sphere', aoeHexes: 1 }]], armor: [['Light Future Armor', 1, 0]], edges: ['Soldier', 'Menacing'], hindrances: [['Ruthless', 'Major'], ['Loyal', 'Minor']], pace: 6, note: 'Wild Card. Temporal mercenary muscle. Edges: Brawny. Carries two stasis grenades — once they are gone, they are gone.' },
  { name: 'Support Tech', category: 'Nazareth (Scenario)', tier: 1, wild: false, attrs: ['d6', 'd8', 'd6', 'd4', 'd6'], skills: [['Repair', 'd8'], ['Notice', 'd6'], ['Stealth', 'd6']], attacks: [], pace: 6, note: 'Extra. Runs the stasis projector from a control tablet; the tablet can be smashed outright or hacked with a Repair roll at −2. Flees the moment the fight turns.' },
  { name: 'Mary', category: 'Nazareth (Scenario)', tier: 0, wild: true, attrs: ['d6', 'd6', 'd10', 'd4', 'd6'], skills: [['Faith', 'd8'], ['Notice', 'd6'], ['Persuasion', 'd6'], ['Healing', 'd4']], attacks: [], edges: ['Common Bond'], hindrances: [['Pacifist', 'Minor'], ['Obligation', 'Major']], pace: 6, note: 'Wild Card, no combat training. Edges: Strong Willed. Hindrances: Curious; Code of Honor (faith and family). Days at her family’s house on the village edge or the well; indoors at night. Secrets: a profound private experience she has told almost no one; unsettled that a strange “fog” has kept her from seeing Joseph for over a week; not yet aware of any pregnancy. Careful, honest approaches win her trust — force or crudeness makes her withdraw and call for family.' },
  { name: 'Joseph', category: 'Nazareth (Scenario)', tier: 1, wild: true, attrs: ['d6', 'd6', 'd8', 'd8', 'd8'], skills: [['Repair', 'd8'], ['Notice', 'd6'], ['Fighting', 'd6'], ['Persuasion', 'd4']], attacks: [['Carpenter’s Tools', 'Fighting', '1d8!+1d4!', 'bludgeoning', 5]], edges: ['Brawny', 'Mr. Fix It'], hindrances: [['Obligation', 'Major'], ['Stubborn', 'Minor']], pace: 6, note: 'Wild Card, capable but no warrior. Repair d8 is his carpentry. Edges: Steady Hands. Hindrances: Code of Honor; Loyal. Workshop in the village centre by day; kept from Mary by the memory fog and engineered “urgent” errands. Secrets: vivid unsettling dreams; beginning to suspect something unnatural. Protects Mary above almost anything else — reach him with evidence of the interference.' },
  { name: 'Cat, Small', category: 'Animals', tier: 0, wild: false, attrs: ['d8', 'd4', 'd10', 'd4', 'd6'], skills: [['Athletics', 'd8'], ['Notice', 'd6'], ['Stealth', 'd8']], attacks: [['Bite/Claws', 'Fighting', '1d4!', 'slashing', 5]], traits: [['Size -3', -3]], edges: ['Acrobat'], note: 'Savage Worlds bestiary. An ordinary house cat, the sort that might be a spellcaster\u2019s familiar, a Beast Master\u2019s animal friend, or an alternate form for the shape change power. Low Light Vision: cats ignore penalties for Dim and Dark Illumination. Size -3 (Very Small): cats are typically less than a foot high.', pace: 6, lowLightVision: true },
  { name: 'Raptor (Bird of Prey)', category: 'Animals', tier: 0, wild: false, attrs: ['d8', 'd4', 'd6', 'd4', 'd6'], skills: [['Athletics', 'd8'], ['Fighting', 'd6'], ['Notice', 'd10'], ['Stealth', 'd8']], attacks: [['Bite/Claws', 'Fighting', '1d4!+1d4!', 'slashing', 5]], traits: [['Size -3', -3]], note: 'Savage Worlds bestiary. Eagles, hawks and similar large birds of prey, collectively termed raptors -- not to be confused with the dinosaur variety. Flight: raptors fly at a Pace of 48. Size -3 (Very Small): raptors are lightweight and about two feet tall. Strength d4-2 in the book, floored to d4 here.', pace: 2 },
  { name: 'Mule', category: 'Animals', tier: 1, wild: false, attrs: ['d4', 'd4', 'd6', 'd10', 'd8'], skills: [['Athletics', 'd4'], ['Notice', 'd4']], attacks: [['Kick', 'Fighting', '1d10!', 'bludgeoning', 5]], traits: [['Size +2', 2]], note: 'Savage Worlds bestiary. A cross between a donkey and a horse, usually used to haul heavy goods or pull wagons. Ornery: mules are contrary creatures, and characters must subtract 1 from their Riding rolls when riding them. Size 2: mules are stocky creatures usually weighing under 1,000 lbs.', pace: 6 },
  { name: 'Shark, Great White', category: 'Animals', tier: 4, wild: false, attrs: ['d8', 'd4', 'd6', 'd12', 'd12'], skills: [['Athletics', 'd8'], ['Fighting', 'd10'], ['Notice', 'd12'], ['Stealth', 'd12']], attacks: [['Bite', 'Fighting', '1d12!+4+1d8!', 'piercing', 5]], traits: [['Size +4', 4]], note: 'Savage Worlds bestiary. Great whites run 18 to 25 feet long. Aquatic: Pace 10. Hardy: the creature does not suffer a Wound from being Shaken twice. Size 4 (Large): great whites can grow up to 25 feet in length. Strength d12+4 is baked into the damage.', pace: 6, hardy: true },
  { name: 'Snake, Constrictor', category: 'Animals', tier: 2, wild: false, attrs: ['d4', 'd4', 'd4', 'd8', 'd6'], skills: [['Athletics', 'd6'], ['Fighting', 'd6'], ['Notice', 'd10'], ['Stealth', 'd6']], attacks: [['Bite', 'Fighting', '1d8!', 'piercing', 5], ['Constrict', 'Fighting', '1d8!', 'bludgeoning', 5, { save: 'strength', onSave: 'negate', condition: 'bound' }]], note: 'Savage Worlds bestiary. Pythons, boa constrictors and other snakes over 15 feet long. Rarely deadly to man in the real world because they are not aggressive; in games such snakes might be provoked, drugged, or just plain mean. Constrict: +2 to Athletics and Strength rolls made to grapple.', pace: 4 },
  { name: 'Snake, Venomous', category: 'Animals', tier: 1, wild: false, attrs: ['d8', 'd4', 'd4', 'd4', 'd6'], skills: [['Athletics', 'd6'], ['Fighting', 'd6'], ['Notice', 'd12'], ['Stealth', 'd8']], attacks: [['Bite', 'Fighting', '1d4!+2', 'piercing', 5, { poison: true, poisonMod: -2, poisonEffect: 'incapacitated' }]], traits: [['Size -3', -3]], edges: ['Quick'], note: 'Savage Worlds bestiary. Taipans, cobras and similar medium-sized snakes with extremely deadly poison. Poison: the GM chooses what kind of poison the viper injects. Size -3 (Very Small): most venomous snakes are 4 to 6 feet in length, but only a few inches thick.', pace: 4 },
  { name: 'Giant Worm', category: 'Creatures', tier: 5, wild: false, attrs: ['d6', 'd6', 'd10', 'd12', 'd12'], skills: [['Athletics', 'd6'], ['Fighting', 'd10'], ['Notice', 'd10'], ['Stealth', 'd10']], attacks: [['Bite', 'Fighting', '1d12!+9+1d8!', 'piercing', 5], ['Slam', 'Fighting', '1d12!+9', 'bludgeoning', 5, { aoeShape: 'sphere', aoeHexes: 1 }]], armor: [['Scaly Hide', 4, 0]], traits: [['Size +9', 9]], note: 'Savage Worlds bestiary. Massive worms tunneling beneath the earth to gobble up unsuspecting adventurers, sometimes found in lonesome flatlands. They sense vibrations through the earth, hearing a walking person at about 200 yards. Burrow (20\u2033): giant worms tunnel through the ground, blocked only by solid bedrock. Hardy: the creature does not suffer a Wound from being Shaken twice. Slam: giant worms crush prey beneath their massive bodies -- lay three Small Blast Templates adjacent to one another in a straight line to represent the portion of the creature\u2019s body used to crush; everything within must beat the worm in an opposed Athletics versus Agility roll or take its Strength as damage. Ignore Scale modifiers when making a slam attack. Size 9 (Huge): giant worms are usually over 50 feet long and 10 feet or more in diameter. Strength d12+9 is baked into the damage.', pace: 6, hardy: true },
  { name: 'Mech', category: 'Machines', tier: 4, wild: false, attrs: ['d8', 'd6', 'd6', 'd12', 'd8'], skills: [['Fighting', 'd6'], ['Notice', 'd10'], ['Shooting', 'd8']], attacks: [['Machine Gun', 'Shooting', '2d8!', 'kinetic', 72, { ap: 2 }], ['Flamethrower', 'Shooting', '2d10!', 'fire', 27, { aoeShape: 'cone', aoeSize: 54 }]], armor: [['Plating', 4, 0]], traits: [['Size +4', 4]], edges: ['Alertness'], immune: 'poison', note: 'Savage Worlds bestiary. A 12-foot-tall mechanized sentinel, as found in a hard scifi campaign. This is a light patrol-style platform with reasonable intelligence, a sensor package and high maneuverability; larger mechs outfitted for battle have substantially more armor and more specialized weaponry. Construct: +2 to recover from being Shaken, ignores 1 point of Wound penalties, does not breathe or suffer from disease or poison. Fearless: mechs are immune to Fear and Intimidation, but may be smart enough to react to fear-causing situations anyway. Night Vision: sensor packages ignore penalties for Illumination. Size 4 (Large): the mech stands 15 feet tall. Strength d12+4 in the book.', pace: 10, fearless: true, construct: true },
  { name: 'Dragon', category: 'Creatures', tier: 8, wild: true, attrs: ['d8', 'd8', 'd10', 'd12', 'd12'], skills: [['Athletics', 'd10'], ['Common Knowledge', 'd6'], ['Fighting', 'd10'], ['Intimidation', 'd12'], ['Notice', 'd12'], ['Persuasion', 'd10'], ['Stealth', 'd8']], attacks: [['Bite/Claws', 'Fighting', '1d12!+8+1d8!', 'slashing', 5, { swat: true }], ['Fiery Breath', 'Shooting', '3d6!', 'fire', 27, { aoeShape: 'cone', aoeSize: 54, save: 'agility', onSave: 'half' }], ['Tail Lash', 'Fighting', '1d12!+8+1d4!', 'bludgeoning', 10]], armor: [['Scaly Hide', 4, 0]], traits: [['Size +8', 8]], edges: ['Frenzy (Improved)', 'Level Headed'], note: 'Savage Worlds bestiary. Fire-breathing monsters that bring doom and despair to the villages they ravage. Such creatures should not be fought lightly, as they are more than a match for even a party of experienced adventurers. These beasts are quite intelligent as well, and use all of their advantages when confronted by would-be dragon-slayers. Fear (-2): anyone who sees a mighty dragon must make a Fear check at -2. Flight: dragons have a Flying Pace of 24. Hardy: the creature does not suffer a Wound from being Shaken twice. Swat: dragons ignore up to 4 points of Scale penalties when attacking with their claws. Tail Lash: the creature may make a free attack against up to two foes to its side or rear at no penalty. Size 8 (Huge): dragons are massive creatures, over 40 feet long from nose to tail and weighing over 30,000 pounds. Strength d12+8 is baked into the damage.', pace: 8, hardy: true },
  { name: 'Drake', category: 'Creatures', tier: 6, wild: true, attrs: ['d6', 'd6', 'd10', 'd12', 'd12'], skills: [['Athletics', 'd8'], ['Fighting', 'd10'], ['Intimidation', 'd12'], ['Notice', 'd8'], ['Stealth', 'd6']], attacks: [['Bite/Claws', 'Fighting', '1d12!+6+1d8!', 'slashing', 5], ['Fiery Breath', 'Shooting', '3d6!', 'fire', 27, { aoeShape: 'cone', aoeSize: 54, save: 'agility', onSave: 'half' }], ['Tail Lash', 'Fighting', '1d12!+6+1d4!', 'bludgeoning', 10]], armor: [['Scaly Hide', 4, 0]], traits: [['Size +6', 6]], note: 'Savage Worlds bestiary. Drakes are non-flying dragons with animal intelligence rather than the more human-like sentience of true dragons. They are much more aggressive in direct combat than their distant cousins. Fear: drakes are frightening creatures to behold. Resilient: drakes can take one Wound before they are Incapacitated. Tail Lash: the creature may make a free attack against up to two foes to its side or rear at no penalty. Size 6 (Large): drakes are over 20 feet long from snout to tail. Strength d12+6 is baked into the damage.', pace: 6, resilient: 'resilient' },
  { name: 'Air Elemental', category: 'Creatures', tier: 4, wild: false, attrs: ['d12', 'd6', 'd6', 'd8', 'd6'], skills: [['Athletics', 'd10'], ['Fighting', 'd8'], ['Notice', 'd8'], ['Shooting', 'd6'], ['Stealth', 'd10']], attacks: [['Wind Blast', 'Shooting', '2d4!', 'bludgeoning', 27, { aoeShape: 'cone', aoeSize: 54, save: 'strength', onSave: 'negate', condition: 'prone' }]], note: 'Savage Worlds bestiary. Air elementals manifest as sentient whirlwinds. Elemental: no additional damage from Called Shots, ignores 1 point of Wound penalties, doesn\u2019t breathe, immune to disease and poison. Flight: air elementals fly at Pace 12. Gaseous Form: can maneuver through any non-solid surface, pass through cracks in doors or windows, bubble through water and so on. Invulnerability: immune to non-magical attacks. Wind Blast: air elementals can send directed blasts of air to knock their foes away, choosing one target of a Cone Template and using their Shooting skill for the roll. Those affected make a Strength roll at -2 if the elemental gets a raise or are hurled 2d6 away; anyone who strikes a hard object such as a wall takes 2d4 non-lethal damage.', pace: 6, construct: true, invulnerable: true, vulnerable: 'force' },
  { name: 'Water Elemental', category: 'Creatures', tier: 4, wild: false, attrs: ['d8', 'd6', 'd6', 'd10', 'd10'], skills: [['Athletics', 'd6'], ['Fighting', 'd8'], ['Notice', 'd6'], ['Shooting', 'd8'], ['Stealth', 'd8']], attacks: [['Slam', 'Fighting', '1d10!+1d6!', 'bludgeoning', 5], ['Waterspout', 'Shooting', '2d6!', 'bludgeoning', 27, { aoeShape: 'cone', aoeSize: 54, save: 'agility', onSave: 'negate' }]], immune: 'water', note: 'Savage Worlds bestiary. Frothing, man-shaped beings of water. Aquatic: Pace 12. Elemental: no additional damage from Called Shots, ignores 1 point of Wound penalties, doesn\u2019t breathe, immune to disease and poison. Immunity: immune to water-based attacks. Seep: can squeeze through any porous gap as if it were Difficult Ground. Slam does non-lethal damage. Waterspout: can project a torrent of water using the Cone Template and their Shooting skill; those within take 2d6 non-lethal damage, and this may be Evaded.', pace: 6, construct: true },
  { name: 'Ancient Vampire', category: 'Undead & Horrors', tier: 7, wild: true, attrs: ['d8', 'd10', 'd10', 'd12', 'd12'], skills: [['Athletics', 'd10'], ['Common Knowledge', 'd10'], ['Fighting', 'd10'], ['Intimidation', 'd12'], ['Notice', 'd8'], ['Persuasion', 'd12'], ['Shooting', 'd8'], ['Stealth', 'd10']], attacks: [['Bite/Claws', 'Fighting', '1d12!+3+1d4!', 'piercing', 5]], edges: ['Frenzy (Improved)', 'Level Headed'], note: 'Savage Worlds bestiary. A vampire somewhat below the legendary Dracula, but far above those bloodsuckers fresh from the grave. The abilities listed here are standard; a GM may want to add Edges befitting the vampire\u2019s previous lifestyle. Change Form: as an action, a vampire can change into a wolf or bat with a Smarts roll at -2; changing back into humanoid form requires a Smarts roll. Charm: vampires can use the puppet power on those attracted to them using their Smarts as their arcane skill. They can cast and maintain the power indefinitely, but may only affect one target at a time. Children of the Night: ancient vampires have the ability to summon and control wolves or rats, requiring an action and a Smarts roll at -2; 1d6 wolves or 1d6 swarms of rats come from the surrounding wilds in 1d6+2 rounds. Invulnerability: can only be slain by sunlight or a stake through the heart. Mist: ancient vampires can turn into mist, which requires an action and a Smarts roll at -2. Sire: anyone slain has a 50% chance of rising as a vampire in 1d4 days. Undead: +2 Toughness, +2 to recover from being Shaken, no additional damage from Called Shots, ignores 1 point of Wound penalties, doesn\u2019t breathe, immune to disease and poison. Weaknesses: holy symbol, holy water, invitation only, a stake through the heart, and sunlight for 2d4 a round. Strength d12+3 is baked into the damage.', pace: 6, undead: true, invulnerable: true, vulnerable: 'radiant' },

  // ---------- Spice Coast: a VOC port, c. 1720 ----------
  //
  // A whole scenario's cast: the Dutch East India Company retourschip
  // *Gouden Reiger* and her crew, the pirate brigantine *Widow's Fancy* and
  // hers, and the port they are both tied up in — somewhere on the straits
  // between Malacca and the Spice Islands.
  //
  // Pitched at six Novices with one Advance each. The rule of thumb behind
  // every number below: an Extra here is a fair fight for one hero, so a
  // group of 6-8 is a real fight for the party, and a Wild Card is a fight
  // for the whole table with a handful of Extras at their back. Nothing in
  // this set is out of a starting party's reach on its own.
  //
  // Firearms are flintlocks. Every one of them takes an action to reload
  // (two for a musket), which is the whole tactical shape of a fight in this
  // era: one volley, then steel. Powder misfires on a Critical Failure and
  // will not fire at all in heavy rain without a covered lock.

  // --- The Dutch trading vessel and her people ---
  { name: 'East Indiaman', category: 'Spice Coast (Scenario)', tier: 4, wild: false, attrs: ['d4', 'd4', 'd4', 'd12', 'd12'], skills: [['Boating', 'd8']], attacks: [['Broadside', 'Shooting', '3d10!', 'kinetic', 600, { heavy: true, aoeShape: 'sphere', aoeHexes: 1 }], ['Swivel Gun', 'Shooting', '3d6!', 'kinetic', 300, { heavy: true, aoeShape: 'sphere', aoeHexes: 1 }]], armor: [['Oak Hull', 6, 0]], pace: 6, immune: 'poison', note: 'The VOC retourschip Gouden Reiger, 160 feet of oak, tied up at the Company wharf and three-quarters laden with pepper, nutmeg and mace. Size 14. Handling -2, Top Speed 18, Crew 1+90 (about 40 aboard while in port; the rest are ashore in the taverns). Vehicle: no Wound penalties. Heavy Armor: at Gargantuan size only a Heavy Weapon touches her — the cannon, a swivel gun, a powder charge under the waterline. Muskets and cutlasses do nothing to a hull at all, which is why boarding her is the only plan. She carries 28 guns but only the shore-side battery can be brought to bear at the quay, and running them out takes a full round with a gun crew of four. The cargo, not the ship, is what everyone in this scenario actually wants: the manifest is in the Senior Merchant’s cabin and the strongbox under his bunk.', vehicle: { kind: 'watercraft', size: 14, handling: -2, topSpeed: 18, toughness: 20, armor: 6, crew: 1, passengers: 90, features: ['Heavy Armor'] } },
  { name: 'VOC Deckhand', category: 'Spice Coast (Scenario)', tier: 0, wild: false, attrs: ['d6', 'd6', 'd6', 'd6', 'd6'], skills: [['Athletics', 'd6'], ['Boating', 'd6'], ['Fighting', 'd4'], ['Notice', 'd6'], ['Repair', 'd4']], attacks: [['Marlinspike', 'Fighting', '1d6!+1d4!', 'piercing', 5]], note: 'A Company sailor: underpaid, overworked, and on a contract he cannot break. Not a soldier and knows it. Deckhands fight only when cornered or ordered to by an officer they fear more than the enemy, and they surrender the moment an officer goes down. Six of them are a nuisance; six of them with the Boatswain shouting are a fight. Any of them can be talked to — they have every reason to resent the Company.' },
  { name: 'VOC Carpenter', category: 'Spice Coast (Scenario)', tier: 1, wild: false, attrs: ['d6', 'd8', 'd6', 'd8', 'd8'], skills: [['Athletics', 'd6'], ['Boating', 'd6'], ['Fighting', 'd6'], ['Notice', 'd8'], ['Repair', 'd10']], attacks: [['Hatchet', 'Fighting', '1d8!+1d6!', 'slashing', 5]], edges: ['Mr. Fix It'], note: 'The ship’s carpenter, and the only man aboard who can stop her sinking. He knows every plank, every void and every place a person could hide in the hold, which makes him worth more to the party as a conversation than as a corpse. Plugs a shot hole in 1d4 rounds with a Repair roll; the ship takes a Wound per round until he does.' },
  { name: 'VOC Surgeon', category: 'Spice Coast (Scenario)', tier: 1, wild: false, attrs: ['d6', 'd8', 'd6', 'd6', 'd6'], skills: [['Academics', 'd6'], ['Common Knowledge', 'd8'], ['Fighting', 'd4'], ['Healing', 'd8'], ['Notice', 'd8']], attacks: [['Bone Saw', 'Fighting', '1d6!+1d4!', 'slashing', 5]], edges: ['Healer'], gear: [['Surgeon’s Chest', 'saws, probes, a bottle of brandy for the patient and one for himself']], note: 'Barber-surgeon, half-drunk by afternoon, and the only Healing die on either ship worth rolling. He will treat anyone who is bleeding on his deck regardless of flag — a useful thing for the party to discover, and a reason for both crews to leave him standing.' },
  { name: 'VOC Clerk', category: 'Spice Coast (Scenario)', tier: 0, wild: false, attrs: ['d6', 'd8', 'd4', 'd4', 'd6'], skills: [['Academics', 'd8'], ['Common Knowledge', 'd8'], ['Notice', 'd6'], ['Persuasion', 'd6'], ['Research', 'd8']], attacks: [['Penknife', 'Fighting', '1d4!+1d4!', 'piercing', 5]], note: 'An assistent three years into a five-year contract, keeping the ledgers the Company lives and dies by. No fighter at all — he throws his hands up on the first round. He knows exactly what is in the hold, what is NOT in the hold that the manifest says is, and who has been paid to keep the difference quiet. The single best source of information in the scenario, and he will trade it for passage home.' },
  { name: 'VOC Musketeer', category: 'Spice Coast (Scenario)', tier: 1, wild: false, attrs: ['d6', 'd6', 'd6', 'd6', 'd8'], skills: [['Athletics', 'd6'], ['Fighting', 'd6'], ['Intimidation', 'd6'], ['Notice', 'd6'], ['Shooting', 'd6']], attacks: [['Musket', 'Shooting', '2d8!', 'kinetic', 120, { ap: 1 }], ['Hanger', 'Fighting', '1d6!+1d6!', 'slashing', 5]], edges: ['Soldier'], gear: [['Powder Horn & Shot', 'Twelve charges — a musket is useless without it']], note: 'Company soldiers shipped out from the Netherlands, standing guard over the cargo. They fire one volley on command, then draw hangers — reloading a musket takes two actions and nobody in a boarding action ever gets them. Fight in fours under a Sergeant; without one they break after two of them go down.' },
  { name: 'VOC Gunner', category: 'Spice Coast (Scenario)', tier: 2, wild: false, attrs: ['d6', 'd6', 'd6', 'd8', 'd8'], skills: [['Athletics', 'd6'], ['Boating', 'd6'], ['Fighting', 'd6'], ['Notice', 'd6'], ['Repair', 'd6'], ['Shooting', 'd8']], attacks: [['Swivel Gun', 'Shooting', '3d6!', 'kinetic', 300, { heavy: true, aoeShape: 'sphere', aoeHexes: 1 }], ['Boarding Axe', 'Fighting', '1d8!+1d6!', 'slashing', 5]], gear: [['Linstock & Rammer', 'A swivel gun is a two-minute job to reload']], note: 'The konstabel and his mates work the rail guns. A swivel loaded with langrage — scrap iron and nails — is the deadliest thing on the quay: a Small Blast Template that will drop three Novices at once. It takes two full rounds to reload, so the party has a window; spiking it with a nail through the touchhole ends it permanently. Gunners fight hard, because they are standing on the powder.' },
  { name: 'VOC Marine Sergeant', category: 'Spice Coast (Scenario)', tier: 2, wild: false, attrs: ['d6', 'd6', 'd8', 'd8', 'd8'], skills: [['Athletics', 'd6'], ['Battle', 'd6'], ['Fighting', 'd8'], ['Intimidation', 'd8'], ['Notice', 'd6'], ['Shooting', 'd8']], attacks: [['Musket', 'Shooting', '2d8!', 'kinetic', 120, { ap: 1 }], ['Bayonet', 'Fighting', '1d8!+1d6!', 'piercing', 5]], armor: [['Buff Coat', 1, 0]], edges: ['Soldier', 'Command'], gear: [['Powder Horn & Shot', 'Twelve charges'], ['Sergeant’s Whistle', 'Carries over a gun deck']], note: 'The man who holds the Musketeers together. Command: every Extra within 5″ rerolls failed Spirit rolls to recover from Shaken. Drop him and the whole squad becomes ordinary frightened men within a round — which is the intended solution, and worth telling the players by showing them: he is the one shouting.' },
  { name: 'VOC Boatswain', category: 'Spice Coast (Scenario)', tier: 2, wild: false, attrs: ['d6', 'd6', 'd8', 'd10', 'd8'], skills: [['Athletics', 'd8'], ['Boating', 'd8'], ['Fighting', 'd8'], ['Intimidation', 'd10'], ['Notice', 'd6'], ['Repair', 'd6']], attacks: [['Knotted Rope', 'Fighting', '1d10!+1d4!', 'bludgeoning', 5], ['Cutlass', 'Fighting', '1d10!+1d6!', 'slashing', 5]], edges: ['Menacing', 'Brawny'], note: 'The bootsman runs the deck by fear, and is the reason the Deckhands stand at all. A brute rather than a duellist. He can be bought — he has served eleven years for wages a pirate quartermaster would laugh at, and he knows it.' },
  { name: 'VOC Senior Merchant', category: 'Spice Coast (Scenario)', tier: 3, wild: true, attrs: ['d6', 'd10', 'd8', 'd6', 'd6'], skills: [['Academics', 'd8'], ['Common Knowledge', 'd10'], ['Fighting', 'd6'], ['Gambling', 'd6'], ['Intimidation', 'd8'], ['Notice', 'd8'], ['Persuasion', 'd10'], ['Shooting', 'd6']], attacks: [['Rapier', 'Fighting', '1d6!+1d4!', 'piercing', 5], ['Pocket Pistol', 'Shooting', '2d6!+1', 'kinetic', 30]], armor: [['Rapier Guard', 0, 1]], edges: ['Aristocrat', 'Command', 'Connections'], hindrances: [['Greedy', 'Major']], note: 'Wild Card. The opperkoopman: not the captain, and yet the ranking authority aboard — on a Company ship the cargo outranks the sailing of it, and he owns the cargo’s paperwork. Fat, clever, and quietly running a private trade on the side that would hang him if Batavia ever proved it. That secret is the lever the whole scenario turns on. He fights only when cornered, badly, and surrenders early and gracefully while calculating what surrender is worth.' },
  { name: 'VOC Captain', category: 'Spice Coast (Scenario)', tier: 4, wild: true, attrs: ['d8', 'd8', 'd8', 'd8', 'd8'], skills: [['Athletics', 'd6'], ['Battle', 'd8'], ['Boating', 'd10'], ['Common Knowledge', 'd8'], ['Fighting', 'd8'], ['Intimidation', 'd8'], ['Notice', 'd8'], ['Persuasion', 'd6'], ['Shooting', 'd8']], attacks: [['Sabre', 'Fighting', '1d8!+1d6!', 'slashing', 5], ['Brace of Pistols', 'Shooting', '2d6!+1', 'kinetic', 60]], armor: [['Buff Coat', 1, 0]], edges: ['Command', 'Level Headed', 'Steady Hands'], hindrances: [['Loyal', 'Minor']], note: 'Wild Card. The schipper — thirty years at sea, sails the ship and commands her in a fight, and takes his orders from a merchant half his age who has never reefed a topsail. Level Headed: draws two Action Cards and keeps the best. A dangerous, competent, fundamentally decent opponent; he will accept a parley and honour it, and he will not fire on a boat with women in it. If the party gives him a reason to believe the Senior Merchant is a thief, he will stand aside and let them prove it.' },

  // --- The pirate ship and her people ---
  { name: 'Pirate Brigantine', category: 'Spice Coast (Scenario)', tier: 3, wild: false, attrs: ['d6', 'd4', 'd4', 'd12', 'd10'], skills: [['Boating', 'd10']], attacks: [['Broadside', 'Shooting', '3d6!', 'kinetic', 450, { heavy: true, aoeShape: 'sphere', aoeHexes: 1 }], ['Bow Chaser', 'Shooting', '3d6!', 'kinetic', 300, { heavy: true }]], armor: [['Oak Hull', 4, 0]], pace: 8, immune: 'poison', note: 'The Widow’s Fancy, tied up four berths down from the Indiaman under forged Danish papers and a false name painted over the old one. Size 10. Handling 0, Top Speed 26, Crew 1+80. Vehicle: no Wound penalties. Huge rather than Gargantuan, so unlike the Indiaman she has no Heavy Armor and ordinary weapons can chew at her — slowly. Half the tonnage of the Indiaman and a third again her speed — she is built to catch and to run, carries 12 light guns, and could not survive a broadside from a warship. The hold is nearly empty, which is the tell: no honest trader sits at a wharf riding that high in the water.', vehicle: { kind: 'watercraft', size: 10, handling: 0, topSpeed: 26, toughness: 16, armor: 4, crew: 1, passengers: 80 } },
  { name: 'Pirate Swabbie', category: 'Spice Coast (Scenario)', tier: 0, wild: false, attrs: ['d6', 'd6', 'd6', 'd6', 'd6'], skills: [['Athletics', 'd6'], ['Boating', 'd6'], ['Fighting', 'd6'], ['Notice', 'd4'], ['Stealth', 'd6']], attacks: [['Belaying Pin', 'Fighting', '1d6!+1d4!', 'bludgeoning', 5], ['Knife', 'Fighting', '1d6!+1d4!', 'piercing', 5]], note: 'The bottom of the pirate roster: a merchant sailor who signed the articles six months ago because the alternative was the Company’s wages. Braver than a VOC deckhand and no more skilled. Fights in a mob and runs as one — once half a group of them is down, the rest go over the side.' },
  { name: 'Powder Monkey', category: 'Spice Coast (Scenario)', tier: 0, wild: false, attrs: ['d10', 'd6', 'd6', 'd4', 'd6'], skills: [['Athletics', 'd8'], ['Boating', 'd6'], ['Fighting', 'd4'], ['Notice', 'd8'], ['Stealth', 'd10'], ['Thievery', 'd6']], attacks: [['Knife', 'Fighting', '1d4!+1d4!', 'piercing', 5]], hindrances: [['Young', 'Major'], ['Small', 'Major']], note: 'Eleven years old, barefoot, carries cartridges from the magazine to the guns at a dead run. Not a combatant and should never be played as one — he is here so that somebody at the table has to decide what to do about him. He can go anywhere on either ship without being questioned, hears everything, and will talk to anyone who is kind to him. If a fight starts he hides, and where he hides is worth knowing: the magazine.' },
  { name: 'Pirate Cutthroat', category: 'Spice Coast (Scenario)', tier: 1, wild: false, attrs: ['d8', 'd6', 'd6', 'd6', 'd6'], skills: [['Athletics', 'd6'], ['Boating', 'd6'], ['Fighting', 'd6'], ['Intimidation', 'd6'], ['Notice', 'd6'], ['Shooting', 'd6'], ['Stealth', 'd6']], attacks: [['Cutlass', 'Fighting', '1d6!+1d6!', 'slashing', 5], ['Flintlock Pistol', 'Shooting', '2d6!+1', 'kinetic', 60]], hindrances: [['Bloodthirsty', 'Major']], note: 'The standard pirate: one pistol, one cutlass, no armour and no intention of dying for a cargo. They fire the pistol on the first round and never reload it in a fight. The workhorse Extra of this scenario — six of them is an even fight for six Novices, eight is a hard one.' },
  { name: 'Pirate Boarder', category: 'Spice Coast (Scenario)', tier: 2, wild: false, attrs: ['d8', 'd6', 'd6', 'd8', 'd8'], skills: [['Athletics', 'd8'], ['Boating', 'd6'], ['Fighting', 'd8'], ['Intimidation', 'd8'], ['Notice', 'd6'], ['Stealth', 'd6']], attacks: [['Boarding Axe', 'Fighting', '1d8!+1d6!', 'slashing', 5], ['Grapnel Line', 'Athletics', '0', 'kinetic', 30]], edges: ['First Strike'], note: 'The men who go over the rail first, and the reason boarding actions are short. First Strike: a free attack against one foe who moves into their reach. They come in on grapnel lines from the rigging — an Athletics roll to swing across, and they land already swinging. Best used two or three at a time, arriving a round after the fight has already started somewhere else.' },
  { name: 'Pirate Topman', category: 'Spice Coast (Scenario)', tier: 2, wild: false, attrs: ['d8', 'd6', 'd6', 'd6', 'd6'], skills: [['Athletics', 'd10'], ['Boating', 'd8'], ['Fighting', 'd6'], ['Notice', 'd8'], ['Shooting', 'd10'], ['Stealth', 'd8']], attacks: [['Musket', 'Shooting', '2d8!', 'kinetic', 120, { ap: 1 }], ['Knife', 'Fighting', '1d6!+1d4!', 'piercing', 5]], edges: ['Marksman'], gear: [['Powder Horn & Shot', 'Twelve charges'], ['Rigging Knife', 'For lines, and for anyone climbing after him']], note: 'Shoots from the fighting top, forty feet up. Marksman: may forgo movement to gain +1 to a Shooting roll. Treat the top as Medium Cover (-2 to hit him) and remember he is up a rope — anyone who wants him has to climb, or bring him down another way. One topman changes how the party crosses an open deck; three make the deck impassable.' },
  { name: 'Pirate Gunner', category: 'Spice Coast (Scenario)', tier: 2, wild: false, attrs: ['d6', 'd6', 'd8', 'd8', 'd8'], skills: [['Athletics', 'd6'], ['Boating', 'd6'], ['Fighting', 'd6'], ['Notice', 'd6'], ['Repair', 'd6'], ['Shooting', 'd8']], attacks: [['Blunderbuss', 'Shooting', '2d6!', 'kinetic', 27, { aoeShape: 'cone', aoeSize: 54 }], ['Boarding Axe', 'Fighting', '1d8!+1d6!', 'slashing', 5]], gear: [['Linstock & Rammer', 'A blunderbuss reloads slowly and a cannon slower']], note: 'A blunderbuss is a Cone Template of scrap and no roll to dodge worth the name — everyone caught in it takes 2d6 unless they Evade. It fires once. After that he is a man with an axe and an empty gun, and every player at the table will have learned to rush him. That trade is the point of the weapon.' },
  { name: 'Pirate Cook', category: 'Spice Coast (Scenario)', tier: 1, wild: false, attrs: ['d6', 'd8', 'd8', 'd8', 'd8'], skills: [['Common Knowledge', 'd8'], ['Fighting', 'd6'], ['Healing', 'd6'], ['Notice', 'd8'], ['Persuasion', 'd8'], ['Taunt', 'd8']], attacks: [['Cleaver', 'Fighting', '1d8!+1d4!', 'slashing', 5]], hindrances: [['Slow', 'Major']], note: 'Lost a leg at the Cape and cooks for a share. Slow: Pace 4, and he runs at d4. Every pirate aboard trusts him and half of them owe him money, which makes him the crew’s real memory: he knows who signed the articles, who broke them, and where the captain buries a grudge. Talk to him before you fight anybody.' },
  { name: 'Pirate Bosun', category: 'Spice Coast (Scenario)', tier: 3, wild: false, attrs: ['d8', 'd6', 'd8', 'd10', 'd8'], skills: [['Athletics', 'd8'], ['Boating', 'd8'], ['Fighting', 'd8'], ['Intimidation', 'd10'], ['Notice', 'd6'], ['Shooting', 'd6']], attacks: [['Cutlass', 'Fighting', '1d10!+1d6!', 'slashing', 5], ['Flintlock Pistol', 'Shooting', '2d6!+1', 'kinetic', 60]], edges: ['Menacing', 'Brawny'], note: 'The toughest Extra on the pirate side and the one who leads a boarding party when the officers are elsewhere. Menacing: +2 to Intimidation. Pairs naturally with four or five Cutthroats — he is what turns a mob into a threat, and killing him first is the correct read.' },
  { name: 'Pirate Quartermaster', category: 'Spice Coast (Scenario)', tier: 3, wild: true, attrs: ['d8', 'd8', 'd8', 'd8', 'd8'], skills: [['Athletics', 'd8'], ['Boating', 'd8'], ['Common Knowledge', 'd8'], ['Fighting', 'd10'], ['Gambling', 'd8'], ['Intimidation', 'd8'], ['Notice', 'd8'], ['Persuasion', 'd8'], ['Shooting', 'd8']], attacks: [['Cutlass', 'Fighting', '1d8!+1d6!', 'slashing', 5], ['Twin Pistols', 'Shooting', '2d6!+1', 'kinetic', 60]], edges: ['Two-Fisted', 'Level Headed'], hindrances: [['Greedy', 'Minor'], ['Stubborn', 'Minor']], note: 'Wild Card. Elected by the crew, not appointed by the captain, and on a pirate ship that makes him the counterweight to him: he holds the articles, divides the plunder, and can call a vote. Two-Fisted: fires both pistols in a round at no multi-action penalty. Level Headed: two Action Cards, keeps the best. The right opponent for a duel, and the right person to bargain with when the party wants the captain gone — he stands to be elected next.' },
  { name: 'Pirate Captain', category: 'Spice Coast (Scenario)', tier: 5, wild: true, attrs: ['d10', 'd8', 'd10', 'd8', 'd10'], skills: [['Athletics', 'd8'], ['Battle', 'd8'], ['Boating', 'd10'], ['Common Knowledge', 'd8'], ['Fighting', 'd12'], ['Intimidation', 'd10'], ['Notice', 'd8'], ['Persuasion', 'd8'], ['Shooting', 'd10'], ['Taunt', 'd8']], attacks: [['Sabre', 'Fighting', '1d8!+1d6!', 'slashing', 5], ['Brace of Four Pistols', 'Shooting', '2d6!+1', 'kinetic', 60], ['Grenado', 'Athletics', '3d6!', 'fire', 30, { aoeShape: 'sphere', aoeHexes: 1 }]], armor: [['Buff Coat', 1, 0]], edges: ['Command', 'Level Headed', 'Frenzy', 'Menacing'], hindrances: [['Ruthless', 'Major']], note: 'Wild Card, and the boss of the scenario. Fighting d12 with Frenzy — two Fighting attacks a round at -2 — makes him a genuine threat to any single hero, which is why he should never be fought one at a time. Level Headed: two Action Cards. Command: Extras nearby reroll to recover from Shaken. Four loaded pistols slung on a ribbon across his chest, fired one after another before he ever draws steel, and a grenado in the coat for when the odds go bad. Run him with four Cutthroats and the Bosun and six Novices with an Advance apiece will have the fight of their lives and probably win. Run him alone and he will still take two of them down before he goes.' },
  { name: 'Sea Witch', category: 'Spice Coast (Scenario)', tier: 3, wild: true, attrs: ['d6', 'd8', 'd10', 'd6', 'd8'], skills: [['Boating', 'd6'], ['Common Knowledge', 'd8'], ['Fighting', 'd6'], ['Intimidation', 'd8'], ['Notice', 'd8'], ['Occult', 'd10'], ['Persuasion', 'd6'], ['Spellcasting', 'd10']], attacks: [['Bolt', 'Shooting', '2d6!', 'energy', 288], ['Evil Eye', 'Shooting', '0', 'energy', 60, { save: 'spirit', onSave: 'negate', condition: 'frightened' }], ['Knife', 'Fighting', '1d6!+1d4!', 'piercing', 5]], edges: ['Menacing', 'Strong Willed'], hindrances: [['Vengeful', 'Major'], ['Curious', 'Minor']], note: 'Wild Card, and entirely optional — leave her out for a straight historical game. Arcane Background (Magic), 15 Power Points: bolt, and the evil eye (Spirit or be Frightened while she is in sight). The crew believe she keeps the wind in a knotted cord and will not sail without her, which makes her worth more to the captain than any three fighters. Whether any of it is real is the GM’s call and a good one to leave unanswered.' },

  // --- The port itself ---
  { name: 'Dockhand', category: 'Spice Coast (Scenario)', tier: 0, wild: false, attrs: ['d6', 'd6', 'd6', 'd8', 'd8'], skills: [['Athletics', 'd8'], ['Common Knowledge', 'd6'], ['Fighting', 'd6'], ['Notice', 'd6'], ['Repair', 'd4']], attacks: [['Cargo Hook', 'Fighting', '1d8!+1d4!', 'piercing', 5]], note: 'Works the wharf for a daily wage, hauling pepper sacks and nutmeg casks up the gangplank. Strong, tired, and not interested in anybody’s war. Will not fight for either ship, will absolutely fight over a wage or an insult, and can be hired for almost nothing — twenty of them on a quay is a crowd nobody can push through.' },
  { name: 'Godown Watchman', category: 'Spice Coast (Scenario)', tier: 1, wild: false, attrs: ['d6', 'd6', 'd6', 'd6', 'd6'], skills: [['Fighting', 'd6'], ['Intimidation', 'd6'], ['Notice', 'd8'], ['Stealth', 'd6'], ['Survival', 'd4']], attacks: [['Spear', 'Fighting', '1d6!+1d6!', 'piercing', 10]], gear: [['Horn Lantern', 'lights a 4″ radius; a thrown lantern starts a warehouse fire']], note: 'Guards the godowns — the warehouses along the quay where the spice sits between ship and ship. Walks a fixed round with a lantern that announces him from a hundred yards, which is exactly how the party should get past him. Blows a whistle rather than fighting: 1d4 more watchmen and, in three rounds, the Harbormaster’s men.' },
  { name: 'Harbor Pilot', category: 'Spice Coast (Scenario)', tier: 1, wild: false, attrs: ['d6', 'd8', 'd6', 'd6', 'd6'], skills: [['Boating', 'd10'], ['Common Knowledge', 'd8'], ['Fighting', 'd4'], ['Notice', 'd8'], ['Persuasion', 'd6'], ['Survival', 'd6']], attacks: [['Knife', 'Fighting', '1d6!+1d4!', 'piercing', 5]], gear: [['Charts of the Roads', 'Every sandbar and channel from memory']], note: 'The one person who can take a deep-draught ship out through the reef and the sandbars in the dark. Neither ship leaves this port without him or somebody like him — which makes him the quietest possible way for the party to stop a departure, or to arrange one. Knows every channel, every tide, and every skipper who has ever tried to slip out without paying him.' },
  { name: 'Customs Inspector', category: 'Spice Coast (Scenario)', tier: 1, wild: false, attrs: ['d6', 'd8', 'd6', 'd6', 'd6'], skills: [['Academics', 'd6'], ['Common Knowledge', 'd8'], ['Fighting', 'd6'], ['Notice', 'd8'], ['Persuasion', 'd8'], ['Shooting', 'd6'], ['Thievery', 'd6']], attacks: [['Small Sword', 'Fighting', '1d6!+1d4!', 'piercing', 5], ['Pocket Pistol', 'Shooting', '2d6!+1', 'kinetic', 30]], hindrances: [['Greedy', 'Major']], note: 'Company man with a seal, a ledger, and a price. He has already been paid by somebody in this scenario — decide who before play, because it changes everything: the pirates’ forged papers passed inspection for a reason. Threatening him is a mistake; buying him is easy and cheap, and he stays bought only until a better offer.' },
  { name: 'Smuggler', category: 'Spice Coast (Scenario)', tier: 1, wild: false, attrs: ['d8', 'd8', 'd6', 'd6', 'd6'], skills: [['Athletics', 'd6'], ['Boating', 'd8'], ['Common Knowledge', 'd8'], ['Fighting', 'd6'], ['Notice', 'd8'], ['Persuasion', 'd6'], ['Stealth', 'd8'], ['Thievery', 'd8']], attacks: [['Knife', 'Fighting', '1d6!+1d4!', 'piercing', 5], ['Flintlock Pistol', 'Shooting', '2d6!+1', 'kinetic', 60]], edges: ['Streetwise', 'Thief'], note: 'Moves nutmeg past the Company monopoly in a small boat at night — the VOC hangs people for exactly this, which is why he is careful and why he is useful. Knows a way onto both ships that is not the gangplank, and will sell it. Every port in the straits has a dozen of him.' },
  { name: 'Press-Gang Bruiser', category: 'Spice Coast (Scenario)', tier: 2, wild: false, attrs: ['d6', 'd6', 'd6', 'd10', 'd8'], skills: [['Athletics', 'd8'], ['Fighting', 'd8'], ['Intimidation', 'd8'], ['Notice', 'd6'], ['Stealth', 'd6']], attacks: [['Cudgel', 'Fighting', '1d10!+1d4!', 'bludgeoning', 5], ['Weighted Net', 'Athletics', '0', 'kinetic', 15, { save: 'agility', onSave: 'negate', condition: 'entangled' }]], note: 'Crews are always short and the taverns are always full. They work in threes: net first, then cudgels, and they are trying to take a body ALIVE and aboard rather than kill it — a rare fight where the party being knocked out is the interesting outcome rather than the failure. A hero who wakes up at sea has a whole different adventure. Net: Agility roll or Entangled.' },
  { name: 'Tavern Brawler', category: 'Spice Coast (Scenario)', tier: 1, wild: false, attrs: ['d6', 'd4', 'd8', 'd10', 'd8'], skills: [['Athletics', 'd6'], ['Fighting', 'd6'], ['Intimidation', 'd8'], ['Notice', 'd4'], ['Taunt', 'd6']], attacks: [['Fists', 'Fighting', '1d10!', 'bludgeoning', 5], ['Broken Bottle', 'Fighting', '1d10!+1d4!', 'slashing', 5]], edges: ['Brawler'], note: 'Off-duty sailors of six nations drinking arrack in the same room, and the argument is never really about what it is about. Fists do non-lethal damage; the bottle does not. A tavern brawl is the best possible opening scene here — it puts both crews in the same place, lets the party pick a side before they know what the sides are, and nobody has to die.' },
  { name: 'Spice Merchant', category: 'Spice Coast (Scenario)', tier: 1, wild: false, attrs: ['d6', 'd10', 'd6', 'd6', 'd6'], skills: [['Academics', 'd6'], ['Common Knowledge', 'd10'], ['Gambling', 'd8'], ['Language', 'd8'], ['Notice', 'd8'], ['Persuasion', 'd10']], attacks: [['Dagger', 'Fighting', '1d6!+1d4!', 'piercing', 5]], note: 'Buys and sells in four languages and has never once been in a fight. Knows to the guilder what the Indiaman’s hold is worth, which cargo is going missing, and who has been asking. He will happily inform on all of it to anyone who might raise the price of pepper, and would rather the party did not mention where they heard it.' },
  { name: 'Harbormaster', category: 'Spice Coast (Scenario)', tier: 3, wild: true, attrs: ['d6', 'd8', 'd8', 'd6', 'd8'], skills: [['Battle', 'd6'], ['Boating', 'd8'], ['Common Knowledge', 'd10'], ['Fighting', 'd8'], ['Intimidation', 'd8'], ['Notice', 'd8'], ['Persuasion', 'd10'], ['Shooting', 'd8']], attacks: [['Sabre', 'Fighting', '1d6!+1d6!', 'slashing', 5], ['Flintlock Pistol', 'Shooting', '2d6!+1', 'kinetic', 60]], edges: ['Aristocrat', 'Connections'], hindrances: [['Greedy', 'Major'], ['Cautious', 'Minor']], note: 'Wild Card. Runs the port on the Company’s authority and his own arrangements, with a dozen armed men (use Godown Watchmen and Musketeers) and the power to impound any hull at the quay. Knows perfectly well that the brigantine four berths down is not Danish. He has not acted on it because someone is paying him not to, and because a pirate crew ashore spends money. The party can hand him a reason to act — or find out what his silence costs.' },
  { name: 'Perahu Trader', category: 'Spice Coast (Scenario)', tier: 3, wild: true, attrs: ['d8', 'd8', 'd8', 'd8', 'd8'], skills: [['Athletics', 'd8'], ['Boating', 'd12'], ['Common Knowledge', 'd8'], ['Fighting', 'd8'], ['Language', 'd8'], ['Notice', 'd10'], ['Persuasion', 'd8'], ['Survival', 'd8']], attacks: [['Kris', 'Fighting', '1d8!+1d6!', 'piercing', 5], ['Boarding Spear', 'Fighting', '1d8!+1d6!', 'piercing', 10]], edges: ['Ace', 'Alertness'], hindrances: [['Loyal', 'Minor'], ['Curious', 'Minor']], note: 'Wild Card. Master of a swift local trading prau and a far better sailor than anyone off either European ship — these waters were being navigated for centuries before the Company arrived, and she is the reason the Company can trade here at all. Ace: +2 to Boating and may soak damage to her boat. Independent, courteous, and beholden to neither flag. Worth playing as the scenario’s honest broker: she can carry the party anywhere in the straits, and her good opinion is harder to buy than the Harbormaster’s.' },
  { name: 'Perahu Crewman', category: 'Spice Coast (Scenario)', tier: 1, wild: false, attrs: ['d8', 'd6', 'd6', 'd8', 'd6'], skills: [['Athletics', 'd8'], ['Boating', 'd8'], ['Fighting', 'd6'], ['Notice', 'd6'], ['Survival', 'd6']], attacks: [['Parang', 'Fighting', '1d8!+1d6!', 'slashing', 5]], note: 'Crews the trading prau. Handy in a small boat in weather that would put a longboat on the reef, and defends the vessel and her master without hesitation — but this is not their quarrel and they will not start one.' },
  { name: 'Macaque Troop', category: 'Spice Coast (Scenario)', tier: 1, wild: false, attrs: ['d10', 'd6', 'd6', 'd4', 'd4'], skills: [['Athletics', 'd10'], ['Fighting', 'd6'], ['Notice', 'd8'], ['Stealth', 'd8'], ['Thievery', 'd8']], attacks: [['Snatching Bites', 'Fighting', '2d4!', 'piercing', 0, { aoeShape: 'sphere', aoeHexes: 1 }]], traits: [['Size -2', 0]], pace: 8, note: 'Long-tailed macaques own the warehouse roofs and the temple wall, and they are entirely unafraid of people. Treat as a swarm: everyone in a Small Blast Template takes 2d4, halved by armour covering the whole body. The real threat is theft — a Thievery roll against anything shiny, loose, or edible, and it is thirty feet up a roof before anybody has drawn. An excellent way to lose the manifest, a key, or a purse at the worst moment.' },
];

/**
 * A bestiary row's Size, read off what the row already states.
 *
 * Entries declare it in prose — a "Size +5" racial trait, or "Size +8" in the
 * notes — so it is parsed rather than duplicated into a third place that could
 * disagree with the other two. Anything that never says is Size 0: a person,
 * a wolf, a goblin, which is what most of the book is.
 */
function sizeFor(r: Row): number {
  const stated = [
    ...(r.traits ?? []).map(([name]) => name),
    r.note ?? '',
  ].join(' ');
  const m = stated.match(/\bSize\s*([+\u2212-]?\d+)/i);
  if (!m) return 0;
  return Number(m[1].replace('\u2212', '-'));
}

function sheetFor(r: Row): SheetData {
  const sheet = swade.defaultSheet();
  const [agility, smarts, spirit, strength, vigor] = r.attrs;
  Object.assign(sheet, {
    concept: r.name, wildCard: r.wild, agility, smarts, spirit, strength, vigor,
    size: sizeFor(r),
    pace: r.pace ?? 6, bennies: r.wild ? 2 : 0,
    ...(r.hardy ? { hardy: true } : {}),
    ...(r.fearless ? { fearless: true } : {}),
    ...(r.heavyArmor ? { heavyArmor: true } : {}),
    ...(r.regeneration ? { regeneration: r.regeneration } : {}),
    ...(r.construct ? { construct: true } : {}),
    ...(r.undead ? { undead: true } : {}),
    ...(r.invulnerable ? { invulnerable: true } : {}),
    ...(r.resilient ? { resilient: r.resilient } : {}),
    ...(r.lowLightVision ? { lowLightVision: true } : {}),
    ...(r.infravision ? { infravision: true } : {}),
    ...(r.vehicle ? {
      vehicle: true,
      vehicleKind: r.vehicle.kind,
      size: r.vehicle.size,
      handling: r.vehicle.handling,
      topSpeed: r.vehicle.topSpeed,
      vehicleToughness: r.vehicle.toughness,
      vehicleArmor: r.vehicle.armor,
      crew: r.vehicle.crew,
      passengers: r.vehicle.passengers ?? 0,
      ...(r.vehicle.cost ? { cost: r.vehicle.cost } : {}),
      ...(r.vehicle.features?.length ? { vehicleFeatures: r.vehicle.features.join(', ') } : {}),
    } : {}),
    skills: r.skills.map(([name, die]) => ({ name, die, notes: '' })),
    attacks: r.attacks.map(([name, skill, damage, dtype, range, meta]) => ({
      // A stat block's attacks are what it fights with: in hand, not in a
      // pack. Without this the card read "Not being wielded" under a bite.
      name, skill, damage, dtype, range, notes: meta?.notes ?? '', wielded: true,
      ...(meta?.save ? { save: meta.save, onSave: meta.onSave ?? 'negate', saveDc: 4 } : {}),
      ...(meta?.save && meta.saveMod ? { saveMod: meta.saveMod } : {}),
      ...(meta?.condition ? { condition: meta.condition } : {}),
      // SWADE resists at TN 4 whatever DC is stored; it only has to be > 0.
      ...(meta?.riderSave && !meta.save ? { conditionSave: meta.riderSave, conditionDc: 4 } : {}),
      // A template is either measured in feet (cones) or in tiles beyond the
      // target (SWADE's Small/Medium/Large blasts). Requiring aoeSize dropped
      // every tile-based one on the floor: 21 attacks — every swarm, the
      // Lich's Blast, the War Mech's missiles, the dinosaur tail sweeps, and
      // all the vehicle guns — were declared as areas in the data and arrived
      // at the sheet as ordinary single-target attacks.
      ...(meta?.aoeShape && (meta.aoeSize || meta.aoeHexes)
        ? {
          aoeShape: meta.aoeShape,
          ...(meta.aoeSize ? { aoeSize: meta.aoeSize } : {}),
          ...(meta.aoeHexes ? { aoeHexes: meta.aoeHexes } : {}),
          // A template landing at your feet is the book's own example of an
          // attack you can throw yourself clear of, so every one of these
          // arrives evadable — the same default the compendium's grenades
          // get. `evadable: false` on the row is how a breath weapon nobody
          // can dodge says so.
          evadable: meta.evadable !== false,
        }
        : {}),
      ...(meta?.ap ? { ap: meta.ap } : {}),
      ...(meta?.heavy ? { heavy: true } : {}),
      ...(meta?.poison ? { poison: true, poisonMod: meta.poisonMod ?? 0, poisonEffect: meta.poisonEffect ?? 'fatigue' } : {}),
      ...(meta?.infection ? { infection: true, poisonMod: meta.poisonMod ?? 0, poisonEffect: meta.poisonEffect ?? 'shaken' } : {}),
      ...(meta?.swat ? { swat: true } : {}),
      ...(meta?.thrown ? { thrown: true } : {}),
    })),
    armor: (r.armor ?? []).map(([name, armor, parryBonus]) => ({ name, armor, parryBonus, equipped: true, notes: '' })),
    ...(r.traits ? { racialTraits: r.traits.map(([name, toughnessBonus]) => ({ name, toughnessBonus, notes: '' })) } : {}),
    ...(r.edges ? { edges: r.edges.map((name) => ({ name, ...traitColumnsFor(name) })) } : {}),
    ...(r.hindrances ? { hindrances: r.hindrances.map(([name, severity]) => ({ name, severity, ...traitColumnsFor(name) })) } : {}),
    ...(r.gear ? {
      inventory: r.gear.map(([name, notes, mech]) => ({
        name, qty: mech?.qty ?? 1, weight: 0, equipped: true, notes,
        ...(mech?.heal ? { effect: 'heal', amount: '', range: mech.rangeFt ?? 5 } : {}),
      })),
    } : {}),
    ...(r.arcane ? {
      arcaneBackground: r.arcane.background,
      arcaneSkill: r.arcane.skill,
      pp: r.arcane.pp,
      ppMax: r.arcane.pp,
      powers: r.arcane.powers.map((pw) => ({
        name: pw.name,
        cost: pw.cost,
        effect: pw.damage ? 'damage' : 'damage',
        damage: pw.damage ?? '',
        dtype: pw.dtype ?? '',
        range: pw.range ?? 0,
        save: pw.save ?? '',
        onSave: pw.onSave ?? 'negate',
        aoeShape: pw.aoeShape ?? '',
        aoeSize: pw.aoeSize ?? 0,
        condition: pw.condition ?? '',
        duration: pw.duration ?? '',
        notes: pw.notes,
      })),
    } : {}),
    ...(r.resist ? { resist: r.resist } : {}),
    ...(r.immune ? { immune: r.immune } : {}),
    ...(r.vulnerable ? { vulnerable: r.vulnerable } : {}),
    notes: r.note ?? '',
  });
  return sheet;
}

/** An Edge/Hindrance's live modifier columns, looked up by name in the
 *  compendium — one source of truth for what a named trait actually does.
 *  Anything without a mechanical hook still gets the right column shape. */
function traitColumnsFor(name: string): SheetData {
  const entry = CONTENT_SWADE.find(
    (e) => (e.kind === 'edge' || e.kind === 'hindrance') && e.name.toLowerCase() === name.toLowerCase(),
  );
  const t = entry?.trait;
  return {
    bonusSkill: t?.bonusSkill ?? '',
    bonusAmt: t?.bonusAmt ?? 0,
    parryBonus: t?.parryBonus ?? 0,
    toughnessBonus: t?.toughnessBonus ?? 0,
    paceBonus: t?.paceBonus ?? 0,
    notes: entry?.subtitle ?? '',
  };
}

function parryOf(r: Row): number {
  const fighting = r.skills.find(([n]) => n === 'Fighting');
  const shields = (r.armor ?? []).reduce((sum, [, , p]) => sum + p, 0);
  return 2 + Math.floor(dieSides(fighting ? fighting[1] : '') / 2) + shields;
}

export const NPCS_SWADE: NpcEntry[] = ROWS.map((r) => {
  const sheet = sheetFor(r);
  return {
    id: slug('swade', r.name),
    system: 'swade' as const,
    name: r.name,
    category: r.category,
    challenge: r.tier,
    challengeLabel: r.wild ? 'Wild Card' : 'Extra',
    ac: parryOf(r),
    // NpcEntry.hp is a hit-point pool for the systems that have one. SWADE
    // does not have hit points at all — damage is rolled against Toughness
    // and what comes back is Shaken or a Wound — so the field carries
    // Toughness, derived from the same sheet the table will read it off.
    // Nothing here hands a SWADE creature a pool of hit points to chew
    // through, and the sheet itself has no hp/maxHp at all.
    hp: r.vehicle ? r.vehicle.toughness : swadeToughness(sheet),
    sheet,
  };
});
