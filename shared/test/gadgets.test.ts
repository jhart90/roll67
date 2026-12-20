import { describe, expect, it } from 'vitest';
import {
  GADGETS, applyEntry, contentForSystem, gadgetBlocked, gadgetFor, gadgetUsesLeft, spendGadget, swade, techHints, type SheetData,
} from '../src/index.js';

describe('Roman field gadgets', () => {
  const prices: Record<string, number> = {
    'Imperial Signet Emulator': 250, 'Vox Populi': 200, 'Equine Rapport Interface': 150,
    'Neptune’s Knot': 100, 'Augur’s Lens': 100, 'The Emergency Olive': 100,
  };
  it('every one is in the compendium at its price, and its row gets its button', () => {
    expect(GADGETS.map((g) => g.name).sort()).toEqual(Object.keys(prices).sort());
    for (const [name, cost] of Object.entries(prices)) {
      const entry = contentForSystem('swade').find((e) => e.name === name)!;
      expect(entry?.gear?.cost, name).toBe(cost);
      const row = applyEntry(entry, swade.defaultSheet())!.row as SheetData;
      expect(gadgetFor(row)?.name, name).toBe(name);
      expect(row.effect, `${name} is not a healing item`).toBeUndefined();
    }
  });
  it('recognises one typed by hand, straight apostrophe and all', () => {
    expect(gadgetFor({ name: "Neptune's Knot" })?.id).toBe('knot');
    expect(gadgetFor({ name: 'Emergency olive' })?.id).toBe('olive');
    expect(gadgetFor({ name: 'Rope (10 yards)' })).toBeUndefined();
  });
  it('counts its uses down and stops', () => {
    const vox = gadgetFor({ name: 'Vox Populi' })!;
    let row: SheetData = { name: 'Vox Populi', qty: 1 };
    expect(gadgetUsesLeft(vox, row)).toBe(2);
    row = spendGadget(vox, spendGadget(vox, row));
    expect(gadgetBlocked(vox, row)).toMatch(/no uses left/);
    const olive = gadgetFor({ name: 'The Emergency Olive' })!;
    expect(gadgetUsesLeft(olive, spendGadget(olive, { name: 'The Emergency Olive', qty: 1 }))).toBe(0);
    const knot = gadgetFor({ name: 'Neptune’s Knot' })!;
    expect(gadgetUsesLeft(knot, { name: 'Neptune’s Knot', qty: 1 })).toBeNull();
  });
  it('the Signet needs a seal before it can stamp one', () => {
    const s = gadgetFor({ name: 'Imperial Signet Emulator' })!;
    expect(gadgetBlocked(s, { name: s.name, qty: 1 })).toMatch(/Scan/);
    expect(gadgetBlocked(s, { name: s.name, qty: 1 }, 'scan')).toBeNull();
    expect(gadgetBlocked(s, { name: s.name, qty: 1, scanned: 'Caligula' })).toBeNull();
  });
  it('hints at technology by name', () => {
    expect(techHints([{ name: 'Holographic Interface' }, { name: 'Toga' }, null])).toEqual(['Holographic Interface']);
    expect(techHints(undefined)).toEqual([]);
  });
});
