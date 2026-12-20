import { describe, expect, it } from 'vitest';
import {
  calculatingOffset, clampTaxPct, combatActions, gearTraitBonus, penaltiesIn, shopTotal, soakBonus, sweepBlocked, sweepCaught,
  sweepPenalty, traitModWhy, woundPenalty, type Character, type SheetData, type Token,
} from '../src/index.js';

const withEdges = (...names: string[]): SheetData => ({ edges: names.map((name) => ({ name })) });
const knife = { name: 'Knife', skill: 'Fighting', damage: '1d4!', range: 5, wielded: true };
const fighter = (sheet: SheetData): Character => ({ id: 'c', system: 'swade', sheet: { skills: [{ name: 'Fighting', die: 'd12' }], ...sheet } }) as unknown as Character;
const tok = (id: string, q: number, r: number, more: Partial<Token> = {}): Token =>
  ({ id, mapId: 'm', characterId: id, q, r, size: 1, layer: 'token', bar: null, conditions: [], ...more }) as unknown as Token;

describe('Sweep', () => {
  it('only appears for someone with the Edge, once per melee weapon in hand', () => {
    const ids = (s: SheetData) => combatActions(fighter(s)).filter((a) => a.sweep).map((a) => a.id);
    expect(ids({ attacks: [knife] })).toEqual([]);
    expect(ids({ ...withEdges('Sweep'), attacks: [knife] })).toEqual(['sweep:attack:0']);
    expect(ids({ ...withEdges('Sweep'), attacks: [{ ...knife, skill: 'Shooting', range: 60 }] })).toEqual(['sweep:unarmed']);
    expect(ids({ ...withEdges('Sweep'), attacks: [knife, { ...knife, wielded: false }] })).toEqual(['sweep:attack:0']);
  });
  it('costs −2, and nothing once improved', () => {
    expect(sweepPenalty({})).toBeNull();
    expect(sweepPenalty(withEdges('sweep'))).toBe(-2);
    expect(sweepPenalty(withEdges('Sweep', 'Improved Sweep'))).toBe(0);
  });
  it('catches everyone in reach, and not scenery, the fallen, hidden tokens or a mount', () => {
    const me = tok('me', 0, 0, { mountedOn: 'horse' });
    const all = [
      me, tok('a', 1, 0), tok('b', 0, 1), tok('far', 2, 0), tok('down', -1, 0, { conditions: ['incapacitated'] }),
      tok('gm', 0, -1, { layer: 'gm' }), tok('prop', 1, -1, { characterId: null }), tok('horse', 1, 0), tok('elsewhere', 1, 0, { mapId: 'x' }),
    ];
    expect(sweepCaught(me, all, 5, 5).map((t) => t.id)).toEqual(['a', 'b']);
    expect(sweepCaught(me, all, 10, 5).map((t) => t.id)).toEqual(['a', 'b', 'far']);
  });
  it('is offered for two or more, once a turn', () => {
    expect(sweepBlocked(0, false)).toMatch(/within reach/);
    expect(sweepBlocked(1, false)).toMatch(/Only one/);
    expect(sweepBlocked(2, false)).toBeNull();
    expect(sweepBlocked(3, true)).toMatch(/once per turn/);
  });
});

describe('the other Edges the engine plays', () => {
  it('Nerves of Steel ignores Wound penalties but not Fatigue', () => {
    expect(woundPenalty({ wounds: 2 })).toBe(-2);
    expect(woundPenalty({ wounds: 2, ...withEdges('Nerves of Steel') })).toBe(-1);
    expect(woundPenalty({ wounds: 3, fatigue: 1, ...withEdges('Nerves of Steel', 'Improved Nerves of Steel') })).toBe(-2);
    expect(traitModWhy({ wounds: 1, ...withEdges('Nerves of Steel') }).join()).toMatch(/Nerves of Steel — ignoring 1 point /);
  });
  it('Iron Jaw helps Soak', () => {
    expect(soakBonus(withEdges('Iron Jaw'))).toBe(2);
    expect(soakBonus({})).toBe(0);
  });
  it('Calculating gives back up to 2, only on a Five or lower', () => {
    const s = withEdges('Calculating');
    expect(penaltiesIn(['−2 Dim light', '+1 Gang Up', '-2 Medium range', '−4 Darkness ignored (Low Light Vision)'])).toBe(4);
    expect(calculatingOffset(s, 5, ['−2 Dim light', '−2 Ran'])).toBe(2);
    expect(calculatingOffset(s, 5, ['−1 Wounds — −1 per wound carried'])).toBe(1);
    expect(calculatingOffset(s, 6, ['−2 Ran'])).toBe(0);
    expect(calculatingOffset({}, 3, ['−2 Ran'])).toBe(0);
  });
  it('Attractive covers Performance too', () => {
    const s = { edges: [{ name: 'Attractive', bonusSkill: 'Persuasion', bonusAmt: 1 }] };
    expect(gearTraitBonus(s, 'Performance')).toBe(1);
    expect(gearTraitBonus(s, 'Persuasion')).toBe(1);
    expect(gearTraitBonus(s, 'Notice')).toBe(0);
  });
});

describe('shop tax', () => {
  it('keeps the halves', () => {
    expect(shopTotal(165, 10)).toBe(181.5);
    expect(shopTotal(275, 10)).toBe(302.5);
    expect(shopTotal(3, 10)).toBe(3.3);
    expect(shopTotal(50, undefined)).toBe(50);
    expect(clampTaxPct(-4)).toBe(0);
    expect(clampTaxPct('x')).toBe(0);
  });
});
