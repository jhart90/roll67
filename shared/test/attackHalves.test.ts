import { describe, expect, it } from 'vitest';
import { attackHalves, combatActions, systemFor, type Character, type GameSystem, type SheetData } from '../src/index.js';

const halvesOf = (system: GameSystem, sheet: SheetData) => {
  const rolls = systemFor(system).rollables(sheet);
  const acts = combatActions({ id: 'c', system, sheet } as unknown as Character);
  return Object.fromEntries(acts.map((a) => { const h = attackHalves(a, rolls); return [a.id, [h.hit?.id ?? null, h.damage?.id ?? null]]; }));
};

describe('attack halves', () => {
  const skills = [{ name: 'Fighting', die: 'd12' }];
  it('pairs each SWADE weapon with its own two rolls, fists included', () => {
    const h = halvesOf('swade', {
      skills, strength: 'd10', edges: [{ name: 'Sweep' }],
      attacks: [
        { name: 'Knife', skill: 'Fighting', damage: '1d6!', range: 5, wielded: true },
        { name: 'Spear', skill: 'Athletics', damage: '1d6!', range: 15, thrown: true, alsoMelee: true, wielded: true },
        { name: 'Smoke Grenade', skill: 'Athletics', damage: '0', range: 30, wielded: true },
      ],
    });
    expect(h['attack:0']).toEqual(['attack_0', 'damage_0']);
    expect(h['attack:1']).toEqual(['attack_1', 'damage_1']);
    expect(h['melee:1']).toEqual(['melee_1', 'damage_1']);
    expect(h['attack:2']).toEqual(['attack_2', null]);
    expect(h.unarmed).toEqual(['unarmed_attack', 'unarmed_damage']);
    expect(h['sweep:attack:0']).toEqual([null, null]);
    expect(h['maneuver:push']).toEqual([null, null]);
  });
  it('leaves fists to a sheet that lists its own', () => {
    expect(halvesOf('swade', { skills, attacks: [{ name: 'Iron Fists', skill: 'Fighting', damage: '1d8!', range: 5 }] }).unarmed).toBeUndefined();
  });
  it('works for the other systems too', () => {
    const attacks = [{ name: 'Sword', damage: '1d8', range: 5 }];
    expect(halvesOf('dnd5e', { attacks })['attack:0']).toEqual(['attack_0', 'damage_0']);
    expect(halvesOf('swn', { attacks })['attack:0']).toEqual(['attack_0', 'damage_0']);
  });
});
