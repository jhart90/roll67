import type { AoeShape, Character, SheetData } from '../types.js';
import { dnd5e } from './dnd5e.js';
import { hasDiscipline, swn } from './swn.js';
import { gearTraitBonus, skillDie, swade, swadeAlsoMelee, swadeArcaneExpr, swadeStowed, traitExpr } from './swade.js';
import { sweepPenalty } from './swadeEdges.js';
import { num, rows, str, usableAmount, type CombatAction, type Rollable } from './types.js';

import { quietyear } from './quietyear.js';
const SYSTEMS = { dnd5e, swn, swade, quietyear };

/** Arm's length: what a heal with no range of its own can reach. */
export const TOUCH_FT = 5;

/**
 * Derive the targeted combat actions available from a character sheet:
 *  - each weapon in the Attacks list (roll to hit + damage), and
 *  - each inventory item flagged heal/damage with an amount (usable items).
 * Weapon to-hit/damage expressions reuse the system's own rollables() so the
 * math (proficiency, ability mods, SWN attack bonus) is always consistent.
 */

/** SWADE RoF → rounds per attack: 1→1, 2→5, 3→10, 4→20, 5→40, 6→50. */
export const AMMO_BY_ROF = [1, 1, 5, 10, 20, 40, 50];

/**
 * A burst that goes off where the thing STANDS, rather than one it throws.
 *
 * A tail sweep, a shockwave, a dragon curling up and detonating: the template
 * is a circle centred on the attacker and there is nowhere to aim it. The
 * sheet says so by leaving Range at 0 — no range is exactly the claim being
 * made — so it needs no extra column, and there is nothing to place: the
 * attack simply goes off.
 *
 * Cones and lines are excluded: they already erupt from the attacker, but
 * they point somewhere, and that direction is still the player's to choose.
 */
export function aoeCentredOnSelf(action: Pick<CombatAction, 'aoe' | 'rangeFt'>): boolean {
  const shape = action.aoe?.shape;
  return !!shape && (shape === 'sphere' || shape === 'cylinder') && action.rangeFt <= 0;
}

/**
 * The two halves of an attack, for rolling one without the other: the to-hit
 * on its own, the damage on its own. Null halves have nothing to roll (a
 * smoke grenade does no damage); an action with neither — a maneuver, a
 * Sweep, a potion — has no halves at all.
 */
export function attackHalves(action: CombatAction, rollables: Rollable[]): { hit: Rollable | null; damage: Rollable | null } {
  const m = /^(attack|melee):(\d+)$/.exec(action.id);
  const find = (id: string) => rollables.find((r) => r.id === id) ?? null;
  const hit = m ? find(`${m[1]}_${m[2]}`) : action.id === 'unarmed' ? find('unarmed_attack') : null;
  const damage = m ? find(`damage_${m[2]}`) : action.id === 'unarmed' ? find('unarmed_damage') : null;
  return { hit, damage: damage && usableAmount(damage.expr) ? damage : null };
}

export function combatActions(character: Character): CombatAction[] {
  const sheet = character.sheet;
  const schema = SYSTEMS[character.system];
  const rollables = schema.rollables(sheet);
  const out: CombatAction[] = [];

  /** SWADE Rate of Fire from an explicit column or a "RoF N" note (max 6). */
  const swadeRof = (atk: SheetData): number =>
    Math.min(6, num(atk, 'rof', 0) || Number(/RoF\s*(\d)/i.exec(str(atk, 'notes', ''))?.[1] ?? 0));

  rows(sheet, 'attacks').forEach((atk, i) => {
    const name = str(atk, 'name', '').trim() || `Attack ${i + 1}`;
    const attack = rollables.find((r) => r.id === `attack_${i}`);
    const damage = rollables.find((r) => r.id === `damage_${i}`);
    if (!attack && !damage) return;
    const rangeFt = Math.max(0, num(atk, 'range', 5));
    /**
     * Reach is not range.
     *
     * A Robo T-Rex's bite is listed at 10 feet because the head is ten feet
     * from where it is standing, and `rangeFt > 5` read that as a SHOT: range
     * bands, Recoil, no Gang Up, the ranged shield on the target's armor —
     * every ranged rule, applied to a set of jaws. What decides is the roll it
     * makes, and a Fighting attack is melee however far the neck goes.
     */
    const atkSkill = str(atk, 'skill', '');
    const meleeSkill = /^fighting$/i.test(atkSkill);
    // A save-based special attack (breath weapons, etc.) forces a saving
    // throw instead of a to-hit roll, and may hit an area rather than one
    // target — mirrors how save-based spells/cantrips are built below, but
    // with a fixed stat-block DC instead of one derived from the caster.
    const save = str(atk, 'save', '');
    const aoeShape = str(atk, 'aoeShape', '');
    const aoeSize = num(atk, 'aoeSize', 0);
    const aoeHexes = num(atk, 'aoeHexes', 0);
    const aoeWidth = num(atk, 'aoeWidth', 0);
    // Condition rider: on a save-based attack it lands with the failed main
    // save; on a to-hit attack it triggers after a hit, gated by its own
    // rider save when set (ghoul claws: DC 10 CON or paralyzed) or applying
    // automatically when not (a crocodile's bite just grapples).
    const condition = str(atk, 'condition', '');
    const conditionSave = str(atk, 'conditionSave', '');
    const conditionDc = num(atk, 'conditionDc', 0);
    out.push({
      id: `attack:${i}`,
      label: name,
      effect: 'damage',
      attackExpr: save ? null : (attack?.expr ?? null),
      amountExpr: damage?.expr ?? '0',
      rangeFt,
      damageType: str(atk, 'dtype', ''),
      ranged: rangeFt > 5 && !meleeSkill,
      consumesItem: false,
      source: 'attack',
      index: i,
      ...(atkSkill ? { skillName: atkSkill } : {}),
      // SWADE Rate of Fire, from an explicit column or a "RoF N" note.
      ...(swadeRof(atk) >= 2 ? { rof: swadeRof(atk) } : {}),
      ...(num(atk, 'ap', 0) > 0 ? { ap: num(atk, 'ap', 0) } : {}),
      ...(atk.heavy === true ? { heavy: true } : {}),
      ...(atk.swat === true ? { swat: true } : {}),
      ...(atk.poison === true || atk.infection === true
        ? {
          poison: {
            mod: num(atk, 'poisonMod', 0),
            effect: (['fatigue', 'shaken', 'incapacitated', 'paralyzed'].includes(str(atk, 'poisonEffect', ''))
              ? str(atk, 'poisonEffect', 'fatigue')
              : 'fatigue') as 'fatigue' | 'shaken' | 'incapacitated' | 'paralyzed',
            kind: (atk.infection === true ? 'infection' : 'poison') as 'poison' | 'infection',
          },
        }
        : {}),
      ...(atk.thrown === true ? { thrown: true } : {}),
      ...(atk.recall === true ? { recall: true } : {}),
      ...(num(atk, 'shock', 0) > 0 && num(atk, 'shockAc', 0) > 0
        ? { shockDamage: num(atk, 'shock', 0), shockAc: num(atk, 'shockAc', 0) } : {}),
      // SWADE has no half-damage save. Evasion is all or nothing — "those
      // who are successful manage to avoid the attack and take no damage" —
      // and nothing else in the system asks a target to eat half. Other
      // systems keep the choice the row records.
      ...(save ? {
        saveId: save,
        onSave: (character.system === 'swade' || str(atk, 'onSave', 'half') === 'negate')
          ? 'negate' as const : 'half' as const,
        fixedDc: num(atk, 'saveDc', 13),
        ...(num(atk, 'saveMod', 0) !== 0 ? { saveMod: num(atk, 'saveMod', 0) } : {}),
      } : {}),
      ...(aoeShape && (aoeSize > 0 || aoeHexes > 0)
        ? { aoe: { shape: aoeShape as AoeShape, sizeFt: aoeSize, ...(aoeHexes > 0 ? { sizeHexes: aoeHexes } : {}), ...(aoeWidth > 0 ? { widthFt: aoeWidth } : {}) } }
        : {}),
      ...(condition ? { appliesCondition: condition } : {}),
      ...(condition && !save && conditionSave && conditionDc > 0
        ? { conditionSaveId: conditionSave, conditionDc } : {}),
      ...(atk.hardRange === true ? { hardRange: true } : {}),
      ...(atk.obscures === true ? { obscures: true } : {}),
      // SWADE Evasion: only the attacks that SAY they can be dived away from.
      ...(atk.evadable === true ? { evadable: true } : {}),
      // Put away: still listed, but greyed out and refused until drawn.
      ...(character.system === 'swade' && swadeStowed(atk) ? { stowed: true as const } : {}),
    });

    // SWADE spear (or any thrown weapon ticked "Melee too"): the same weapon
    // stabbed at an adjacent foe. Fighting to hit, arm's reach, the weapon's
    // own damage and AP — but nothing of the throw: no range bands, no Recall,
    // no template, and it never spends the one throw the row is holding.
    const meleeRoll = rollables.find((r) => r.id === `melee_${i}`);
    if (character.system === 'swade' && swadeAlsoMelee(atk) && meleeRoll) {
      out.push({
        id: `melee:${i}`,
        label: `${name} (melee)`,
        effect: 'damage',
        attackExpr: meleeRoll.expr,
        amountExpr: damage?.expr ?? '0',
        rangeFt: TOUCH_FT,
        damageType: str(atk, 'dtype', ''),
        ranged: false,
        consumesItem: false,
        source: 'attack',
        index: i,
        skillName: 'Fighting',
        meleeMode: true,
        ...(num(atk, 'ap', 0) > 0 ? { ap: num(atk, 'ap', 0) } : {}),
        ...(atk.heavy === true ? { heavy: true } : {}),
        ...(condition && !save ? { appliesCondition: condition } : {}),
        ...(swadeStowed(atk) ? { stowed: true as const } : {}),
      });
    }

    // SWADE Suppressive Fire: any RoF 2+ ranged weapon can hose down a
    // medium blast template instead of aiming at one target — everyone under
    // it rolls Spirit (keep your head down!) or is Distracted. No damage,
    // triple the autofire ammo.
    if (character.system === 'swade' && swadeRof(atk) >= 2 && rangeFt > 5) {
      out.push({
        id: `suppress:${i}`,
        label: `Suppressive Fire (${name})`,
        effect: 'damage',
        attackExpr: null,
        amountExpr: '0',
        rangeFt,
        damageType: '',
        ranged: true,
        consumesItem: false,
        source: 'attack',
        index: i,
        rof: swadeRof(atk),
        suppressive: true,
        saveId: 'spirit',
        onSave: 'negate',
        appliesCondition: 'distracted',
        aoe: { shape: 'sphere', sizeFt: 0, sizeHexes: 3 },
        // Hosing down a template needs the gun in hand as much as aiming does.
        ...(swadeStowed(atk) ? { stowed: true as const } : {}),
      });
    }
  });

  // Spells & cantrips with an amount become targeted actions: a spell attack
  // (save 'attack'), a save-for-effect spell, or an auto-applied heal. Leveled
  // spells carry a slotLevel so the server spends a slot on use.
  const spellAttackExpr = rollables.find((r) => r.id === 'spellAttack')?.expr ?? '1d20';
  const spellAction = (listId: string, prefix: string, leveled: boolean) => {
    rows(sheet, listId).forEach((sp, i) => {
      const amount = str(sp, 'damage', '').trim();
      const condition = str(sp, 'condition', '');
      const hasAmount = !!amount && usableAmount(amount);
      // A spell with no rollable amount still becomes a targeted action when
      // it inflicts a condition (Hold Person, Web, Invisibility) -- targeting
      // and range come from the normal flow; the "damage" is just 0.
      if (!hasAmount && !condition) return;
      const name = str(sp, 'name', '').trim() || `${prefix} ${i + 1}`;
      const save = str(sp, 'save', '');
      // Condition-only spells: hostile when the target gets a save (Hold
      // Person -- self-targeting blocked, red ring), a buff when it doesn't
      // (Invisibility -- self/ally targeting allowed, green ring).
      const effect = str(sp, 'effect', 'damage') === 'heal' || (!hasAmount && !save)
        ? 'heal' as const : 'damage' as const;
      const onSave = str(sp, 'onSave', 'half') === 'negate' ? 'negate' as const : 'half' as const;
      const rangeFt = Math.max(0, num(sp, 'range', 0));
      const aoeShape = str(sp, 'aoeShape', '');
      const aoeSize = num(sp, 'aoeSize', 0);
      const aoeHexes = num(sp, 'aoeHexes', 0);
      const aoeWidth = num(sp, 'aoeWidth', 0);
      out.push({
        id: `${prefix}:${i}`,
        label: name,
        effect,
        attackExpr: save === 'attack' && effect === 'damage' ? spellAttackExpr : null,
        amountExpr: hasAmount ? amount : '0',
        rangeFt,
        damageType: str(sp, 'dtype', ''),
        ranged: rangeFt > 5,
        consumesItem: false,
        source: 'spell',
        index: i,
        ...(leveled ? { slotLevel: Math.max(1, num(sp, 'level', 1)) } : {}),
        ...(save && save !== 'attack' && effect === 'damage' ? { saveId: save, onSave } : {}),
        ...(sp.conc === true ? { concentration: true, spellName: name } : {}),
        ...(aoeShape && (aoeSize > 0 || aoeHexes > 0)
          ? { aoe: { shape: aoeShape as AoeShape, sizeFt: aoeSize, ...(aoeHexes > 0 ? { sizeHexes: aoeHexes } : {}), ...(aoeWidth > 0 ? { widthFt: aoeWidth } : {}) } }
          : {}),
        ...(condition ? { appliesCondition: condition } : {}),
      });
    });
  };
  spellAction('cantrips', 'cantrip', false);
  spellAction('spells', 'spell', true);

  // SWADE powers ride the same machinery as 5e spells: a Bolt is a to-hit
  // action (arcane trait roll vs TN 4, projectile animation for free), a
  // Burst/Blast carries an AoE spec (cone/sphere templates, group resolution),
  // and resisted powers force a trait roll (Evasion etc.). Power Points are
  // spent server-side via ppCost, like spell slots / SWN Effort.
  if (character.system === 'swade') {
    const arcane = swadeArcaneExpr(sheet);
    rows(sheet, 'powers').forEach((pw, i) => {
      const amount = str(pw, 'damage', '').trim();
      const condition = str(pw, 'condition', '');
      const hasAmount = !!amount && usableAmount(amount);
      // Like condition-only spells (Hold Person): a power that inflicts a
      // state still becomes a targeted action even with no damage roll.
      //
      // And in SWADE, so does a power that does neither. EVERY power is cast
      // by making an arcane skill roll against TN 4, so Smite, Puppet and
      // Deflection need an action to roll from just as much as Bolt does —
      // without one they could not be cast at all, and cost nothing.
      if (!hasAmount && !condition && character.system !== 'swade') return;
      const name = str(pw, 'name', '').trim() || `Power ${i + 1}`;
      const effect = str(pw, 'effect', 'damage') === 'heal' ? 'heal' as const : 'damage' as const;
      // An AREA power is never dodged. Nothing in the Powers chapter lets a
      // target evade one — evasion belongs to thrown and fired templates,
      // which reach the engine as attacks, never as powers.
      //
      // Enforced here rather than only in the compendium because a sheet
      // keeps its own COPY of the row: every Burst added before the data was
      // corrected still carries `save: agility`, and fixing the compendium
      // does nothing for a character who already knows the power. This is
      // also simply the better place for it — it is a rule, not a datum.
      const isAreaPower = !!str(pw, 'aoeShape', '') && (num(pw, 'aoeSize', 0) > 0 || num(pw, 'aoeHexes', 0) > 0);
      const save = isAreaPower ? '' : str(pw, 'save', '');
      const onSave = str(pw, 'onSave', 'negate') === 'half' ? 'half' as const : 'negate' as const;
      // A power with no range listed reaches as far as the caster's arm. That
      // is nothing at all for a Bolt — it needs its range — but a HEAL with no
      // range is a touch, and reading it as zero left the healer able to pick
      // nobody but themselves, with the ally standing next to them unclickable.
      const rangeFt = Math.max(effect === 'heal' ? TOUCH_FT : 0, num(pw, 'range', 0));
      const aoeShape = str(pw, 'aoeShape', '');
      const aoeSize = num(pw, 'aoeSize', 0);
      const aoeHexes = num(pw, 'aoeHexes', 0);
      const isAoe = !!aoeShape && (aoeSize > 0 || aoeHexes > 0);
      // A direct damaging power with no save and no area rolls the arcane
      // skill to hit vs the fixed TN 4 (a raise adds +1d6! server-side).
      // A HEALING power rolls that same arcane skill vs TN 4 and mends a
      // Wound, two on a raise — the book's rule, not a damage roll in
      // reverse.
      const healRoll = effect === 'heal' && !isAoe && arcane;
      // The activation roll is the SAME roll for every power: arcane skill vs
      // TN 4. An area power used to skip it (the template just landed) and a
      // resisted power used to go straight to the defender's roll — both
      // skipped the caster's own roll the book asks for first.
      const attackExpr = arcane ?? null;
      out.push({
        id: `power:${i}`,
        label: name,
        effect,
        attackExpr,
        amountExpr: hasAmount ? amount : '0',
        rangeFt,
        damageType: str(pw, 'dtype', ''),
        ranged: rangeFt > 5,
        consumesItem: false,
        source: 'power',
        index: i,
        ppCost: Math.max(0, num(pw, 'cost', 1)),
        ...(str(pw, 'duration', '') ? { duration: str(pw, 'duration', '') } : {}),
        ...(attackExpr ? { fixedTn: 4 } : {}),
        ...(healRoll ? { healsWounds: true as const } : {}),
        ...(save && effect === 'damage' ? { saveId: save, onSave } : {}),
        ...(isAoe ? { aoe: { shape: aoeShape as AoeShape, sizeFt: aoeSize, ...(aoeHexes > 0 ? { sizeHexes: aoeHexes } : {}) } } : {}),
        ...(condition ? { appliesCondition: condition } : {}),
      });
    });

    // Treating a wound with nothing but your hands and whatever is in the
    // pack. The Healing skill has always been rollable from the skills list,
    // but a bare trait roll has no patient and no consequence — it printed a
    // number and left the wounds exactly where they were. This is the same
    // roll with somebody on the other end of it: pick who is being treated,
    // and the mending follows from the margin like every other heal.
    //
    // Unconditional, because SWADE lets anyone try: an unskilled attempt is
    // d4−2 and a bad idea, not an impossible one. Any Healing bonus from gear
    // (a Medkit's +2) is already folded into the expression.
    // Unarmed: a punch, a kick, a headbutt. Everyone has fists, so it is
    // always offered — Fighting to hit (with the Wild Die), and the bare
    // Strength die for damage (no Wild Die: damage never gets one). Rolling
    // a Strength TRAIT test for the damage, as the table had to before this,
    // throws a Wild Die that isn't owed. The rolls themselves — and whether the
    // sheet has fists of its own — are the schema's (see swade.rollables).
    const fists = rollables.find((r) => r.id === 'unarmed_attack');
    const fistDamage = rollables.find((r) => r.id === 'unarmed_damage');
    if (fists && fistDamage) {
      out.push({
        id: 'unarmed',
        label: 'Unarmed',
        effect: 'damage',
        attackExpr: fists.expr,
        amountExpr: fistDamage.expr,
        rangeFt: TOUCH_FT,
        damageType: 'bludgeoning',
        ranged: false,
        consumesItem: false,
        source: 'attack',
        index: 1090,
        skillName: 'Fighting',
      });
    }

    // Sweep: the Edge's own button for every melee weapon in hand. The same
    // attack in every respect but who it hits, so it is built FROM that attack
    // and cannot drift from it. Weapons put away are left out altogether: their
    // ordinary attack is already on the list, greyed, naming the fix.
    const sweepPen = sweepPenalty(sheet);
    if (sweepPen !== null) {
      const swings = out.filter((a) => a.source === 'attack' && !a.ranged && !a.stowed && !a.aoe && !a.saveId
        && !!a.attackExpr && /^fighting$/i.test(a.skillName ?? ''));
      // Fists are only worth a Sweep button when there is nothing else to swing.
      const armed = swings.filter((a) => a.id !== 'unarmed');
      for (const a of armed.length > 0 ? armed : swings) {
        out.push({ ...a, id: `sweep:${a.id}`, label: `Sweep (${a.label})`, sweep: { penalty: sweepPen } });
      }
    }

    out.push({
      id: 'heal:hands',
      label: 'Treat Wounds',
      effect: 'heal',
      attackExpr: traitExpr(sheet, skillDie(sheet, 'Healing'), gearTraitBonus(sheet, 'Healing')),
      amountExpr: '0',
      rangeFt: TOUCH_FT,
      damageType: '',
      ranged: false,
      consumesItem: false,
      source: 'attack',
      index: 1100,
      fixedTn: 4,
      healsWounds: true,
      traitName: 'Healing',
    });

    // Combat maneuvers from the quick-reference sheet: opposed rolls and
    // special attacks the server resolves in place of the damage pipeline.
    const maneuvers: Array<[CombatAction['maneuver'], string, number]> = [
      ['touch', 'Touch Attack', 5],
      ['push', 'Push', 5],
      ['grapple', 'Grapple', 5],
      ['test', 'Test', 5],
      ['support', 'Support', 60],
    ];
    maneuvers.forEach(([kind, label, rangeFt], i) => out.push({
      id: `maneuver:${kind}`,
      label,
      effect: 'damage',
      attackExpr: null,
      amountExpr: '0',
      rangeFt,
      damageType: '',
      ranged: false,
      consumesItem: false,
      source: 'attack',
      index: 1000 + i,
      maneuver: kind,
    }));
  }

  // SWN psychic powers with an amount become targeted actions too, gated on
  // the character actually having the discipline trained (a skill row by that
  // name) — untrained disciplines simply don't offer the power as an action.
  // Effort cost defaults to the power's level (SWN's usual convention) unless
  // an explicit Effort column value is set.
  if (character.system === 'swn') rows(sheet, 'powers').forEach((pw, i) => {
    const amount = str(pw, 'damage', '').trim();
    if (!amount || !usableAmount(amount)) return;
    const discipline = str(pw, 'discipline', '');
    if (!discipline || !hasDiscipline(sheet, discipline)) return;
    const name = str(pw, 'name', '').trim() || `Power ${i + 1}`;
    const effect = str(pw, 'effect', 'damage') === 'heal' ? 'heal' : 'damage';
    const save = str(pw, 'save', '');
    const rangeFt = Math.max(1, num(pw, 'range', 0) || 5);
    const level = Math.max(1, num(pw, 'level', 1));
    const effortCost = Math.max(1, num(pw, 'effort', 0) || level);
    out.push({
      id: `power:${i}`,
      label: name,
      effect,
      attackExpr: null,
      amountExpr: amount,
      rangeFt,
      damageType: str(pw, 'dtype', ''),
      ranged: rangeFt > 5,
      consumesItem: false,
      source: 'power',
      index: i,
      effortCost,
      disciplineId: discipline,
      ...(save && effect === 'damage' ? { saveId: save, onSave: 'half' as const } : {}),
    });
  });

  rows(sheet, 'inventory').forEach((it, i) => {
    const effect = str(it, 'effect', '').toLowerCase();
    if (effect !== 'heal' && effect !== 'damage') return;
    const amount = str(it, 'amount', '').trim();
    // A SWADE heal is decided by the Healing roll, not by an amount, so a
    // kit with no healing dice listed is still a usable action.
    const swadeHeal = character.system === 'swade' && effect === 'heal';
    if (!swadeHeal && (!amount || !usableAmount(amount))) return;
    const qty = num(it, 'qty', 1);
    if (qty <= 0) return;
    const name = str(it, 'name', '').trim() || `Item ${i + 1}`;
    // Same for a potion or a kit: treating someone is done at arm's length,
    // and a 0 in the Range box is a blank, not a rule.
    const rangeFt = Math.max(effect === 'heal' ? TOUCH_FT : 0, num(it, 'range', 5));
    out.push({
      id: `item:${i}`,
      label: qty > 1 ? `${name} (×${qty})` : name,
      effect,
      // Treating a wound is a Healing roll vs TN 4: a success mends one
      // Wound, a raise two. The kit itself just adds its bonus to that roll
      // (the equipped-gear modifier columns), so it has no dice of its own.
      attackExpr: swadeHeal ? traitExpr(sheet, skillDie(sheet, 'Healing'), gearTraitBonus(sheet, 'Healing')) : null,
      amountExpr: amount && usableAmount(amount) ? amount : '0',
      rangeFt,
      damageType: str(it, 'dtype', ''),
      ranged: rangeFt > 5,
      // A kit is a tool, not a dose: anything that grants a standing bonus to
      // a trait (a Medkit's +2 Healing) is equipment you keep using, while a
      // potion or an antitoxin is spent on use.
      consumesItem: !(swadeHeal && str(it, 'bonusSkill', '').trim() !== ''),
      source: 'item',
      index: i,
      ...(swadeHeal ? { fixedTn: 4, healsWounds: true as const, traitName: 'Healing' } : {}),
      ...(it.hardRange === true ? { hardRange: true } : {}),
      ...(it.wildCardOnly === true ? { wildCardOnly: true } : {}),
    });
  });

  return out;
}
