import crypto from 'node:crypto';
import {
  contentSlug, npcById, systemFor, vehicleSeats,
  type GameSystem, type GridConfig, type LootItem, type SheetData, type ShopItem,
} from 'shared';
import { db } from '../db/db.js';
import {
  DEFAULT_GRID, characters, counters, customItems, dmNotes, handouts, lootNotes, mapObjects, maps,
  rollableTables, shops, tokens, worldFolders,
} from '../db/repos.js';

/**
 * A chapter pack: one chapter of a campaign, described as data and built into
 * a campaign that already exists.
 *
 * It only ever ADDS. Nothing here reads, moves or rewrites a map, token,
 * handout or sheet the DM already has — a pack is prep the DM would otherwise
 * have typed in by hand, and prep never gets to rearrange the table. The
 * whole build runs in one transaction, so a failure half way leaves the
 * campaign exactly as it was rather than with half a chapter in it.
 *
 * Maps arrive BLANK: no background image, no walls. The art is the DM's to
 * drop in afterwards, which is also why positions here are a tidy first
 * arrangement rather than anything measured against a picture.
 */

/** Offset coordinates — column and row as they look on screen. */
export interface At { col: number; row: number }

export interface PackItem {
  name: string;
  /** One line under the name in a chest or the compendium. */
  description: string;
  qty?: number;
  /** DM-only note on this item (the loot-notes store, never sent to players). */
  dmNote?: string;
  /** Not a campaign prop: leave it out of the custom compendium entries. */
  plain?: boolean;
}

export interface PackToken {
  /** Bestiary name, as written in the NPC data file. */
  npc: string;
  /** Name on the token and sheet; defaults to the bestiary name. */
  name?: string;
  at: At;
  /** Folder key on this map; absent = directly under the map. */
  folder?: string;
  /** Starts on the GM layer, for the DM to reveal. */
  hidden?: boolean;
  color?: string;
  size?: number;
  /** Appended to the stat block's own DM notes. */
  dmNote?: string;
  /** A key other parts of the pack can point at (a shop's keeper). */
  key?: string;
  mountable?: boolean;
}

export interface PackChest {
  name: string;
  description: string;
  at: At;
  hidden?: boolean;
  items: PackItem[];
}

export interface PackHandout {
  title: string;
  /** What the players read. */
  body: string;
  /** DM-only margin. */
  dmNotes?: string;
  /** Folder key on this map; absent = directly under the map. */
  folder?: string;
}

export interface PackTable {
  name: string;
  items: string[];
  playersCanRoll?: boolean;
}

export interface PackCounter {
  name: string;
  color: string;
  max: number;
  value: number;
  visible: boolean;
  allMaps?: boolean;
}

export interface PackShop {
  name: string;
  description: string;
  /** `key` of the token that keeps it. */
  keeper: string;
  items: ShopItem[];
}

export interface PackMap {
  name: string;
  scene: boolean;
  /** Battle maps only: size in hexes. Scenes keep the scene default. */
  grid?: { cols: number; rows: number; hexSize: number };
  spawn?: At;
  folders?: Array<{ key: string; name: string }>;
  tokens?: PackToken[];
  chests?: PackChest[];
  handouts?: PackHandout[];
  tables?: PackTable[];
  counters?: PackCounter[];
  shops?: PackShop[];
}

export interface ChapterPack {
  id: string;
  name: string;
  system: GameSystem;
  /** Shown to the DM before they load it. */
  summary: string;
  /** Category for the campaign's custom compendium entries. */
  itemCategory: string;
  /** Campaign props, added to this campaign's compendium. Chest items are
   *  matched to these by name. */
  items: PackItem[];
  maps: PackMap[];
}

export interface PackReport {
  packId: string;
  maps: number;
  folders: number;
  characters: number;
  tokens: number;
  chests: number;
  handouts: number;
  tables: number;
  counters: number;
  shops: number;
  compendiumItems: number;
}

/** The bestiary's id for a name — the same rule the NPC data files use. */
function slug(system: string, name: string): string {
  return `${system}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
}

/** Odd-r offset → axial, the same convention `centerHex` uses. */
function hexAt(at: At): { q: number; r: number } {
  return { q: at.col - (at.row - (at.row & 1)) / 2, r: at.row };
}

/** Every bestiary name the pack leans on, so a typo fails before anything is written. */
function missingNpcs(pack: ChapterPack): string[] {
  const missing = new Set<string>();
  for (const m of pack.maps) {
    for (const t of m.tokens ?? []) {
      if (!npcById(slug(pack.system, t.npc))) missing.add(t.npc);
    }
  }
  return [...missing];
}

/** True once this pack's first map is in the campaign — the mark of a load. */
export function packAlreadyLoaded(pack: ChapterPack, campaignId: string): boolean {
  const first = pack.maps[0]?.name;
  return !!first && maps.forCampaign(campaignId).some((m) => m.name === first);
}

export function applyChapterPack(pack: ChapterPack, campaignId: string, campaignSystem: GameSystem): PackReport {
  if (pack.system !== campaignSystem) throw new Error(`"${pack.name}" is a ${pack.system} chapter; this campaign is ${campaignSystem}.`);
  if (packAlreadyLoaded(pack, campaignId)) {
    throw new Error(`"${pack.name}" is already in this campaign — its first map, "${pack.maps[0].name}", exists. Delete or rename that map to load it again.`);
  }
  const missing = missingNpcs(pack);
  if (missing.length) throw new Error(`The bestiary has no ${missing.join(', ')}.`);

  const report: PackReport = {
    packId: pack.id, maps: 0, folders: 0, characters: 0, tokens: 0, chests: 0,
    handouts: 0, tables: 0, counters: 0, shops: 0, compendiumItems: 0,
  };

  db.transaction(() => {
    // Campaign props first: chest items point at their compendium entry by
    // the custom row's id, so the rows have to exist before any chest does.
    // A prop the campaign already has under that name is reused, not doubled.
    const itemIdByName = new Map<string, string>();
    for (const existing of customItems.forCampaign(campaignId)) {
      try {
        const name = (JSON.parse(existing.entryJson) as { name?: unknown }).name;
        if (typeof name === 'string') itemIdByName.set(name, existing.id);
      } catch { /* a corrupt entry is not ours to fix */ }
    }
    for (const it of pack.items) {
      if (itemIdByName.has(it.name)) continue;
      const row = customItems.create(campaignId, JSON.stringify({
        id: contentSlug(pack.system, 'gear', it.name),
        system: pack.system, kind: 'gear', name: it.name,
        category: pack.itemCategory, order: 999,
        subtitle: it.description, gear: {},
      }));
      itemIdByName.set(it.name, row.id);
      report.compendiumItems++;
    }

    const toLoot = (it: PackItem): LootItem => {
      const id = crypto.randomUUID();
      const contentId = it.plain ? undefined : itemIdByName.get(it.name);
      if (it.dmNote) lootNotes.set(campaignId, id, it.dmNote);
      return { id, name: it.name, description: it.description, qty: it.qty ?? 1, ...(contentId ? { contentId } : {}) };
    };

    for (const m of pack.maps) {
      const map = maps.create(campaignId, m.name, m.scene);
      report.maps++;
      if (!m.scene && m.grid) {
        const grid: GridConfig = { ...DEFAULT_GRID, hexSize: m.grid.hexSize, cols: m.grid.cols, rows: m.grid.rows };
        maps.setGrid(map.id, grid);
      }
      if (m.spawn) maps.setSpawn(map.id, hexAt(m.spawn));

      const folderIds = new Map<string, string>();
      for (const f of m.folders ?? []) {
        folderIds.set(f.key, worldFolders.create(campaignId, f.name, map.id).id);
        report.folders++;
      }
      const parentFor = (key: string | undefined): string => {
        if (!key) return map.id;
        const id = folderIds.get(key);
        if (!id) throw new Error(`"${m.name}" has no folder "${key}".`);
        return id;
      };

      const characterByKey = new Map<string, string>();
      for (const t of m.tokens ?? []) {
        const entry = npcById(slug(pack.system, t.npc))!;
        const sheet = structuredClone(entry.sheet) as SheetData;
        // The stat block's ability text belongs in the DM's notes, exactly
        // as it does when the DM spawns the creature from the bestiary.
        const abilities = typeof sheet.notes === 'string' ? sheet.notes.trim() : '';
        delete sheet.notes;
        const name = t.name ?? entry.name;
        const character = characters.create(campaignId, null, name, pack.system, sheet);
        characters.setParent(character.id, parentFor(t.folder));
        const note = [t.dmNote, abilities].filter(Boolean).join('\n\n');
        if (note) dmNotes.set(campaignId, character.id, note);
        if (t.key) characterByKey.set(t.key, character.id);
        report.characters++;

        const wild = sheet.wildCard === true;
        const hp = systemFor(pack.system).hp(sheet);
        const hex = hexAt(t.at);
        const token = tokens.create({
          mapId: map.id, characterId: character.id, name, artAssetId: null,
          q: hex.q, r: hex.r, layer: t.hidden ? 'gm' : 'token',
          size: t.size ?? 1.5, shape: wild ? 'hexagon' : 'circle',
          color: t.color ?? '#6c9bd2',
          vision: null, bar: hp.maxHp > 0 ? hp : null, light: null,
        });
        if (sheet.vehicle === true) tokens.update(token.id, { mountable: true, maxRiders: vehicleSeats(sheet) });
        else if (t.mountable) tokens.update(token.id, { mountable: true, maxRiders: 1 });
        report.tokens++;
      }

      for (const c of m.chests ?? []) {
        const hex = hexAt(c.at);
        const chest = mapObjects.create(map.id, 'chest', c.name, c.description, hex.q, hex.r);
        mapObjects.update(chest.id, { items: c.items.map(toLoot), layer: c.hidden ? 'gm' : 'map' });
        report.chests++;
      }

      for (const h of m.handouts ?? []) {
        const handout = handouts.create(campaignId, h.title, h.body, null);
        handouts.update(handout.id, { dmNotesMd: h.dmNotes ?? '', parentId: parentFor(h.folder) });
        report.handouts++;
      }

      for (const t of m.tables ?? []) {
        const table = rollableTables.create(campaignId, t.name);
        rollableTables.update(table.id, {
          items: t.items.map((text) => ({ text, weight: 1 })),
          playersCanRoll: !!t.playersCanRoll,
          parentId: map.id,
        });
        report.tables++;
      }

      for (const c of m.counters ?? []) {
        const counter = counters.create(campaignId, map.id);
        counters.update(counter.id, {
          name: c.name, color: c.color, max: c.max, value: c.value,
          visible: c.visible, allMaps: !!c.allMaps, position: 'top',
        });
        report.counters++;
      }

      for (const s of m.shops ?? []) {
        const keeperId = characterByKey.get(s.keeper);
        if (!keeperId) throw new Error(`"${s.name}" names a keeper, "${s.keeper}", who is not on "${m.name}".`);
        // The campaign's own money, whatever the DM has been using.
        const currency = shops.forCampaign(campaignId)[0]?.currency ?? 'dollars';
        const shop = shops.create(campaignId, s.name, currency);
        shops.update(shop.id, {
          description: s.description,
          items: s.items.map((it) => {
            const contentId = itemIdByName.get(it.name);
            return contentId ? { ...it, contentId } : it;
          }),
          parentId: keeperId,
        });
        report.shops++;
      }
    }
  })();

  return report;
}
