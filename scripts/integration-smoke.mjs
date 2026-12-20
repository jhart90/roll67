// Integration smoke test: two real socket clients (DM + player) against a
// running server. Usage: node scripts/integration-smoke.mjs [baseUrl]
import { io } from 'socket.io-client';

const BASE = process.argv[2] ?? 'http://localhost:3001';

let failures = 0;

function ok(cond, label) {
  if (cond) console.log(`  ✓ ${label}`);
  else {
    failures++;
    console.error(`  ✗ ${label}`);
  }
}

async function api(path, body, token) {
  const res = await fetch(`${BASE}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

async function login(username, password) {
  let r = await api('/api/register', { username, password });
  if (r.status !== 200) r = await api('/api/login', { username, password });
  if (r.status !== 200) throw new Error(`cannot login ${username}: ${JSON.stringify(r.data)}`);
  return r.data;
}

function connect(token) {
  return new Promise((resolve, reject) => {
    const socket = io(BASE, { auth: { token } });
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', (e) => reject(new Error(`socket auth failed: ${e.message}`)));
  });
}

/** Wait for the next event of a type, with timeout. */
function waitFor(socket, event, timeoutMs = 5000, filter = () => true) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`timeout waiting for ${event}`));
    }, timeoutMs);
    function handler(payload) {
      if (!filter(payload)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    }
    socket.on(event, handler);
  });
}

/** Expect NO event of a type within a window. */
function expectSilence(socket, event, ms = 1200, filter = () => true) {
  return new Promise((resolve) => {
    let heard = null;
    function handler(payload) {
      if (filter(payload)) heard = payload;
    }
    socket.on(event, handler);
    setTimeout(() => {
      socket.off(event, handler);
      resolve(heard);
    }, ms);
  });
}

async function main() {
  console.log(`smoke test against ${BASE}`);

  // ---------- auth ----------
  console.log('auth:');
  const dm = await login('testdm', 'test1234');
  const player = await login('testplayer', 'test1234');
  ok(dm.token && player.token, 'both users logged in');

  // ---------- campaign ----------
  console.log('campaign:');
  let camps = (await api('/api/campaigns', undefined, dm.token)).data.campaigns;
  let camp = camps.find((c) => c.role === 'dm');
  if (!camp) {
    camp = (await api('/api/campaigns', { name: 'Smoke Campaign', system: 'dnd5e' }, dm.token)).data.campaign;
    camp.role = 'dm';
  }
  const playerCamps = (await api('/api/campaigns', undefined, player.token)).data.campaigns;
  if (!playerCamps.find((c) => c.id === camp.id)) {
    const inviteCode = camp.inviteCode;
    const join = await api('/api/campaigns/join', { inviteCode }, player.token);
    ok(join.status === 200, 'player joined via invite code');
  } else {
    ok(true, 'player already a member');
  }
  const playerList = (await api('/api/campaigns', undefined, player.token)).data.campaigns;
  ok(playerList.find((c) => c.id === camp.id)?.inviteCode === null, 'invite code hidden from player');

  // ---------- live join ----------
  console.log('live join:');
  const dmSock = await connect(dm.token);
  const dmState = waitFor(dmSock, 'campaignState');
  const dmMap = waitFor(dmSock, 'mapState');
  const dmShopsOnJoin = waitFor(dmSock, 'shops'); // the server auto-pushes the current list on join
  dmSock.emit('joinCampaign', { campaignId: camp.id });
  const dmCampaign = await dmState;
  ok(dmCampaign.campaign.id === camp.id, 'DM got campaign state');

  // Run everything on a dedicated smoke-test map so real campaign maps,
  // geometry and fog are never touched. Restored + deleted at the end.
  dmMap.catch(() => undefined); // original active map state (if any) — unused

  // Delete stale smoke maps from crashed runs (a crash can even leave one
  // as the active map), then create a fresh one and identify it by id.
  // Includes "Smoke Door Memory": a crash partway through that sub-test
  // would otherwise leave it (and its throwaway character) orphaned forever,
  // quietly bloating the campaign a little more with every failed run.
  const staleIds = new Set(
    dmCampaign.maps.filter((x) => x.name === 'Smoke Test Map' || x.name === 'Smoke Annex' || x.name === 'Smoke Door Memory').map((x) => x.id),
  );
  for (const id of staleIds) dmSock.emit('deleteMap', { mapId: id });
  for (const c of dmCampaign.characters.filter((x) => x.name === 'Smoke PC (door memory)')) {
    dmSock.emit('deleteCharacter', { characterId: c.id });
  }
  // Shops have no such crash-survivor cleanup at all today, unlike
  // maps/characters -- a run that crashes anywhere before its own final
  // `deleteShop` calls (near the very end of the script) leaves "Smoke
  // Store"/"Hidden Stall" behind forever. Confirmed by direct DB inspection:
  // dozens had piled up in the dev campaign from historical crashed runs.
  const staleShops = (await dmShopsOnJoin).shops.filter((s) => s.name === 'Smoke Store' || s.name === 'Hidden Stall');
  for (const s of staleShops) dmSock.emit('deleteShop', { shopId: s.id });
  await new Promise((r) => setTimeout(r, 500));

  // The map to restore afterwards: the pre-test active map unless it was a
  // stale smoke map, in which case fall back to the first real map.
  let originalActiveMapId = dmCampaign.campaign.activeMapId;
  if (!originalActiveMapId || staleIds.has(originalActiveMapId)) {
    originalActiveMapId = dmCampaign.maps.find((m) => !staleIds.has(m.id))?.id ?? null;
  }

  const mapList = waitFor(dmSock, 'mapList', 5000, (p) =>
    p.maps.some((m) => m.name === 'Smoke Test Map' && !staleIds.has(m.id)));
  dmSock.emit('createMap', { name: 'Smoke Test Map' });
  const smokeMapId = (await mapList).maps.find((m) => m.name === 'Smoke Test Map' && !staleIds.has(m.id)).id;
  const dmMapPromise = waitFor(dmSock, 'mapState', 5000, (p) => p.map.id === smokeMapId);
  dmSock.emit('switchActiveMap', { mapId: smokeMapId });
  // The DM may have a personal working-map override pinned; explicitly view
  // the smoke map so the test runs there regardless.
  dmSock.emit('viewMap', { mapId: smokeMapId });
  // Likewise the player may have their own personal map pin left over from a
  // previous session/manual test — force them onto the smoke map too, or
  // every vision/movement/targeting assertion below silently runs against
  // whatever map they were actually last pinned to instead.
  dmSock.emit('assignPlayerMap', { userId: player.user.id, mapId: smokeMapId });
  const dmMapState = await dmMapPromise;
  ok(!!dmMapState.map, `DM switched to "${dmMapState.map?.name}"`);
  ok(dmMapState.dmGeometry !== null, 'DM receives walls/doors/lights geometry');
  ok(dmMapState.visible === null, 'DM god mode: no fog');
  const mapId = smokeMapId;

  // ---------- characters & tokens setup ----------
  console.log('characters & tokens:');
  // Dedicated smoke characters (fresh sheets: visionRange 24, darkvision 0)
  // so the test never depends on — or clobbers — real character sheets.
  let chars = dmCampaign.characters;
  for (const c of chars.filter((x) => x.name === 'Smoke PC' || x.name === 'Smoke NPC')) {
    dmSock.emit('deleteCharacter', { characterId: c.id });
  }
  const pcUpsert = waitFor(dmSock, 'characterUpserted', 5000, (p) => p.character.name === 'Smoke PC');
  dmSock.emit('createCharacter', { name: 'Smoke PC', system: camp.system ?? 'dnd5e', ownerUserId: player.user.id });
  const pc = (await pcUpsert).character;
  const npcUpsert = waitFor(dmSock, 'characterUpserted', 5000, (p) => p.character.name === 'Smoke NPC');
  dmSock.emit('createCharacter', { name: 'Smoke NPC', system: camp.system ?? 'dnd5e', ownerUserId: null });
  const npc = (await npcUpsert).character;
  ok(!!pc && !!npc, 'PC and NPC characters exist');

  // Tokens at known positions on the fresh map: PC at (5,5), NPC gm-layer far away.
  dmSock.emit('createToken', { mapId, name: 'Smoke PC', q: 5, r: 5, characterId: pc.id, layer: 'token' });
  const pcToken = (await waitFor(dmSock, 'tokenUpserted', 5000, (p) => p.token.name === 'Smoke PC')).token;
  dmSock.emit('createToken', { mapId, name: 'Smoke NPC', q: 20, r: 10, characterId: npc.id, layer: 'gm' });
  const npcToken = (await waitFor(dmSock, 'tokenUpserted', 5000, (p) => p.token.name === 'Smoke NPC')).token;
  ok(pcToken.layer === 'token' && npcToken.layer === 'gm', 'tokens created on expected layers');

  // ---------- player joins: vision & secrecy ----------
  console.log('player vision & secrecy:');
  const playerSock = await connect(player.token);
  const pMapPromise = waitFor(playerSock, 'mapState');
  playerSock.emit('joinCampaign', { campaignId: camp.id });
  const pMap = await pMapPromise;
  ok(pMap.dmGeometry === null, 'player receives NO wall/light geometry');
  ok(Array.isArray(pMap.visible), 'player has fog data (visible hex set)');
  ok(pMap.visible.length > 0, 'player can see around their token');
  ok(pMap.tokens.some((t) => t.id === pcToken.id), 'player sees own token');
  ok(!pMap.tokens.some((t) => t.id === npcToken.id), 'player does NOT see gm-layer NPC token');

  // ---------- movement permissions ----------
  console.log('movement permissions:');
  const moveOk = waitFor(playerSock, 'tokenMoved', 5000, (p) => p.tokenId === pcToken.id);
  playerSock.emit('moveToken', { tokenId: pcToken.id, q: 6, r: 5 });
  const moved = await moveOk;
  ok(moved.q === 6 && moved.r === 5, 'player moved own token');

  const errPromise = waitFor(playerSock, 'errorMsg');
  playerSock.emit('moveToken', { tokenId: npcToken.id, q: 21, r: 10 });
  const err = await errPromise;
  ok(!!err.message, `player blocked from moving NPC ("${err.message}")`);

  // ---------- gm layer reveal ----------
  console.log('gm layer reveal:');
  // Move goblin next to the player token, still gm layer → stays hidden.
  dmSock.emit('moveToken', { tokenId: npcToken.id, q: 7, r: 5 });
  const silent = await expectSilence(playerSock, 'visionUpdate', 1200, (p) =>
    p.tokens.some((t) => t.id === npcToken.id));
  ok(silent === null, 'gm-layer token stays hidden even when adjacent');

  // Flip to token layer → player's next vision update reveals it.
  const reveal = waitFor(playerSock, 'visionUpdate', 5000, (p) => p.tokens.some((t) => t.id === npcToken.id));
  dmSock.emit('updateToken', { tokenId: npcToken.id, patch: { layer: 'token' } });
  await reveal;
  ok(true, 'NPC revealed when DM moves it to token layer');

  // Hide again for cleanliness.
  dmSock.emit('updateToken', { tokenId: npcToken.id, patch: { layer: 'gm' } });
  await new Promise((r) => setTimeout(r, 300));

  // ---------- walls & doors block vision ----------
  console.log('walls & doors (vision blocking):');
  // Geometry: player token at (6,5). Compute its pixel position from the grid
  // (pointy-top): x = hexSize*sqrt3*(q + r/2), y = hexSize*1.5*r. Any absolute
  // pixel offsets layered on top of px() must be scaled by g.hexSize too --
  // the default grid scale has changed before (40 -> 8) and hard-coded pixel
  // nudges silently drift whole hexes when it does.
  const g = dmMapState.map.grid;
  const SQRT3 = Math.sqrt(3);
  const px = (q, r) => ({
    x: g.hexSize * SQRT3 * (q + r / 2) + g.originX,
    y: g.hexSize * 1.5 * r + g.originY,
  });
  // Player at (6,5); monster on TOKEN layer at (12,5) — 6 hexes east.
  // Wall: vertical line between them at x of (9.5,5), spanning tall.
  const wallX = (px(9, 5).x + px(10, 5).x) / 2;
  const monsterVisible = waitFor(playerSock, 'visionUpdate', 5000, (p) => p.tokens.some((t) => t.name === 'Wall Beast'));
  dmSock.emit('createToken', { mapId, name: 'Wall Beast', q: 12, r: 5, layer: 'token' });
  const beast = (await waitFor(dmSock, 'tokenUpserted', 5000, (p) => p.token.name === 'Wall Beast')).token;
  await monsterVisible;
  ok(true, 'monster on token layer visible in open field');

  // ---------- self-origin AoE shapes never hit the caster ----------
  console.log('AoE self-exclusion:');
  // A cone erupting from the player's own token, aimed at the monster 6 hexes
  // east — regression test for a bug where the caster's own hex counted as
  // "inside" their cone (PHB 204 says a cone's point of origin is excluded).
  const coneReady = waitFor(dmSock, 'characterUpserted', 5000, (p) => p.character.id === pc.id);
  dmSock.emit('updateCharacter', { characterId: pc.id, patch: { attacks: [
    { name: 'Cone Blast', bonus: 0, damage: '3d6', save: 'dex', saveDc: 10, range: 0, aoeShape: 'cone', aoeSize: 60 },
  ] } });
  await coneReady;
  const beastSaveRoll = waitFor(playerSock, 'chatMsg', 5000, (p) => p.msg?.text?.startsWith('Wall Beast')).catch(() => null);
  const selfSaveRoll = expectSilence(playerSock, 'chatMsg', 4000, (p) => /^Smoke PC — /.test(p.msg?.text ?? ''));
  playerSock.emit('castAoe', {
    characterId: pc.id, actionId: 'attack:0', sourceTokenId: pcToken.id,
    originHex: { q: 6, r: 5 }, aimHex: { q: 12, r: 5 }, adv: null,
  });
  const [beastSave, selfSave] = await Promise.all([beastSaveRoll, selfSaveRoll]);
  ok(!!beastSave, 'cone caught the monster in its area');
  ok(selfSave === null, "caster is NOT included in their own cone's save (PHB: point of origin excluded)");

  // A stale/wrong client-reported originHex (e.g. a snapshot from before the
  // caster's token moved) must never let the cone actually originate
  // anywhere but the caster's real, current token position -- regression
  // test for a bug where trusting the client's origin left the caster's own
  // hex sitting dead-center on the line to the target, inside the blast.
  const staleBeastSaveP = waitFor(playerSock, 'chatMsg', 5000, (p) => p.msg?.text?.startsWith('Wall Beast')).catch(() => null);
  const staleSelfSaveP = expectSilence(playerSock, 'chatMsg', 4000, (p) => /^Smoke PC — /.test(p.msg?.text ?? ''));
  playerSock.emit('castAoe', {
    characterId: pc.id, actionId: 'attack:0', sourceTokenId: pcToken.id,
    originHex: { q: 5, r: 5 }, aimHex: { q: 12, r: 5 }, adv: null,
  });
  const [staleBeastSave, staleSelfSave] = await Promise.all([staleBeastSaveP, staleSelfSaveP]);
  ok(!!staleBeastSave, 'cone still catches the monster even with a bogus client-reported origin');
  ok(staleSelfSave === null, 'a wrong client-reported originHex cannot put the caster inside their own cone (server derives origin from the real token position, not the client)');

  // ---------- spell slot upcasting ----------
  console.log('spell slot upcasting:');
  // A 3rd-level spell with no 3rd-level slots left, but a 5th-level slot
  // open -- regression test for a bug where the exact-level-only check
  // rejected the cast outright instead of falling back to a higher slot
  // (5e lets any higher slot cover a lower-level spell).
  const upcastReady = waitFor(dmSock, 'characterUpserted', 5000, (p) => p.character.id === pc.id);
  dmSock.emit('updateCharacter', { characterId: pc.id, patch: {
    spells: [{ name: 'Test Fireball', level: 3, damage: '8d6', save: 'dex', dtype: 'fire', range: 150, aoeShape: 'sphere', aoeSize: 20 }],
    slots3: 1, slotsUsed3: 1, // no 3rd-level slots remaining
    slots5: 1, slotsUsed5: 0, // a 5th-level slot is open
  } });
  await upcastReady;
  // Registered before the emit, not after -- the slot spend broadcasts
  // (characterUpserted) almost immediately, well before the save/damage
  // sequence's chat cards land.
  const upcastSlotsP = waitFor(dmSock, 'characterUpserted', 5000, (p) => p.character.id === pc.id && Number(p.character.sheet.slotsUsed5) === 1).catch(() => null);
  const upcastDamageP = waitFor(playerSock, 'chatMsg', 8000, (p) => p.msg?.text?.includes('Test Fireball') && p.msg.text.includes('damage'));
  const upcastNoErrP = expectSilence(playerSock, 'errorMsg', 2000);
  playerSock.emit('castAoe', {
    characterId: pc.id, actionId: 'spell:0', sourceTokenId: pcToken.id,
    originHex: { q: 6, r: 5 }, aimHex: { q: 12, r: 5 }, adv: null,
  });
  const [upcastSlots, upcastDamage, upcastNoErr] = await Promise.all([upcastSlotsP, upcastDamageP, upcastNoErrP]);
  ok(!!upcastDamage, 'a level-3 spell casts successfully off a higher (5th-level) slot when no 3rd-level slots remain');
  ok(upcastNoErr === null, 'no "no spell slot available" rejection when a higher slot could cover it');
  ok(upcastDamage.msg.text.includes('cast at level 5'), 'the cast is labeled with the slot level actually spent');
  ok(!!upcastSlots, 'the 5th-level slot (not the already-empty 3rd) is the one actually consumed');
  ok(!!upcastSlots && Number(upcastSlots.character.sheet.slotsUsed3) === 1, 'the 3rd-level slot count is untouched, not double-spent');

  // ---------- attack roll posts first; damage is a separate, later card ----------
  console.log('attack/damage timing (to-hit card, then a paced damage card):');
  // A bare token with a tracked HP bar, adjacent to the player, well within
  // range and line of sight -- isolates the timing behavior from any
  // to-hit-vs-AC or line-of-sight mechanics that could otherwise turn this
  // into a miss (no damage card at all) or a rejection.
  const dummyReady = waitFor(dmSock, 'tokenUpserted', 5000, (p) => p.token.name === 'Timing Dummy');
  dmSock.emit('createToken', { mapId, name: 'Timing Dummy', q: 7, r: 5, layer: 'token', bar: { hp: 20, maxHp: 20 } });
  const dummy = (await dummyReady).token;
  // Filter on the VALUE, not just the id: every earlier updateCharacter also
  // echoed a characterUpserted for this same pc to this same socket, and an
  // id-only filter happily consumed one of those instead. The waiter resolved
  // before the Timing Bow existed, the attack then referenced an actionId the
  // character did not have, and the run died waiting for a chat card that was
  // never going to come. (~2 failures in 8 runs.)
  const timingReady = waitFor(dmSock, 'characterUpserted', 5000, (p) => p.character.id === pc.id
    && Array.isArray(p.character.sheet.attacks)
    && p.character.sheet.attacks.some((a) => a.name === 'Timing Bow'));
  dmSock.emit('updateCharacter', { characterId: pc.id, patch: { attacks: [
    { name: 'Timing Bow', bonus: 5, damage: '1d8+3', range: 60 },
  ] } });
  await timingReady;

  // All listeners for this whole exchange registered up front, before the
  // single emit -- the attack card, the (much later) damage card, and the
  // "nothing happened yet" checks all key off the same combatAction.
  const attackCardP = waitFor(playerSock, 'chatMsg', 5000, (p) => p.msg?.text?.includes('Timing Bow'));
  const damageCardP = waitFor(playerSock, 'chatMsg', 8000, (p) => p.msg?.text?.includes('Timing Dummy') && /damage/.test(p.msg.text));
  const tooSoonUpsert = expectSilence(dmSock, 'tokenUpserted', 1500, (p) => p.token.id === dummy.id);
  const tooSoonFloat = expectSilence(playerSock, 'hpFloat', 1500, (p) => p.tokenId === dummy.id);
  playerSock.emit('combatAction', { characterId: pc.id, actionId: 'attack:0', sourceTokenId: pcToken.id, targetTokenId: dummy.id, adv: null });
  await attackCardP;
  ok(true, 'the attack (to-hit) roll posts its own chat card immediately');
  const [su, sf] = await Promise.all([tooSoonUpsert, tooSoonFloat]);
  ok(su === null, 'target HP does not change while the attack roll is still animating');
  ok(sf === null, 'no floating damage number appears while the attack roll is still animating');
  const damageCard = await damageCardP;
  ok(!damageCard.msg.text.includes('HIT'), "the damage roll is its own later card, not a restatement of the attack roll's HIT/MISS line");
  // Laid out as rows: what was rolled, what it was rolled against, what it
  // did, where that leaves the target.
  const dmgRows = damageCard.msg.text.split('\n');
  console.log(dmgRows.map((r) => `      | ${r}`).join('\n'));
  ok(dmgRows.length >= 3, `the damage card is broken into rows (${dmgRows.length})`);
  ok(/damage roll$|damage roll \(/.test(dmgRows[0]), 'row 1 names whose roll it is');
  ok(dmgRows[1].startsWith('vs. Timing Dummy'), 'row 2 names the target');
  ok(/\d+ damage/.test(dmgRows[2]), 'row 3 is the damage dealt');
  const applied = await waitFor(dmSock, 'tokenUpserted', 3500, (p) => p.token.id === dummy.id && p.token.bar.hp < 20).catch(() => null);
  ok(!!applied, "target HP changes once the damage roll's own dice have settled (+1s pause)");

  // ---------- flat-amount (no-dice) spells ----------
  console.log('flat-amount spells:');
  // Heal has a fixed 70 (no dice) -- it must still be a castable, targeted
  // action whose amount auto-applies to the picked target, not silently
  // vanish from the action list (the old dice-only filter dropped it).
  const healReady = waitFor(dmSock, 'characterUpserted', 5000, (p) => p.character.id === pc.id);
  dmSock.emit('updateCharacter', { characterId: pc.id, patch: {
    spells: [{ name: 'Test Heal', level: 6, effect: 'heal', damage: '70', range: 60 }],
    slots6: 1, slotsUsed6: 0,
  } });
  await healReady;
  const healCardP = waitFor(playerSock, 'chatMsg', 5000, (p) => p.msg?.text?.includes('Test Heal'));
  const healErrP = expectSilence(playerSock, 'errorMsg', 2000);
  const healedP = waitFor(dmSock, 'tokenUpserted', 8000, (p) => p.token.id === dummy.id && p.token.bar.hp === 20);
  playerSock.emit('combatAction', { characterId: pc.id, actionId: 'spell:0', sourceTokenId: pcToken.id, targetTokenId: dummy.id, adv: null });
  const [healCard, healErr] = await Promise.all([healCardP, healErrP]);
  ok(!!healCard, 'a flat-70 heal spell resolves as a targeted action (no dice required)');
  ok(healErr === null, 'the flat heal casts without error');
  const healed = await healedP.catch(() => null);
  ok(!!healed, "the flat heal's HP auto-applies to the damaged target (bar restored to full, capped at max)");

  // ---------- condition-inflicting spells + concentration linkage ----------
  console.log('condition spells:');
  // Deterministic setup: caster spell DC 24 (INT 30, level 17 => 8+6+10),
  // target WIS 1 (1d20-5 <= 15) -- the save can never pass. The NPC token
  // must be on the token layer so the player can target it.
  const npcVisibleAgain = waitFor(playerSock, 'visionUpdate', 5000, (p) => p.tokens.some((t) => t.id === npcToken.id));
  dmSock.emit('updateToken', { tokenId: npcToken.id, patch: { layer: 'token' } });
  await npcVisibleAgain;
  const npcWeak = waitFor(dmSock, 'characterUpserted', 5000, (p) => p.character.id === npc.id && p.character.sheet.wis === 1);
  dmSock.emit('updateCharacter', { characterId: npc.id, patch: { wis: 1 } });
  await npcWeak;
  const casterReady = waitFor(dmSock, 'characterUpserted', 5000, (p) => p.character.id === pc.id && p.character.sheet.int === 30);
  dmSock.emit('updateCharacter', { characterId: pc.id, patch: {
    int: 30, level: 17, spellAbility: 'int',
    spells: [{ name: 'Test Hold', level: 2, save: 'wis', onSave: 'negate', condition: 'paralyzed', conc: true, range: 60 }],
    slots2: 2, slotsUsed2: 0,
  } });
  await casterReady;

  // Cast: expect the (guaranteed-failed) save card, then the paralyzed
  // condition landing on the NPC's sheet once the save die settles.
  const holdSaveP = waitFor(playerSock, 'chatMsg', 6000, (p) => p.msg?.text?.includes('Test Hold') && p.msg.text.includes('FAIL'));
  const paralyzedP = waitFor(dmSock, 'characterUpserted', 10000, (p) => p.character.id === npc.id && (p.character.sheet.conditions ?? []).includes('paralyzed'));
  // Status changes post as a single combined line naming the cause.
  // The wording moved when conditions became coloured cards: the cause used to
  // be appended as "by X" and is now the card's own note, after an em dash.
  const statusLineP = waitFor(playerSock, 'chatMsg', 10000, (p) => p.msg?.text?.includes('is now Paralyzed') && p.msg.text.includes('Test Hold'));
  playerSock.emit('combatAction', { characterId: pc.id, actionId: 'spell:0', sourceTokenId: pcToken.id, targetTokenId: npcToken.id, adv: null });
  ok(!!(await holdSaveP), 'a condition-only spell resolves as a targeted save (no damage roll needed)');
  ok(!!(await paralyzedP), "the failed save inflicts the spell's condition on the target's sheet");
  ok(!!(await statusLineP), 'the inflicted condition posts a combined status chat line with cause');

  // Concentration linkage: the caster clearing their concentration lifts the
  // condition from the target automatically.
  const unparalyzedP = waitFor(dmSock, 'characterUpserted', 6000, (p) => p.character.id === npc.id && !(p.character.sheet.conditions ?? []).includes('paralyzed'));
  const releaseLineP = waitFor(playerSock, 'chatMsg', 6000, (p) => p.msg?.text?.includes('no longer') && p.msg.text.includes('Paralyzed') && p.msg.text.includes('Test Hold ending'));
  playerSock.emit('updateCharacter', { characterId: pc.id, patch: { concentration: '' } });
  ok(!!(await unparalyzedP), "ending the caster's concentration removes the condition it was maintaining");
  ok(!!(await releaseLineP), 'the release posts a combined status chat line with cause');

  // ---------- token bar <-> character sheet HP write-through ----------
  console.log('token bar / sheet HP sync:');
  // A DM editing a linked token's HP bar (the token inspector) must land on
  // the character SHEET (the authoritative record), which then mirrors back
  // onto the bar — regression test for the two silently drifting apart.
  const sheetHpP = waitFor(dmSock, 'characterUpserted', 5000, (p) => p.character.id === pc.id && p.character.sheet.hp === 7 && p.character.sheet.maxHp === 55);
  const barMirrorP = waitFor(dmSock, 'tokenUpserted', 5000, (p) => p.token.id === pcToken.id && p.token.bar?.hp === 7 && p.token.bar?.maxHp === 55);
  dmSock.emit('updateToken', { tokenId: pcToken.id, patch: { bar: { hp: 7, maxHp: 55 } } });
  await Promise.all([sheetHpP, barMirrorP]);
  ok(true, "editing a linked token's HP bar writes through to the character sheet and mirrors back to the bar");
  // And the reverse: a sheet HP edit mirrors onto the token bar (existing path).
  const barFromSheetP = waitFor(dmSock, 'tokenUpserted', 5000, (p) => p.token.id === pcToken.id && p.token.bar?.hp === 20);
  dmSock.emit('updateCharacter', { characterId: pc.id, patch: { hp: 20 } });
  await barFromSheetP;
  ok(true, 'a sheet HP edit mirrors onto the token bar');

  // ---------- painted terrain ----------
  // Both painted sets ride the SAME mapEdited broadcast, and the client keys
  // off whichever field is present. 'blocked' once reached the client and was
  // dropped by the map reducer, so painting inaccessible terrain looked dead
  // until a reload — these pin that both fields actually make the trip.
  console.log('terrain paint:');
  const roughEdit = waitFor(dmSock, 'mapEdited', 5000, (p) => Array.isArray(p.terrain));
  dmSock.emit('setTerrain', { mapId, terrain: [1, 2, 3] });
  ok((await roughEdit).terrain.length === 3, 'painting difficult terrain broadcasts the hexes');

  const blockedEdit = waitFor(dmSock, 'mapEdited', 5000, (p) => Array.isArray(p.blocked));
  dmSock.emit('setTerrain', { mapId, blocked: [4, 5] });
  ok((await blockedEdit).blocked.length === 2, 'painting inaccessible terrain broadcasts the hexes');

  // Erasing is the same call with the survivors — the brush diffs client-side,
  // so an empty set has to round-trip as cleanly as a full one.
  const blockedErased = waitFor(dmSock, 'mapEdited', 5000, (p) => Array.isArray(p.blocked) && p.blocked.length === 0);
  dmSock.emit('setTerrain', { mapId, blocked: [] });
  await blockedErased;
  ok(true, 'erasing inaccessible terrain clears it');
  // Painting one set must not disturb the other.
  const stillRough = waitFor(dmSock, 'mapEdited', 5000, (p) => Array.isArray(p.blocked));
  dmSock.emit('setTerrain', { mapId, blocked: [7] });
  await stillRough;
  const bothMap = waitFor(dmSock, 'mapState', 5000, (p) => p.map.id === mapId);
  dmSock.emit('viewMap', { mapId });
  const painted = (await bothMap).map;
  ok(painted.terrain.length === 3 && painted.blocked.length === 1,
    `the two painted sets are independent (rough ${painted.terrain.length}, blocked ${painted.blocked.length})`);
  dmSock.emit('setTerrain', { mapId, terrain: [], blocked: [] });
  await new Promise((r) => setTimeout(r, 200));

  // Drop a long wall between player and monster.
  const wallGone = waitFor(playerSock, 'visionUpdate', 5000, (p) => !p.tokens.some((t) => t.id === beast.id));
  const wallEdit = waitFor(dmSock, 'mapEdited', 5000, (p) => !!p.walls);
  dmSock.emit('upsertWall', {
    mapId,
    wall: { points: [{ x: wallX, y: px(6, 0).y - 100 }, { x: wallX, y: px(6, 12).y + 100 }] },
  });
  const wallUpdate = await wallGone;
  ok(true, 'wall hides the monster from the player');
  // Light-mode maps also get a smooth, wall-accurate polygon for the fog
  // edge alongside the hex sets -- not tested for exact shape here (that's
  // shared/test/visibilityPolygon.test.ts's job), just that the wiring
  // actually delivers a real point list to the player.
  ok(
    Array.isArray(wallUpdate.visiblePolygons) && wallUpdate.visiblePolygons.length > 0
      && wallUpdate.visiblePolygons[0].length > 0
      && typeof wallUpdate.visiblePolygons[0][0].x === 'number'
      && typeof wallUpdate.visiblePolygons[0][0].y === 'number',
    'smooth visibility polygon reaches the player on a light-mode map',
  );
  const wallId = ((await wallEdit).walls ?? []).at(-1)?.id;

  // Replace a middle chunk of wall with a closed door: build the stubs and
  // the closed door first, THEN remove the long wall (no transient gap).
  // Stubs must span the WHOLE map height (rows*1.5*hexSize) or movement can
  // legitimately path around their ends.
  const mapBottom = g.rows * 1.5 * g.hexSize + 200;
  const doorTop = { x: wallX, y: px(12, 5).y - 30 };
  const doorBottom = { x: wallX, y: px(12, 5).y + 30 };
  dmSock.emit('upsertWall', { mapId, wall: { points: [{ x: wallX, y: -200 }, doorTop] } });
  dmSock.emit('upsertWall', { mapId, wall: { points: [doorBottom, { x: wallX, y: mapBottom }] } });
  dmSock.emit('upsertDoor', { mapId, door: { a: doorTop, b: doorBottom, open: false } });
  await new Promise((r) => setTimeout(r, 300));
  dmSock.emit('deleteWall', { mapId, wallId });
  const stillHidden = await expectSilence(playerSock, 'visionUpdate', 1200, (p) =>
    p.tokens.some((t) => t.id === beast.id));
  ok(stillHidden === null, 'closed door still hides the monster');

  // ---------- preview broadcasts are scoped by line of sight, too ----------
  console.log('preview visibility scoping:');
  // A second player, far on the other side of the wall (well away from the
  // door gap) who genuinely cannot see the caster right now -- the negative
  // control for the AOE_PREVIEW / TARGET_PREVIEW fix: a caster's live aim
  // must never leak to someone who couldn't otherwise spot them.
  const player2 = await login('testplayer2', 'test1234');
  const player2Camps = (await api('/api/campaigns', undefined, player2.token)).data.campaigns;
  if (!player2Camps.find((c) => c.id === camp.id)) {
    await api('/api/campaigns/join', { inviteCode: camp.inviteCode }, player2.token);
  }
  dmSock.emit('assignPlayerMap', { userId: player2.user.id, mapId });
  for (const c of dmCampaign.characters.filter((x) => x.name === 'Smoke PC2')) {
    dmSock.emit('deleteCharacter', { characterId: c.id });
  }
  const pc2Upsert = waitFor(dmSock, 'characterUpserted', 5000, (p) => p.character.name === 'Smoke PC2');
  dmSock.emit('createCharacter', { name: 'Smoke PC2', system: camp.system ?? 'dnd5e', ownerUserId: player2.user.id });
  const pc2 = (await pc2Upsert).character;
  const pc2TokenReady = waitFor(dmSock, 'tokenUpserted', 5000, (p) => p.token.name === 'Smoke PC2');
  dmSock.emit('createToken', { mapId, name: 'Smoke PC2', q: 15, r: 1, characterId: pc2.id, layer: 'token' });
  await pc2TokenReady;

  const player2Sock = await connect(player2.token);
  const p2MapReady = waitFor(player2Sock, 'mapState');
  player2Sock.emit('joinCampaign', { campaignId: camp.id });
  await p2MapReady;
  // Confirm the setup is a valid negative control before trusting silence below.
  const p2SeesCaster = await expectSilence(player2Sock, 'visionUpdate', 800, (p) => p.tokens.some((t) => t.id === pcToken.id));
  ok(p2SeesCaster === null, 'setup check: player2 cannot see the caster yet (behind the wall)');

  const dmSeesAoe = waitFor(dmSock, 'aoePreviewShown', 3000, (p) => p.userId === player.user.id).catch(() => null);
  const p2SilentAoe = expectSilence(player2Sock, 'aoePreviewShown', 1200, (p) => p.userId === player.user.id);
  playerSock.emit('aoePreview', {
    sourceTokenId: pcToken.id, shape: 'sphere', sizeFt: 10, originHex: { q: 6, r: 5 }, aimHex: { q: 7, r: 5 }, active: true,
  });
  const [dmAoe, p2Aoe] = await Promise.all([dmSeesAoe, p2SilentAoe]);
  ok(!!dmAoe, "DM (always-visible) receives the caster's live AoE preview");
  ok(p2Aoe === null, 'a player who cannot see the caster does NOT receive their live AoE preview');
  playerSock.emit('aoePreview', {
    sourceTokenId: pcToken.id, shape: 'sphere', sizeFt: 10, originHex: { q: 6, r: 5 }, aimHex: { q: 7, r: 5 }, active: false,
  });

  const dmSeesTarget = waitFor(dmSock, 'targetPreviewShown', 3000, (p) => p.userId === player.user.id).catch(() => null);
  const p2SilentTarget = expectSilence(player2Sock, 'targetPreviewShown', 1200, (p) => p.userId === player.user.id);
  playerSock.emit('targetPreview', { sourceTokenId: pcToken.id, rangeFt: 60, effect: 'damage', label: 'Sniper Bow', active: true });
  const [dmTarget, p2Target] = await Promise.all([dmSeesTarget, p2SilentTarget]);
  ok(!!dmTarget, "DM receives the caster's live single-target preview");
  ok(p2Target === null, 'a player who cannot see the caster does NOT receive their live target preview');
  playerSock.emit('targetPreview', { sourceTokenId: pcToken.id, rangeFt: 60, effect: 'damage', label: 'Sniper Bow', active: false });

  dmSock.emit('assignPlayerMap', { userId: player2.user.id, mapId: null });
  dmSock.emit('deleteCharacter', { characterId: pc2.id });
  player2Sock.close();

  // ---------- line of sight blocks targeting, independent of range ----------
  console.log('line of sight on attacks:');
  // A long-range weapon so range is never the limiting factor — only LOS. A
  // second, AoE-shaped "attack" (mirrors a breath weapon) tests the same
  // gate for CAST_AOE: a sphere aimed straight at the hidden monster.
  const attackReady = waitFor(dmSock, 'characterUpserted', 5000, (p) => p.character.id === pc.id);
  dmSock.emit('updateCharacter', { characterId: pc.id, patch: { attacks: [
    { name: 'Sniper Bow', bonus: 5, damage: '1d8+3', range: 500 },
    { name: 'Sphere Blast', bonus: 0, damage: '2d6', save: 'dex', saveDc: 10, range: 500, aoeShape: 'sphere', aoeSize: 10 },
  ] } });
  await attackReady;
  const losBlocked = waitFor(playerSock, 'errorMsg', 3000).catch(() => null);
  playerSock.emit('combatAction', { characterId: pc.id, actionId: 'attack:0', sourceTokenId: pcToken.id, targetTokenId: beast.id, adv: null });
  const losErr = await losBlocked;
  ok(!!losErr?.message && /sight/i.test(losErr.message), `attack through a closed door is rejected for lack of line of sight ("${losErr?.message}")`);

  const aoeBlocked = waitFor(playerSock, 'errorMsg', 3000).catch(() => null);
  playerSock.emit('castAoe', {
    characterId: pc.id, actionId: 'attack:1', sourceTokenId: pcToken.id,
    originHex: { q: 6, r: 5 }, aimHex: { q: 12, r: 5 }, adv: null,
  });
  const aoeErr = await aoeBlocked;
  ok(!!aoeErr?.message && /sight/i.test(aoeErr.message), `AoE aimed at a hidden target through a closed door is rejected for lack of line of sight ("${aoeErr?.message}")`);

  // Door id arrives via dm mapEdited.
  dmSock.emit('joinCampaign', { campaignId: camp.id }); // refresh dm state
  const dmMap2 = await waitFor(dmSock, 'mapState');
  const door = dmMap2.dmGeometry.doors.at(-1);

  // Movement vs the wall/closed door, both halves of the rule. IN COMBAT a
  // player is always held up on the near side. OUT of combat they may travel
  // straight onto ground they personally remember, walls included — and this
  // stretch was explored earlier in the script (in daylight, before the door
  // existed), so it is remembered ground.
  const homeHex = { q: 6, r: 5 };
  dmSock.emit('initSetActive', { active: true });
  await new Promise((r) => setTimeout(r, 400));
  const heldMove = waitFor(playerSock, 'tokenMoved', 2500, (p) => p.tokenId === pcToken.id).catch(() => null);
  playerSock.emit('moveToken', { tokenId: pcToken.id, q: 13, r: 5 });
  const held = await heldMove;
  ok(!held || held.q < 10, `in combat the player is stopped before the wall (landed at q${held ? held.q : '=held in place'})`);

  dmSock.emit('initSetActive', { active: false });
  await new Promise((r) => setTimeout(r, 400));
  // `drag: true` marks a drag-and-drop; a bare move is a WASD step, which
  // always collides with walls.
  const travelMove = waitFor(playerSock, 'tokenMoved', 2500, (p) => p.tokenId === pcToken.id).catch(() => null);
  playerSock.emit('moveToken', { tokenId: pcToken.id, q: 13, r: 5, drag: true });
  const travelled = await travelMove;
  ok(travelled?.q === 13, `out of combat a DRAG crosses the wall onto remembered ground (landed at q${travelled ? travelled.q : '=held'})`);

  const stepMove = waitFor(playerSock, 'tokenMoved', 2000, (p) => p.tokenId === pcToken.id).catch(() => null);
  playerSock.emit('moveToken', { tokenId: pcToken.id, q: 6, r: 5 }); // back through the wall on foot
  const stepped = await stepMove;
  // The wall sits between q9 and q10, so a step from the east is held at q10
  // — the near side. What matters is that it never reaches q6 beyond it.
  ok(!stepped || stepped.q >= 10, `WASD walking never crosses the wall, remembered or not (landed at q${stepped ? stepped.q : '=held in place'})`);
  // Put them back where the rest of the script expects them.
  dmSock.emit('moveToken', { tokenId: pcToken.id, ...homeHex });
  await new Promise((r) => setTimeout(r, 400));

  // DM opens the door -> monster appears to the player.
  const revealed = waitFor(playerSock, 'visionUpdate', 5000, (p) => p.tokens.some((t) => t.id === beast.id));
  dmSock.emit('toggleDoor', { mapId, doorId: door.id });
  await revealed;
  ok(true, 'opening the door reveals the monster');

  // Same attack, same range, only the door state changed -> now resolves
  // (chat roll posted) instead of an "out of sight" error. The to-hit card
  // is the one to wait for: it posts immediately, hit or miss, and carries
  // the weapon in `actionName` (the card TEXT is just "X attacks Y with" --
  // the damage card is the only one whose text names the weapon, it lands
  // only on a hit, and only after the ~3s dice-settle pause).
  const losOpenRoll = waitFor(playerSock, 'chatMsg', 8000, (p) => p.msg?.actionName === 'Sniper Bow' && /HIT|MISS/.test(p.msg?.outcomeNote ?? '')).catch(() => null);
  const losOpenErr = waitFor(playerSock, 'errorMsg', 1500).catch(() => null);
  playerSock.emit('combatAction', { characterId: pc.id, actionId: 'attack:0', sourceTokenId: pcToken.id, targetTokenId: beast.id, adv: null });
  const [openRoll, openErr] = await Promise.all([losOpenRoll, losOpenErr]);
  ok(!!openRoll && !openErr, 'the same attack resolves once the door is open (line of sight restored)');
  // Drain this attack's own (now-delayed) damage card too, if a hit produces
  // one -- otherwise it could linger and be mistaken by a later, more
  // loosely-filtered chatMsg listener (e.g. the plain "any roll" check
  // further down). Registered after the fact is safe here: the damage card
  // (if any) always lands well after this attack's own roll card, never
  // before it, so there's no risk of it having already arrived unheard.
  await waitFor(playerSock, 'chatMsg', 8000, (p) => p.msg?.text?.includes('Sniper Bow') && /damage/.test(p.msg.text)).catch(() => null);

  // With the door open the same move is legal.
  const moveThrough = waitFor(playerSock, 'tokenMoved', 5000, (p) => p.tokenId === pcToken.id && p.q === 10);
  playerSock.emit('moveToken', { tokenId: pcToken.id, q: 10, r: 5 });
  await moveThrough;
  ok(true, 'player walks through the open door');
  const moveHome = waitFor(playerSock, 'tokenMoved', 5000, (p) => p.tokenId === pcToken.id && p.q === 6);
  playerSock.emit('moveToken', { tokenId: pcToken.id, q: 6, r: 5 });
  await moveHome;

  // Player got doorState + knows the door now.
  const playerDoorKnown = await waitFor(playerSock, 'visionUpdate', 5000, (p) =>
    p.knownDoors.some((x) => x.id === door.id)).catch(() => null);
  ok(playerDoorKnown !== null, 'door is in player knownDoors once seen');

  // ---------- discovered doors stay known after losing sight of them ----------
  console.log('door memory:');
  // Isolated on its own brand-new map: `explored`/door-memory are cached per
  // (user, map), so a fresh map guarantees zero pre-existing exploration --
  // including from 'light' mode's own unbounded reach, tested above, which
  // would otherwise make it hard to find any spot the player hasn't already
  // raycast-explored simply by having stood somewhere on the party map.
  // Dark lighting + a zero-vision token means the ONLY way this player can
  // ever learn about a door here is the "close enough to touch it" rule
  // (never the raycast-based visible/fade set), isolating exactly the path
  // this feature depends on.
  const memMapReady = waitFor(dmSock, 'mapList', 5000, (p) => p.maps.some((m) => m.name === 'Smoke Door Memory'));
  dmSock.emit('createMap', { name: 'Smoke Door Memory' });
  const memMapId = (await memMapReady).maps.find((m) => m.name === 'Smoke Door Memory').id;
  dmSock.emit('setGridConfig', { mapId: memMapId, grid: { lighting: 'dark' } });

  const memApproachSpot = { q: 5, r: 5 };
  const memDoorSpot = px(5, 10); // 5 hexes from the approach spot -- right at DOOR_DISCOVERY_RADIUS
  const memAwaySpot = { q: 5, r: 20 };

  // A dedicated throwaway character/token -- not the shared `pc` the rest of
  // this script uses for shops/directory/initiative/etc. below -- so this
  // detour can't leave any trace on state those later checks depend on.
  const memCharUpsert = waitFor(dmSock, 'characterUpserted', 5000, (p) => p.character.name === 'Smoke PC (door memory)');
  dmSock.emit('createCharacter', { name: 'Smoke PC (door memory)', system: camp.system ?? 'dnd5e', ownerUserId: player.user.id });
  const memChar = (await memCharUpsert).character;

  const memTokenReady = waitFor(dmSock, 'tokenUpserted', 5000, (p) => p.token.name === 'Smoke PC (door memory)');
  dmSock.emit('createToken', {
    mapId: memMapId, name: 'Smoke PC (door memory)', characterId: memChar.id, layer: 'token',
    q: memApproachSpot.q, r: memApproachSpot.r, vision: { visionRange: 0, darkvision: 0 },
  });
  const memToken = (await memTokenReady).token;

  const memAssigned = waitFor(playerSock, 'mapState', 5000, (p) => p.map.id === memMapId);
  dmSock.emit('assignPlayerMap', { userId: player.user.id, mapId: memMapId });
  await memAssigned;

  // Both waiters registered before the single emit: mapEdited (to the DM)
  // and visionUpdate (to the player, via syncMapVision) go out back to back
  // in the same server tick, so registering the player-side listener only
  // after awaiting the DM's confirmation risks missing an event that
  // already arrived.
  const memDoorEdit = waitFor(dmSock, 'mapEdited', 5000, (p) => !!p.doors);
  const memDiscoveredWait = waitFor(playerSock, 'visionUpdate', 5000, () => true);
  dmSock.emit('upsertDoor', {
    mapId: memMapId, door: { a: { x: memDoorSpot.x, y: memDoorSpot.y - 20 }, b: { x: memDoorSpot.x, y: memDoorSpot.y + 20 }, open: false },
  });
  const [memDoorEditResult, memDiscovered] = await Promise.all([memDoorEdit, memDiscoveredWait]);
  const memDoor = memDoorEditResult.doors.at(-1);
  const memEntry = memDiscovered.knownDoors.find((x) => x.id === memDoor.id);
  ok(!!memEntry && memEntry.open === false, 'a door only reachable via proximity (never real sight) is still discovered, closed');

  const memAway = waitFor(playerSock, 'tokenMoved', 5000, (p) => p.tokenId === memToken.id && p.q === memAwaySpot.q && p.r === memAwaySpot.r);
  const memStillKnownWait = waitFor(playerSock, 'visionUpdate', 5000, () => true);
  dmSock.emit('moveToken', { tokenId: memToken.id, q: memAwaySpot.q, r: memAwaySpot.r });
  const [, memStillKnown] = await Promise.all([memAway, memStillKnownWait]);
  const memAwayEntry = memStillKnown.knownDoors.find((x) => x.id === memDoor.id);
  ok(!!memAwayEntry && memAwayEntry.open === false, 'door remains known after walking far out of range, in its last-seen (closed) state');

  // DM opens it while the player is far away -- memory should NOT live-update
  // to reflect a state the player never actually observed.
  const dmToggled = waitFor(dmSock, 'doorState', 3000, (p) => p.doorId === memDoor.id);
  const memFrozenWait = waitFor(playerSock, 'visionUpdate', 5000, () => true);
  dmSock.emit('toggleDoor', { mapId: memMapId, doorId: memDoor.id });
  await dmToggled;
  const memFrozenUpdate = await memFrozenWait;
  const memFrozenEntry = memFrozenUpdate.knownDoors.find((x) => x.id === memDoor.id);
  ok(!!memFrozenEntry && memFrozenEntry.open === false, "memory stays frozen at last-seen state -- doesn't silently track live changes the player can't see");

  // Walking back within range refreshes the remembered snapshot.
  const memBack = waitFor(playerSock, 'tokenMoved', 5000, (p) => p.tokenId === memToken.id && p.q === memApproachSpot.q && p.r === memApproachSpot.r);
  const memRefreshedWait = waitFor(playerSock, 'visionUpdate', 5000, (p) =>
    p.knownDoors.find((x) => x.id === memDoor.id)?.open === true);
  dmSock.emit('moveToken', { tokenId: memToken.id, q: memApproachSpot.q, r: memApproachSpot.r });
  const [, memRefreshed] = await Promise.all([memBack, memRefreshedWait]);
  ok(memRefreshed.knownDoors.find((x) => x.id === memDoor.id).open === true, 'rediscovering the door refreshes memory to its current (open) state');

  // Cleanup: back to the party map, drop the temp character/token/map entirely.
  const memRestored = waitFor(playerSock, 'mapState', 5000, (p) => p.map.id === mapId);
  dmSock.emit('assignPlayerMap', { userId: player.user.id, mapId: null });
  await memRestored;
  dmSock.emit('deleteToken', { tokenId: memToken.id });
  dmSock.emit('deleteCharacter', { characterId: memChar.id });
  dmSock.emit('deleteMap', { mapId: memMapId });
  await new Promise((r) => setTimeout(r, 300));

  // ---------- gate (always see-through, still blocks movement) ----------
  console.log('gate:');
  // The core behavior (never blocks sight, still blocks movement when
  // closed) is unit-tested directly in shared/test/fov.test.ts and
  // movement.test.ts; this only checks the type field survives the real
  // server round trip -- upsert, persisted geometry, and toggle.
  const gateEdit = waitFor(dmSock, 'mapEdited', 5000, (p) => !!p.doors);
  dmSock.emit('upsertDoor', {
    mapId, door: { a: { x: -500, y: -500 }, b: { x: -500, y: -480 }, open: false, type: 'gate' },
  });
  const gateDoors = (await gateEdit).doors ?? [];
  const gate = gateDoors.find((x) => x.type === 'gate');
  ok(!!gate && gate.open === false, 'gate upserted with type persisted');

  const gateToggled = waitFor(dmSock, 'doorState', 3000, (p) => p.doorId === gate?.id);
  dmSock.emit('toggleDoor', { mapId, doorId: gate.id });
  const toggled = await gateToggled;
  ok(toggled.open === true, 'gate toggles open/closed exactly like a regular door');
  dmSock.emit('deleteDoor', { mapId, doorId: gate.id });
  await new Promise((r) => setTimeout(r, 300));

  // ---------- door locking ----------
  console.log('door locks:');
  // Right next to the player's own token (6,5) so canReachDoor's 2-hex
  // proximity check always passes -- only the lock itself should block them.
  // Offsets are scaled by hexSize (NOT absolute pixels) so the door's
  // midpoint still resolves to a hex adjacent to (6,5) whatever the map's
  // grid scale is -- a hard-coded 40px offset spans 3+ hexes on small grids.
  const lockSpot = px(6, 5);
  const lockDoorEdit = waitFor(dmSock, 'mapEdited', 5000, (p) => !!p.doors);
  dmSock.emit('upsertDoor', {
    mapId, door: { a: { x: lockSpot.x - g.hexSize / 2, y: lockSpot.y - g.hexSize }, b: { x: lockSpot.x + g.hexSize / 2, y: lockSpot.y - g.hexSize }, open: false, locked: true, keyName: 'Brass Key' },
  });
  const lockDoors = (await lockDoorEdit).doors ?? [];
  const lockDoor = lockDoors.find((x) => x.locked);
  ok(!!lockDoor && lockDoor.keyName === 'Brass Key', 'locked door persisted with its named key');

  const deniedErr = waitFor(playerSock, 'errorMsg', 3000).catch(() => null);
  playerSock.emit('toggleDoor', { mapId, doorId: lockDoor.id });
  const denied = await deniedErr;
  ok(!!denied?.message && /locked/i.test(denied.message) && denied.message.includes('Brass Key'), `player without the key is refused ("${denied?.message}")`);

  const keyGiven = waitFor(dmSock, 'characterUpserted', 5000, (p) => p.character.id === pc.id && p.character.sheet.inventory?.some((r) => r.name === 'Brass Key'));
  dmSock.emit('updateCharacter', { characterId: pc.id, patch: { inventory: [{ name: 'Brass Key', qty: 1 }] } });
  await keyGiven;
  const lockOpened = waitFor(dmSock, 'doorState', 3000, (p) => p.doorId === lockDoor.id);
  playerSock.emit('toggleDoor', { mapId, doorId: lockDoor.id });
  const opened = await lockOpened;
  ok(opened.open === true, 'player holding the matching key item opens the locked door');
  dmSock.emit('deleteDoor', { mapId, doorId: lockDoor.id });
  dmSock.emit('updateCharacter', { characterId: pc.id, patch: { inventory: [] } });

  // ---------- wall overwrite (split) ----------
  console.log('wall overwrite:');
  // Draw a 3-point solid wall A→B→C, then place a 2-point window segment whose
  // both endpoints land on segment A→B. The server should split the original
  // wall into "before" (A→P1) and "after" (P2→B→C) parts, and the window sits
  // in the gap seamlessly.
  const owA = { x: 100, y: 500 };
  const owB = { x: 300, y: 500 };
  const owC = { x: 300, y: 700 };
  const owWallEdit = waitFor(dmSock, 'mapEdited', 5000, (p) => !!p.walls);
  dmSock.emit('upsertWall', { mapId, wall: { points: [owA, owB, owC], type: 'solid' } });
  const owWalls1 = (await owWallEdit).walls ?? [];
  const owSolid = owWalls1.find((w) => w.points.length === 3 && w.type === 'solid'
    && Math.abs(w.points[0].x - owA.x) < 3 && Math.abs(w.points[2].y - owC.y) < 3);
  ok(!!owSolid, 'base solid wall created for overwrite test');

  // Place a window from (150,500) to (250,500) — both on the A→B segment.
  const owP1 = { x: 150, y: 500 };
  const owP2 = { x: 250, y: 500 };
  const owSplitEdit = waitFor(dmSock, 'mapEdited', 5000, (p) => !!p.walls);
  dmSock.emit('upsertWall', { mapId, wall: { points: [owP1, owP2], type: 'window' } });
  const owWalls2 = (await owSplitEdit).walls ?? [];

  // The original solid wall should be gone; in its place we expect:
  // 1. A "before" solid wall ending at P1
  // 2. An "after" solid wall starting at P2 and continuing to C
  // 3. The new window segment from P1→P2
  const owWindow = owWalls2.find((w) => w.type === 'window' && w.points.length === 2);
  ok(!!owWindow, 'window segment was created');
  const owBefore = owWalls2.find((w) => w.type === 'solid' && w.points.length === 2
    && Math.abs(w.points[0].x - owA.x) < 3 && Math.abs(w.points[1].x - owP1.x) < 3);
  ok(!!owBefore, 'solid wall split: "before" part (A→P1) exists');
  const owAfter = owWalls2.find((w) => w.type === 'solid' && w.points.length === 3
    && Math.abs(w.points[0].x - owP2.x) < 3 && Math.abs(w.points[2].y - owC.y) < 3);
  ok(!!owAfter, 'solid wall split: "after" part (P2→B→C) exists');
  const owOrigGone = !owWalls2.some((w) => w.id === owSolid.id);
  ok(owOrigGone, 'original 3-point solid wall was removed by the split');

  // Door-on-wall split: create a simple horizontal solid, then place a door on it.
  const owDA = { x: 100, y: 800 };
  const owDB = { x: 400, y: 800 };
  const owDWallEdit = waitFor(dmSock, 'mapEdited', 5000, (p) => !!p.walls);
  dmSock.emit('upsertWall', { mapId, wall: { points: [owDA, owDB], type: 'solid' } });
  const owDWalls1 = (await owDWallEdit).walls ?? [];
  const owDSolid = owDWalls1.find((w) => w.points.length === 2 && w.type === 'solid'
    && Math.abs(w.points[0].x - owDA.x) < 3 && Math.abs(w.points[1].x - owDB.x) < 3);
  ok(!!owDSolid, 'base solid wall created for door-split test');

  const owDoorP1 = { x: 200, y: 800 };
  const owDoorP2 = { x: 300, y: 800 };
  const owDoorEdit = waitFor(dmSock, 'mapEdited', 5000, (p) => !!p.doors && !!p.walls);
  dmSock.emit('upsertDoor', { mapId, door: { a: owDoorP1, b: owDoorP2, open: false } });
  const owDoorPayload = await owDoorEdit;
  const owDoorWalls = owDoorPayload.walls ?? [];
  const owDoorBefore = owDoorWalls.find((w) => w.type === 'solid' && w.points.length === 2
    && Math.abs(w.points[0].x - owDA.x) < 3 && Math.abs(w.points[1].x - owDoorP1.x) < 3);
  ok(!!owDoorBefore, 'door-on-wall: solid "before" part exists');
  const owDoorAfter = owDoorWalls.find((w) => w.type === 'solid' && w.points.length === 2
    && Math.abs(w.points[0].x - owDoorP2.x) < 3 && Math.abs(w.points[1].x - owDB.x) < 3);
  ok(!!owDoorAfter, 'door-on-wall: solid "after" part exists');
  const owDoorOrigGone = !owDoorWalls.some((w) => w.id === owDSolid.id);
  ok(owDoorOrigGone, 'door-on-wall: original solid wall was removed by the split');

  // Cleanup: delete all overwrite-test walls and doors.
  for (const w of owWalls2) dmSock.emit('deleteWall', { mapId, wallId: w.id });
  for (const w of owDoorWalls) dmSock.emit('deleteWall', { mapId, wallId: w.id });
  const owDoors = owDoorPayload.doors ?? [];
  for (const d of owDoors) if (Math.abs(d.a.y - 800) < 3) dmSock.emit('deleteDoor', { mapId, doorId: d.id });
  await new Promise((r) => setTimeout(r, 300));

  // ---------- lighting ----------
  console.log('lighting:');
  // PITCH darkness -> player vision limited to darkvision (0) + lights.
  // ('dark' is the middle rung of the four-level ladder: it still grants 10
  // hexes of ambient sight, which would leave the monster plainly visible.)
  const darkUpdate = waitFor(playerSock, 'visionUpdate', 5000, (p) => !p.tokens.some((t) => t.id === beast.id));
  dmSock.emit('setGridConfig', { mapId, grid: { lighting: 'pitch' } });
  const darkPayload = await darkUpdate;
  ok(true, 'pitch darkness hides the monster (no lights, no darkvision)');
  ok(
    Array.isArray(darkPayload.visiblePolygons) && darkPayload.visiblePolygons.length > 0,
    'the smooth reach polygon still arrives under pitch darkness (no longer null)',
  );
  ok(
    !!darkPayload.visibleLitMask
      && darkPayload.visibleLitMask.circles.length === 1
      && darkPayload.visibleLitMask.lightPolygons.length === 0,
    'lit-mask under pitch darkness has just the always-visible self-circle (no darkvision, no lights yet)',
  );

  // Torch on the monster's hex lights it up.
  const beastPx = px(12, 5);
  const litUpdate = waitFor(playerSock, 'visionUpdate', 5000, (p) => p.tokens.some((t) => t.id === beast.id));
  dmSock.emit('upsertLight', { mapId, light: { x: beastPx.x, y: beastPx.y, brightRadius: 2, dimRadius: 3 } });
  const litPayload = await litUpdate;
  ok(true, 'torch near the monster makes it visible again');
  ok(
    !!litPayload.visibleLitMask && litPayload.visibleLitMask.lightPolygons.length === 1,
    "lit-mask now includes the torch's own wall-aware illumination polygon",
  );

  // Restore daylight and remove the torch so state doesn't accumulate.
  const litMap = await waitFor(dmSock, 'mapEdited', 5000, (p) => !!p.lights).catch(() => null);
  const torchId = litMap?.lights?.at(-1)?.id;
  if (torchId) dmSock.emit('deleteLight', { mapId, lightId: torchId });
  dmSock.emit('setGridConfig', { mapId, grid: { lighting: 'light' } });
  await new Promise((r) => setTimeout(r, 400));

  // ---------- DM view-as ----------
  console.log('DM view-as:');
  const viewAsState = waitFor(dmSock, 'mapState', 5000, (p) => p.viewingAs === player.user.id);
  dmSock.emit('dmViewAs', { userId: player.user.id });
  const preview = await viewAsState;
  ok(Array.isArray(preview.visible), 'view-as preview has fog data');
  ok(!preview.tokens.some((t) => t.layer === 'gm'), 'view-as preview strips gm-layer tokens');
  const backToGod = waitFor(dmSock, 'mapState', 5000, (p) => p.viewingAs === null);
  dmSock.emit('dmViewAs', { userId: null });
  const god = await backToGod;
  ok(god.visible === null, 'god mode restored');

  // Cleanup the beast.
  dmSock.emit('deleteToken', { tokenId: beast.id });

  // ---------- multi-map: DM working map + per-player assignment ----------
  console.log('multi-map:');
  const annexList = waitFor(dmSock, 'mapList', 5000, (p) => p.maps.some((m) => m.name === 'Smoke Annex'));
  dmSock.emit('createMap', { name: 'Smoke Annex' });
  const annexId = (await annexList).maps.find((m) => m.name === 'Smoke Annex').id;

  // DM views the annex privately: DM gets its map state, the player gets NOTHING.
  const dmAnnex = waitFor(dmSock, 'mapState', 5000, (p) => p.map.id === annexId);
  const playerUndisturbed = expectSilence(playerSock, 'mapState', 1200);
  dmSock.emit('viewMap', { mapId: annexId });
  await dmAnnex;
  ok(true, 'DM can view/edit a non-party map');
  ok((await playerUndisturbed) === null, 'player is NOT dragged along when DM views another map');

  // DM assigns the player to the annex: only that player moves.
  const playerMoved = waitFor(playerSock, 'mapState', 5000, (p) => p.map.id === annexId);
  dmSock.emit('assignPlayerMap', { userId: player.user.id, mapId: annexId });
  const pAnnex = await playerMoved;
  ok(pAnnex.map.id === annexId, 'assigned player lands on the annex map');
  ok(Array.isArray(pAnnex.visible) && pAnnex.visible.length === 0, 'no token on annex -> player sees nothing');

  // Presence carries the map: DM hears the player is on the annex. Presence
  // is one authoritative roster per broadcast (not a per-member upsert), so
  // that a member who joins or leaves mid-session appears/disappears too.
  const presence = await waitFor(dmSock, 'memberPresence', 5000,
    (p) => p.members?.some((m) => m.userId === player.user.id && m.mapId === annexId)).catch(() => null);
  ok(presence !== null, 'presence reports which map each member is on');
  ok(presence?.members?.some((m) => m.userId === dm.user.id),
    'and the roster lists every member, not just the one that changed');

  // ---------- per-player dice bounce ----------
  // The share of a player's dice that carom off a wall rides on presence like
  // their dice colours do, so it follows THEIR rolls to every screen rather
  // than being how each watcher likes to see other people's dice.
  console.log('dice bounce preference:');
  const bounceSet = waitFor(dmSock, 'memberPresence', 5000,
    (p) => p.members?.some((m) => m.userId === player.user.id && m.diceBouncePct === 80));
  playerSock.emit('setDiceBounce', { pct: 80 });
  await bounceSet;
  ok(true, "a player's bounce % reaches everyone else via presence");

  const bounceClamped = waitFor(dmSock, 'memberPresence', 5000,
    (p) => p.members?.some((m) => m.userId === player.user.id && m.diceBouncePct === 100));
  playerSock.emit('setDiceBounce', { pct: 999 });
  await bounceClamped;
  ok(true, 'out-of-range values are clamped to 0-100 server-side');

  const bounceCleared = waitFor(dmSock, 'memberPresence', 5000,
    (p) => p.members?.some((m) => m.userId === player.user.id && m.diceBouncePct === null));
  playerSock.emit('setDiceBounce', { pct: null });
  await bounceCleared;
  ok(true, 'clearing it restores the default');

  // Ace animation style rides the same rails: the roller's choice, not the
  // watcher's, so an ace looks the same on every screen.
  const aceSet = waitFor(dmSock, 'memberPresence', 5000,
    (p) => p.members?.some((m) => m.userId === player.user.id && m.diceAceStyle === 'water'));
  playerSock.emit('setDiceAceStyle', { style: 'water' });
  await aceSet;
  ok(true, "a player's ace style reaches everyone else via presence");

  const aceRejected = waitFor(dmSock, 'memberPresence', 5000,
    (p) => p.members?.some((m) => m.userId === player.user.id && m.diceAceStyle === null));
  playerSock.emit('setDiceAceStyle', { style: 'fireworks-and-doves' });
  await aceRejected;
  ok(true, 'an unknown style is refused rather than stored');

  // Back to the party map (clear override), DM back to party too.
  const playerBack = waitFor(playerSock, 'mapState', 5000, (p) => p.map.id === mapId);
  dmSock.emit('assignPlayerMap', { userId: player.user.id, mapId: null });
  await playerBack;
  ok(true, 'clearing the assignment returns the player to the party map');
  const dmBack = waitFor(dmSock, 'mapState', 5000, (p) => p.map.id === mapId);
  dmSock.emit('viewMap', { mapId: null });
  await dmBack;
  dmSock.emit('deleteMap', { mapId: annexId });
  await new Promise((r) => setTimeout(r, 300));

  // ---------- chat, dice, whispers ----------
  console.log('chat & dice:');
  const sayBoth = Promise.all([
    waitFor(dmSock, 'chatMsg', 5000, (p) => p.msg.kind === 'say' && p.msg.text === 'hello table'),
    waitFor(playerSock, 'chatMsg', 5000, (p) => p.msg.kind === 'say' && p.msg.text === 'hello table'),
  ]);
  playerSock.emit('chat', { text: 'hello table' });
  await sayBoth;
  ok(true, 'plain chat reaches everyone');

  const rollBoth = Promise.all([
    waitFor(dmSock, 'chatMsg', 5000, (p) => p.msg.kind === 'roll'),
    waitFor(playerSock, 'chatMsg', 5000, (p) => p.msg.kind === 'roll'),
  ]);
  playerSock.emit('chat', { text: '/r 2d20kh1+5' });
  const [rollMsg] = await rollBoth;
  ok(rollMsg.msg.roll.dice.length === 2 && rollMsg.msg.roll.dice.filter((d) => d.kept).length === 1,
    `advantage roll keeps 1 of 2 dice (total ${rollMsg.msg.roll.total})`);
  ok(rollMsg.msg.roll.total >= 6 && rollMsg.msg.roll.total <= 25, 'roll total in range');

  const badRoll = waitFor(playerSock, 'errorMsg');
  playerSock.emit('chat', { text: '/r banana' });
  ok(!!(await badRoll).message, 'bad dice expression returns a friendly error');

  // Whisper DM -> player: player sees it, and it must NOT leak on a fresh
  // third connection... (covered by tailFor filter; here check live delivery)
  const whisperToPlayer = waitFor(playerSock, 'chatMsg', 5000, (p) => p.msg.kind === 'whisper');
  dmSock.emit('chat', { text: '/w testplayer the goblin lies' });
  const wm = await whisperToPlayer;
  ok(wm.msg.text === 'the goblin lies', 'whisper delivered to target');

  // Macros: save, run, delete.
  const macroSaved = waitFor(playerSock, 'macros');
  playerSock.emit('saveMacro', { macro: { name: 'stab', command: '/r 1d20+7' } });
  const savedList = (await macroSaved).macros;
  ok(savedList.some((m) => m.name === 'stab'), 'macro saved');
  const macroRoll = waitFor(playerSock, 'chatMsg', 5000, (p) => p.msg.kind === 'roll');
  playerSock.emit('chat', { text: '#stab' });
  ok((await macroRoll).msg.roll.expression === '1d20+7', 'macro executes its command');
  playerSock.emit('deleteMacro', { macroId: savedList.find((m) => m.name === 'stab').id });

  // Sheet roll: player rolls a STR check from their own sheet.
  const sheetRoll = waitFor(playerSock, 'chatMsg', 5000, (p) => p.msg.kind === 'roll' && p.msg.text.includes('STR check'));
  playerSock.emit('sheetRoll', { characterId: pc.id, rollableId: 'check_str' });
  await sheetRoll;
  ok(true, 'sheet roll (STR check) lands in chat');

  // Player cannot roll from the NPC's sheet.
  const sheetDenied = waitFor(playerSock, 'errorMsg');
  playerSock.emit('sheetRoll', { characterId: npc.id, rollableId: 'check_str' });
  ok(!!(await sheetDenied).message, 'player blocked from rolling NPC sheet');

  // ---------- initiative ----------
  console.log('initiative:');
  dmSock.emit('initClear');
  await waitFor(dmSock, 'initiativeState');
  const playerInitSees = waitFor(playerSock, 'initiativeState', 5000, (p) => p.state.entries.length > 0);
  playerSock.emit('initAdd', { tokenId: pcToken.id, roll: true });
  const pInit = await playerInitSees;
  ok(pInit.state.entries.some((e) => e.name === 'Smoke PC'), 'player rolled own token into initiative');

  // Hidden DM entry: DM sees it, player does not.
  const dmSeesHidden = waitFor(dmSock, 'initiativeState', 5000, (p) => p.state.entries.length === 2);
  const playerAfterHidden = waitFor(playerSock, 'initiativeState', 5000);
  dmSock.emit('initAdd', { name: 'Lurker', value: 15, hidden: true });
  const dmInit = await dmSeesHidden;
  ok(dmInit.state.entries.some((e) => e.name === 'Lurker' && e.hidden), 'DM sees hidden entry');
  const pInit2 = await playerAfterHidden;
  ok(!pInit2.state.entries.some((e) => e.name === 'Lurker'), 'player does NOT see hidden entry');

  const advanced = waitFor(dmSock, 'initiativeState', 5000, (p) => p.state.turnIdx === 1 || p.state.round === 2);
  dmSock.emit('initSort');
  await waitFor(dmSock, 'initiativeState');
  dmSock.emit('initNext');
  await advanced;
  ok(true, 'initiative sorts and advances turns');
  dmSock.emit('initClear');

  // ---------- drawings & pings ----------
  console.log('drawings & pings:');
  const bothDraw = Promise.all([
    waitFor(dmSock, 'drawingAdded'),
    waitFor(playerSock, 'drawingAdded'),
  ]);
  playerSock.emit('draw', {
    mapId, layer: 'map',
    shape: { kind: 'free', points: [{ x: 100, y: 100 }, { x: 150, y: 130 }], color: '#e8d27b', width: 3 },
  });
  const [dmDraw] = await bothDraw;
  ok(!!dmDraw.drawing.id, 'player drawing reaches everyone');

  const gmDrawSilent = expectSilence(playerSock, 'drawingAdded', 1000);
  dmSock.emit('draw', {
    mapId, layer: 'gm',
    shape: { kind: 'free', points: [{ x: 200, y: 200 }, { x: 250, y: 230 }], color: '#d26c6c', width: 3 },
  });
  ok((await gmDrawSilent) === null, 'GM-layer drawing invisible to players');

  const gmDrawBlocked = waitFor(playerSock, 'errorMsg');
  playerSock.emit('draw', { mapId, layer: 'gm', shape: { kind: 'free', points: [{ x: 1, y: 1 }, { x: 2, y: 2 }], color: '#fff', width: 3 } });
  ok(!!(await gmDrawBlocked).message, 'player blocked from GM layer');
  dmSock.emit('clearDrawings', { mapId, layer: 'map' });
  dmSock.emit('clearDrawings', { mapId, layer: 'gm' });

  const pingSeen = waitFor(dmSock, 'pingShown');
  playerSock.emit('ping', { x: 500, y: 400 });
  const ping = await pingSeen;
  ok(ping.byName === 'testplayer', 'ping broadcast with author name');

  // ---------- handouts ----------
  console.log('handouts:');
  const dmHandouts = waitFor(dmSock, 'handouts', 5000, (p) => p.handouts.length > 0);
  const playerHandoutsFirst = waitFor(playerSock, 'handouts', 5000);
  dmSock.emit('createHandout', { title: 'Mysterious Letter', bodyMd: 'Meet me at midnight.' });
  const created = (await dmHandouts).handouts.find((h) => h.title === 'Mysterious Letter');
  ok(!!created, 'DM created handout');
  const playerHandouts1 = await playerHandoutsFirst;
  ok(!playerHandouts1.handouts.some((h) => h.id === created.id), 'unshared handout invisible to player');

  const playerHandouts2 = waitFor(playerSock, 'handouts', 5000, (p) => p.handouts.some((h) => h.id === created.id));
  dmSock.emit('shareHandout', { handoutId: created.id, to: [player.user.id] });
  await playerHandouts2;
  ok(true, 'handout shared to specific player arrives');
  dmSock.emit('deleteHandout', { handoutId: created.id });

  // ---------- directory ----------
  console.log('directory:');
  // Give the PC a compendium weapon so it shows in the shared directory.
  dmSock.emit('updateCharacter', {
    characterId: pc.id,
    patch: { attacks: [{ name: 'Longsword', bonus: 5, damage: '1d8+3', notes: 'slashing' }] },
  });
  const dmDir = waitFor(dmSock, 'directory', 5000, (p) => p.weapons.includes('Longsword'));
  const playerDir = waitFor(playerSock, 'directory', 5000, (p) => p.weapons.includes('Longsword'));
  dmSock.emit('requestDirectory');
  const dir = await dmDir;
  ok(dir.maps.some((m) => m.id === mapId), 'directory lists campaign maps');
  ok(dir.characters.some((c) => c.name === 'Smoke PC'), 'directory lists characters');
  ok(dir.weapons.includes('Longsword'), 'directory aggregates party weapons');
  const pdir = await playerDir;
  ok(pdir.weapons.includes('Longsword'), 'players see the shared directory too');
  // NPC-only gear must not leak to players: give the NPC a secret weapon.
  dmSock.emit('updateCharacter', {
    characterId: npc.id,
    patch: { attacks: [{ name: 'Cursed Scythe', bonus: 9, damage: '4d10', notes: '' }] },
  });
  await new Promise((r) => setTimeout(r, 400));
  const pdir2 = await new Promise((res) => {
    playerSock.once('directory', res);
    playerSock.emit('requestDirectory');
  });
  ok(!pdir2.weapons.includes('Cursed Scythe'), 'NPC-only gear stays hidden from players');
  // cleanup the added attacks
  dmSock.emit('updateCharacter', { characterId: pc.id, patch: { attacks: [] } });
  dmSock.emit('updateCharacter', { characterId: npc.id, patch: { attacks: [] } });

  // ---------- rollable tables ----------
  console.log('rollable tables:');
  const dmTables = waitFor(dmSock, 'tables', 5000, (p) => p.tables.some((t) => t.name === 'Smoke Table'));
  dmSock.emit('createTable', { name: 'Smoke Table' });
  const tbl = (await dmTables).tables.find((t) => t.name === 'Smoke Table');
  ok(!!tbl, 'DM created a rollable table');
  // player can't roll it while empty / not shared appropriately; fill + share
  const playerSees = waitFor(playerSock, 'tables', 5000, (p) => p.tables.some((t) => t.id === tbl.id && t.items.length === 3));
  dmSock.emit('updateTable', { tableId: tbl.id, playersCanRoll: true, items: [{ text: 'Alpha' }, { text: 'Beta' }, { text: 'Gamma' }] });
  await playerSees;
  ok(true, 'players receive shared tables with items');
  const rollResult = waitFor(dmSock, 'chatMsg', 5000, (p) => p.msg.kind === 'roll' && p.msg.text.startsWith('Smoke Table:'));
  playerSock.emit('rollTable', { tableId: tbl.id });
  const rr = await rollResult;
  ok(['Alpha', 'Beta', 'Gamma'].some((x) => rr.msg.text.endsWith(x)), `table roll returns an item ("${rr.msg.text}")`);
  // hide from players
  const playerLoses = waitFor(playerSock, 'tables', 5000, (p) => !p.tables.some((t) => t.id === tbl.id));
  dmSock.emit('updateTable', { tableId: tbl.id, playersCanRoll: false });
  await playerLoses;
  ok(true, 'unsharing a table hides it from players');
  dmSock.emit('deleteTable', { tableId: tbl.id });

  // ---------- toolbar pills (macros with sheet binding) ----------
  console.log('toolbar pills:');
  const macroSaved2 = waitFor(playerSock, 'macros', 5000, (p) => p.macros.some((m) => m.name === 'STR check' && m.rollableId === 'check_str'));
  playerSock.emit('saveMacro', { macro: { name: 'STR check', command: '', characterId: pc.id, rollableId: 'check_str', color: '#7ed28a' } });
  await macroSaved2;
  ok(true, 'player pinned a sheet roll as a toolbar pill');
  const pillRoll = waitFor(playerSock, 'chatMsg', 5000, (p) => p.msg.kind === 'roll' && p.msg.text.includes('STR check'));
  // A toolbar click on a bound pill runs the live sheet roll.
  playerSock.emit('sheetRoll', { characterId: pc.id, rollableId: 'check_str' });
  await pillRoll;
  ok(true, 'a pinned pill produces a live sheet roll');
  // Reorder is a no-op with one pill but must not error.
  const reordered = waitFor(playerSock, 'macros', 5000);
  const savedPill = (await macroSaved2 ?? { macros: [] });
  void savedPill;
  playerSock.emit('reorderMacros', { macroIds: [] });
  await reordered;
  ok(true, 'reorderMacros round-trips');

  // ---------- asset folders ----------
  console.log('asset folders:');
  const dmAssets1 = waitFor(dmSock, 'assets', 5000, (p) => p.folders.some((f) => f.name === 'Smoke Folder'));
  dmSock.emit('createFolder', { name: 'Smoke Folder', kind: 'art' });
  const af = (await dmAssets1).folders.find((f) => f.name === 'Smoke Folder');
  ok(!!af, 'DM created an art folder');
  // players never receive the DM-only asset library
  const playerNoAssets = await expectSilence(playerSock, 'assets', 1000);
  ok(playerNoAssets === null, 'asset library is DM-only');
  const dmAssets2 = waitFor(dmSock, 'assets', 5000, (p) => !p.folders.some((f) => f.id === af.id));
  dmSock.emit('deleteFolder', { folderId: af.id });
  await dmAssets2;
  ok(true, 'folder delete round-trips');

  // ---------- audio jukebox ----------
  console.log('audio jukebox:');
  // Register a fake audio asset directly-ish: audio requires an uploaded file,
  // which the socket smoke can't do, so just exercise the control-state sync.
  const bothAudio = Promise.all([
    waitFor(dmSock, 'audioState', 5000, (p) => p.state.volume === 0.3),
    waitFor(playerSock, 'audioState', 5000, (p) => p.state.volume === 0.3),
  ]);
  dmSock.emit('audioControl', { action: 'pause', volume: 0.3 });
  await bothAudio;
  ok(true, 'audio control state syncs to all clients (DM volume change)');
  const playerBlocked = waitFor(playerSock, 'errorMsg');
  playerSock.emit('audioControl', { action: 'stop' });
  ok(!!(await playerBlocked).message, 'players cannot control the jukebox');

  // ---------- random NPC generator ----------
  console.log('random NPC:');
  const genNpc = waitFor(dmSock, 'characterUpserted', 5000, (p) => p.character.ownerUserId === null && p.character.name.includes(' '));
  dmSock.emit('createRandomNpc', { count: 1 });
  const rnpc = (await genNpc).character;
  ok(!!rnpc && rnpc.name.split(' ').length >= 2, `generated a random NPC named "${rnpc.name}"`);
  ok(typeof rnpc.sheet.str === 'number', 'random NPC has rolled ability scores');
  dmSock.emit('deleteCharacter', { characterId: rnpc.id });

  // ---------- shops ----------
  console.log('shops:');
  const dmShops = waitFor(dmSock, 'shops', 5000, (p) => p.shops.some((s) => s.name === 'Smoke Store'));
  dmSock.emit('createShop', { name: 'Smoke Store' });
  const shop = (await dmShops).shops.find((s) => s.name === 'Smoke Store');
  ok(!!shop, 'DM created a shop');
  // stock it + open to players
  const playerShops = waitFor(playerSock, 'shops', 5000, (p) => p.shops.some((s) => s.id === shop.id));
  dmSock.emit('updateShop', { shopId: shop.id, playersCanBuy: true, allowDebt: false, items: [{ name: 'Torch', price: 1, qty: 5 }, { name: 'Potion', price: 50, qty: -1 }] });
  const pShop = (await playerShops).shops.find((s) => s.id === shop.id);
  ok(pShop && pShop.items.length === 2, 'player sees the open shop with items');
  // give the PC gold, then buy
  //
  // Every 'updateCharacter' / 'buyItem' broadcasts characterUpserted to BOTH
  // the DM room and the owning player's room. Whichever side's copy isn't
  // explicitly awaited is left dangling; if a later step registers a fresh
  // dmSock/playerSock listener for the same event before that stale echo has
  // been delivered, it can win the race and get consumed instead of the
  // event the new step actually triggered. Filtering on the value we expect
  // (not just the character id, which every echo matches) makes a stale
  // echo simply fail the filter and get skipped rather than misread.
  dmSock.emit('updateCharacter', { characterId: pc.id, patch: { gp: 100 } });
  await waitFor(dmSock, 'characterUpserted', 5000, (p) => p.character.id === pc.id && Number(p.character.sheet.gp) === 100);
  const bought = waitFor(playerSock, 'characterUpserted', 5000, (p) => p.character.id === pc.id && Array.isArray(p.character.sheet.inventory) && p.character.sheet.inventory.some((r) => r.name === 'Torch'));
  playerSock.emit('buyItem', { shopId: shop.id, itemIndex: 0, characterId: pc.id });
  const afterBuy = (await bought).character;
  ok(afterBuy.sheet.inventory.some((r) => r.name === 'Torch'), 'buying adds the item to inventory');
  ok(Number(afterBuy.sheet.gp) === 99, `gold deducted (100 -> ${afterBuy.sheet.gp})`);
  // insufficient funds is refused
  dmSock.emit('updateCharacter', { characterId: pc.id, patch: { gp: 0 } });
  await waitFor(dmSock, 'characterUpserted', 5000, (p) => p.character.id === pc.id && Number(p.character.sheet.gp) === 0);
  const buyDenied = waitFor(playerSock, 'errorMsg');
  playerSock.emit('buyItem', { shopId: shop.id, itemIndex: 1, characterId: pc.id });
  ok(!!(await buyDenied).message, 'buying without funds is refused');
  dmSock.emit('updateCharacter', { characterId: pc.id, patch: { gp: 0, inventory: [] } });
  await waitFor(dmSock, 'characterUpserted', 5000, (p) => p.character.id === pc.id && Array.isArray(p.character.sheet.inventory) && p.character.sheet.inventory.length === 0);

  // ---------- chests: the price-zero end of the same buying path ----------
  // Taking loot used to delete the row and post a chat line WITHOUT ever
  // touching the taker's sheet, so chest contents were decorative. These
  // checks are the guard on that: what you take, you are holding afterwards.
  console.log('chests:');
  // Put the PC somewhere known, then drop the chest on their own hex.
  dmSock.emit('moveToken', { tokenId: pcToken.id, ...homeHex });
  await new Promise((r) => setTimeout(r, 400));
  const chestSeen = waitFor(dmSock, 'mapObjectUpserted', 5000, (p) => p.object.name === 'Smoke Chest');
  dmSock.emit('placeMapObject', { mapId, kind: 'chest', name: 'Smoke Chest', description: '', ...homeHex });
  const chest = (await chestSeen).object;
  ok(!!chest, 'DM placed a chest');

  const stocked = waitFor(dmSock, 'mapObjectUpserted', 5000, (p) => p.object.id === chest.id && p.object.items.length === 2);
  dmSock.emit('updateMapObject', {
    objectId: chest.id,
    patch: {
      items: [
        { id: 'smoke-loot-1', name: 'Bandage', description: 'field dressing', qty: 2 },
        { id: 'smoke-loot-2', name: 'Lantern', description: '', qty: 1 },
      ],
    },
  });
  await stocked;
  ok(true, 'chest stocked with two rows');

  // Take one of a pile of two: it lands on the sheet, one is left behind.
  const tookOne = waitFor(playerSock, 'characterUpserted', 5000, (p) => p.character.id === pc.id
    && Array.isArray(p.character.sheet.inventory) && p.character.sheet.inventory.some((r) => r.name === 'Bandage'));
  const chestAfterOne = waitFor(dmSock, 'mapObjectUpserted', 5000, (p) => p.object.id === chest.id
    && p.object.items.some((i) => i.id === 'smoke-loot-1' && i.qty === 1));
  playerSock.emit('takeChestItem', { objectId: chest.id, itemId: 'smoke-loot-1' });
  const afterTake = (await tookOne).character;
  const bandRow = afterTake.sheet.inventory.find((r) => r.name === 'Bandage');
  ok(!!bandRow, 'taking from a chest puts the item on the sheet');
  ok(Number(bandRow?.qty ?? 1) === 1, 'taking one from a pile grants exactly one, not the pile');
  await chestAfterOne;
  ok(true, 'a pile of two leaves one behind rather than emptying');

  // Take All sweeps the rest onto the sheet — the second Bandage stacks onto
  // the row already held (acquirePatch merges same-name inventory into one
  // qty-carrying row), and the Lantern arrives as its own row. The filter
  // demands BOTH, because Take All emits one upsert per granted row and the
  // Lantern-bearing one is not guaranteed to be the last.
  const bandagesHeld = (inv) => inv.filter((r) => r.name === 'Bandage').reduce((n, r) => n + (Number(r.qty) || 1), 0);
  const tookAll = waitFor(playerSock, 'characterUpserted', 5000, (p) => p.character.id === pc.id
    && Array.isArray(p.character.sheet.inventory) && p.character.sheet.inventory.some((r) => r.name === 'Lantern')
    && bandagesHeld(p.character.sheet.inventory) === 2);
  const chestEmpty = waitFor(dmSock, 'mapObjectUpserted', 5000, (p) => p.object.id === chest.id && p.object.items.length === 0);
  playerSock.emit('takeAllChest', { objectId: chest.id });
  const afterAll = (await tookAll).character;
  await chestEmpty;
  const bandRows = afterAll.sheet.inventory.filter((r) => r.name === 'Bandage');
  ok(bandRows.length === 1 && Number(bandRows[0].qty) === 2, 'Take All stacks the rest of the pile onto the row already held');
  ok(afterAll.sheet.inventory.some((r) => r.name === 'Lantern'), 'Take All grants the remaining rows too');

  // Out of reach is refused — the range gate still guards the free path.
  const farChestSeen = waitFor(dmSock, 'mapObjectUpserted', 5000, (p) => p.object.name === 'Far Chest');
  dmSock.emit('placeMapObject', { mapId, kind: 'chest', name: 'Far Chest', description: '', q: 22, r: 12 });
  const farChest = (await farChestSeen).object;
  dmSock.emit('updateMapObject', { objectId: farChest.id, patch: { items: [{ id: 'far-loot', name: 'Unreachable', description: '' }] } });
  await new Promise((r) => setTimeout(r, 300));
  const reachDenied = waitFor(playerSock, 'errorMsg', 5000);
  playerSock.emit('takeChestItem', { objectId: farChest.id, itemId: 'far-loot' });
  ok(!!(await reachDenied).message, 'a chest out of reach refuses to be looted');

  dmSock.emit('deleteMapObject', { objectId: chest.id });
  dmSock.emit('deleteMapObject', { objectId: farChest.id });
  dmSock.emit('updateCharacter', { characterId: pc.id, patch: { gp: 0, inventory: [] } });
  await waitFor(dmSock, 'characterUpserted', 5000, (p) => p.character.id === pc.id && Array.isArray(p.character.sheet.inventory) && p.character.sheet.inventory.length === 0);

  // ---------- present shop to players ----------
  console.log('present shop:');
  // Make a closed shop, then present it to the player -> they receive it + a pop signal.
  const closedShops = waitFor(dmSock, 'shops', 5000, (p) => p.shops.some((s) => s.name === 'Hidden Stall'));
  dmSock.emit('createShop', { name: 'Hidden Stall' });
  const stall = (await closedShops).shops.find((s) => s.name === 'Hidden Stall');
  dmSock.emit('updateShop', { shopId: stall.id, playersCanBuy: false, items: [{ name: 'Charm', price: 5, qty: 2 }] });
  // Let the close propagate before presenting (was a phantom 'shops' await that could hang).
  await new Promise((r) => setTimeout(r, 300));
  const getsShop = waitFor(playerSock, 'shops', 5000, (p) => p.shops.some((s) => s.id === stall.id));
  const getsPop = waitFor(playerSock, 'shopPresentation', 5000, (p) => p.shopId === stall.id);
  dmSock.emit('presentShop', { shopId: stall.id, userIds: 'all' });
  await getsShop;
  ok(true, 'presented shop data reaches targeted players');
  await getsPop;
  ok(true, 'players receive the storefront pop signal');
  // Player can buy from the presented (otherwise closed) shop.
  dmSock.emit('updateCharacter', { characterId: pc.id, patch: { gp: 20 } });
  await waitFor(dmSock, 'characterUpserted', 5000, (p) => p.character.id === pc.id && Number(p.character.sheet.gp) === 20);
  const boughtPresented = waitFor(playerSock, 'characterUpserted', 5000, (p) => p.character.id === pc.id && Array.isArray(p.character.sheet.inventory) && p.character.sheet.inventory.some((r) => r.name === 'Charm'));
  playerSock.emit('buyItem', { shopId: stall.id, itemIndex: 0, characterId: pc.id });
  await boughtPresented;
  ok(true, 'players can buy from a presented (otherwise closed) shop');
  // Dismiss -> player loses the shop + pop.
  const dismissed = waitFor(playerSock, 'shopPresentation', 5000, (p) => p.shopId === null);
  dmSock.emit('dismissShop');
  await dismissed;
  ok(true, 'dismissing the shop closes it for players');
  dmSock.emit('updateCharacter', { characterId: pc.id, patch: { gp: 0, inventory: [] } });
  dmSock.emit('deleteShop', { shopId: stall.id });
  dmSock.emit('deleteShop', { shopId: shop.id });

  // ---------- locations ----------
  console.log('locations:');
  const dmLocs = waitFor(dmSock, 'locations', 5000, (p) => p.locations.some((l) => l.name === 'Smoke Town'));
  dmSock.emit('createLocation', { name: 'Smoke Town' });
  const loc = (await dmLocs).locations.find((l) => l.name === 'Smoke Town');
  ok(!!loc, 'DM created a location');
  // hidden by default -> players don't see it
  const playerNoLoc = await expectSilence(playerSock, 'locations', 1000, (p) => p.locations.some((l) => l.id === loc.id));
  ok(playerNoLoc === null, 'hidden locations are invisible to players');
  // reveal + link an NPC
  const playerLoc = waitFor(playerSock, 'locations', 5000, (p) => p.locations.some((l) => l.id === loc.id));
  dmSock.emit('updateLocation', { locationId: loc.id, visibleToPlayers: true, notes: 'A quiet town.', npcIds: [pc.id] });
  const pl = (await playerLoc).locations.find((l) => l.id === loc.id);
  ok(pl && pl.notes === 'A quiet town.' && pl.npcIds.includes(pc.id), 'revealed location reaches players with links');

  // ---------- view-as scopes the world tab, not just the map ----------
  // "View as" used to bend only the map, so the DM previewing a player still
  // held the omniscient world tree — hidden locations, closed shops, every map.
  // Every per-viewer payload now resolves its audience through viewerFor.
  console.log('view as (world tab):');
  // Its own closed shop — the earlier ones are deleted by now, and a filter
  // against a shop that no longer exists passes for the wrong reason.
  const secretShops = waitFor(dmSock, 'shops', 5000, (p) => p.shops.some((s) => s.name === 'Back Room'));
  dmSock.emit('createShop', { name: 'Back Room' });
  const secret = (await secretShops).shops.find((s) => s.name === 'Back Room');
  ok(!!secret, 'DM created a shop closed to players');
  dmSock.emit('updateShop', { shopId: secret.id, playersCanBuy: false, items: [] });
  // Hide the location again so there is something the player must NOT see.
  dmSock.emit('updateLocation', { locationId: loc.id, visibleToPlayers: false });
  await waitFor(dmSock, 'locations', 5000, (p) => !p.locations.some((l) => l.id === loc.id && l.visibleToPlayers));

  const asPlayerLocs = waitFor(dmSock, 'locations', 5000, (p) => !p.locations.some((l) => l.id === loc.id));
  const asPlayerShops = waitFor(dmSock, 'shops', 5000, (p) => !p.shops.some((s) => s.id === secret.id));
  dmSock.emit('dmViewAs', { userId: player.user.id });
  await asPlayerLocs;
  ok(true, "previewing a player hides locations they can't see from the DM");
  await asPlayerShops;
  ok(true, 'previewing a player hides shops that are closed to them');
  // The invariant the preview exists for: what the DM sees while previewing a
  // player must equal what that player sees. This used to assert only that an
  // array came back, which is true of the DM's own omniscient directory too --
  // and that is exactly the bug it failed to catch (REQUEST_DIRECTORY read the
  // raw role, so previewing handed the DM every map in the campaign).
  const asPlayerDir = waitFor(dmSock, 'directory', 5000, () => true);
  dmSock.emit('requestDirectory', {});
  const dirAsPlayer = (await asPlayerDir).maps;
  const realPlayerDir = waitFor(playerSock, 'directory', 5000, () => true);
  playerSock.emit('requestDirectory', {});
  const dirReal = (await realPlayerDir).maps;
  const ids = (ms) => ms.map((m) => m.id).sort().join(',');
  ok(ids(dirAsPlayer) === ids(dirReal),
    `previewing a player shows exactly their maps (${dirAsPlayer.length} vs ${dirReal.length})`);

  // ...and switching back restores omniscience rather than leaving the DM
  // stuck in the player's narrower world.
  const backLocs = waitFor(dmSock, 'locations', 5000, (p) => p.locations.some((l) => l.id === loc.id));
  const backShops = waitFor(dmSock, 'shops', 5000, (p) => p.shops.some((s) => s.id === secret.id));
  dmSock.emit('dmViewAs', { userId: null });
  await backLocs;
  await backShops;
  ok(true, 'leaving the preview restores the DM god-mode world tab');

  dmSock.emit('deleteShop', { shopId: secret.id });
  dmSock.emit('deleteLocation', { locationId: loc.id });

  // ---------- counter sharing ----------
  console.log('counter sharing:');
  // Only one player is connected, so "shared with nobody" and "shared with
  // them" are the two ends worth proving; the middle state is the same code
  // path with a longer list.
  const madeCounter = waitFor(dmSock, 'counters', 5000, (p) => p.mapId === mapId && p.counters.length > 0);
  dmSock.emit('counterCreate', { mapId });
  const counter = (await madeCounter).counters[0];
  ok(!!counter, 'DM created a counter');

  // Fresh counters start hidden, so the player's list must not have it.
  const pHidden = waitFor(playerSock, 'counters', 5000, (p) => p.mapId === mapId);
  playerSock.emit('countersGet', { mapId });
  ok(!(await pHidden).counters.some((c) => c.id === counter.id), 'a new counter is hidden from players');

  // Shared with nobody but this player: they get it.
  const pShared = waitFor(playerSock, 'counters', 5000, (p) => p.counters.some((c) => c.id === counter.id));
  dmSock.emit('counterUpdate', { counterId: counter.id, patch: { visible: true, sharedWith: [player.user.id] } });
  const got = (await pShared).counters.find((c) => c.id === counter.id);
  ok(!!got, 'a counter shared with a named player reaches them');
  ok(got.sharedWith === null, "the share list itself is stripped before it leaves the DM's screen");

  // Shared with someone else only: it goes away again.
  const pRevoked = waitFor(playerSock, 'counters', 5000, (p) => !p.counters.some((c) => c.id === counter.id));
  dmSock.emit('counterUpdate', { counterId: counter.id, patch: { visible: true, sharedWith: [dm.user.id] } });
  await pRevoked;
  ok(true, 'sharing with someone else revokes it from this player');
  // ...and the DM is not a player, so that list sanitizes to empty rather than
  // quietly persisting an id that can never match a player.
  const dmView = waitFor(dmSock, 'counters', 5000, (p) => p.counters.some((c) => c.id === counter.id));
  dmSock.emit('countersGet', { mapId });
  const dmCounter = (await dmView).counters.find((c) => c.id === counter.id);
  ok(Array.isArray(dmCounter.sharedWith) && dmCounter.sharedWith.length === 0, 'a share list drops ids that are not campaign players');

  // Back to everyone.
  const pAll = waitFor(playerSock, 'counters', 5000, (p) => p.counters.some((c) => c.id === counter.id));
  dmSock.emit('counterUpdate', { counterId: counter.id, patch: { visible: true, sharedWith: null } });
  await pAll;
  ok(true, 'sharing with everyone reaches the player again');

  // A player cannot reach in and reveal one to themselves.
  const counterDenied = waitFor(playerSock, 'errorMsg');
  playerSock.emit('counterUpdate', { counterId: counter.id, patch: { visible: false } });
  ok(/only the dm/i.test((await counterDenied).message), 'players cannot edit counters');
  dmSock.emit('counterDelete', { counterId: counter.id });

  // ---------- group initiative ----------
  console.log('group initiative:');
  dmSock.emit('initClear');
  await waitFor(dmSock, 'initiativeState');
  const groupInit = waitFor(dmSock, 'initiativeState', 5000, (p) => p.state.entries.length >= 1);
  dmSock.emit('initRollMap', { mapId, includeGm: true });
  const gi = await groupInit;
  ok(gi.state.entries.length >= 1, `group initiative rolled ${gi.state.entries.length} tokens`);
  ok(gi.state.entries.every((e, i, a) => i === 0 || a[i - 1].value >= e.value), 'group initiative is sorted high-to-low');
  dmSock.emit('initClear');

  // ---------- cleanup: restore the campaign exactly as we found it ----------
  dmSock.emit('initClear');
  if (originalActiveMapId) dmSock.emit('switchActiveMap', { mapId: originalActiveMapId });
  dmSock.emit('assignPlayerMap', { userId: player.user.id, mapId: null }); // clear the pin this run forced
  dmSock.emit('deleteMap', { mapId: smokeMapId }); // cascades smoke tokens + fog
  dmSock.emit('deleteCharacter', { characterId: pc.id });
  dmSock.emit('deleteCharacter', { characterId: npc.id });
  await new Promise((r) => setTimeout(r, 500));
  dmSock.close();
  playerSock.close();

  console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECKS FAILED`);
  // Let closed sockets finish tearing down before exiting -- process.exit
  // mid-close trips a libuv assert (UV_HANDLE_CLOSING) on Windows Node.
  await new Promise((r) => setTimeout(r, 300));
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error('FATAL:', e.message);
  process.exit(1);
});
