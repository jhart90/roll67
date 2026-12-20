/**
 * Sweep, the combat Edges the engine plays for itself, and shop sales tax.
 *
 * Run against a server started on a throwaway DATA_DIR:
 *   node scripts/check-edges.mjs http://localhost:3103
 */
import { io } from 'socket.io-client';
const BASE = process.argv[2] ?? 'http://localhost:3101';
let failures = 0;
const ok = (c, l) => { console.log(`  ${c ? 'ok  ' : 'FAIL'} ${l}`); if (!c) failures++; };

async function api(path, body, token) {
  const res = await fetch(`${BASE}${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
async function login(u, p) {
  let r = await api('/api/register', { username: u, password: p });
  if (r.status !== 200) r = await api('/api/login', { username: u, password: p });
  return r.data;
}
const connect = (token) => new Promise((res, rej) => {
  const s = io(BASE, { auth: { token } });
  s.on('connect', () => res(s)); s.on('connect_error', (e) => rej(e));
});
function waitFor(socket, event, ms = 6000, filter = () => true) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => { socket.off(event, h); reject(new Error(`timeout ${event}`)); }, ms);
    function h(p) { if (!filter(p)) return; clearTimeout(t); socket.off(event, h); resolve(p); }
    socket.on(event, h);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dm = await login('edgedm', 'test1234');
const camp = (await api('/api/campaigns', { name: 'Edge Test', system: 'swade' }, dm.token)).data.campaign;
const sock = await connect(dm.token);
const st = waitFor(sock, 'campaignState');
sock.emit('joinCampaign', { campaignId: camp.id });
const mapId = (await st).campaign.activeMapId;
let lastError = '';
sock.on('errorMsg', (e) => { lastError = JSON.stringify(e); });
const budgets = {};
sock.on('moveBudget', (b) => { budgets[b.tokenId] = b; });

async function person(name, patch, q, r) {
  const made = waitFor(sock, 'characterUpserted', 6000, (p) => p.character.name === name);
  sock.emit('createCharacter', { name, system: 'swade' });
  const id = (await made).character.id;
  const set = waitFor(sock, 'characterUpserted', 6000, (p) => p.character.id === id && p.character.sheet.mark === name);
  sock.emit('updateCharacter', { characterId: id, patch: { mark: name, vigor: 'd12', agility: 'd8', strength: 'd10', ...patch } });
  const ch = (await set).character;
  const t = waitFor(sock, 'tokenUpserted', 6000, (p) => p.token.name === name);
  sock.emit('createToken', { mapId, name, q, r, layer: 'token', characterId: id });
  return { ch, tok: (await t).token };
}
const blade = (name) => ({ name, skill: 'Fighting', damage: '1d4!', range: 5, wielded: true });
const tough = { skills: [{ name: 'Fighting', die: 'd6' }], size: 6 };
const chad = await person('Chad', {
  wildCard: true, bennies: 60, skills: [{ name: 'Fighting', die: 'd8' }],
  edges: ['Sweep', 'Two-Fisted', 'Ambidextrous'].map((name) => ({ name })), attacks: [blade('Knife'), blade('Cleaver')],
}, 5, 5);
const foe1 = await person('Foe One', tough, 6, 5);
const act = (actionId, target) => sock.emit('combatAction', {
  characterId: chad.ch.id, actionId, sourceTokenId: chad.tok.id, targetTokenId: target.id, adv: null,
});
const card = (re, ms = 8000) => waitFor(sock, 'chatMsg', ms, (p) => p.msg?.roll && re.test(`${p.msg.text} ${p.msg.actionName ?? ''}`)).then((p) => p.msg);

// One foe in reach: refused, with the reason.
act('sweep:attack:0', chad.tok);
await sleep(400);
ok(/Only one target/.test(lastError), `a Sweep at a lone foe is refused (${lastError.slice(0, 60)})`);

const foe2 = await person('Foe Two', tough, 5, 6);
await person('Buddy', tough, 4, 5);
await person('Bystander', tough, 9, 9);

// ---- a Benny on the Sweep, out of combat so nothing is once-per-turn
async function until(tries, fn) { for (let i = 0; i < tries; i++) { const v = await fn(); if (v) return v; } return null; }
let cover = '';
let benny = null;
sock.on('bennyState', (p) => { if (p.characterId === chad.ch.id) benny = p; });
const misses = (m) => (m.outcomeNote.match(/MISS/g) ?? []).length;
const missed = await until(12, async () => {
  const c = card(/Chad sweeps/);
  act('sweep:attack:0', chad.tok);
  const m = await c;
  cover ||= m.outcomeNote;
  await sleep(300);
  return misses(m) === 3 && !benny?.critFailMsgIds?.includes(m.id) ? m : null;
});
ok(['Foe One', 'Foe Two', 'Buddy'].every((n) => cover.includes(n)) && !cover.includes('Bystander'),
  `a Sweep measures everyone in reach, friends too, and nobody else (${cover.replace(/\n/g, ' | ')})`);
ok(!!missed && (missed.roll.modWhy ?? []).some((w) => /Foe One: .*−2 Sweep/.test(w)), 'and takes −2 on each');
const bought = missed && await until(8, async () => {
  await sleep(250);
  const dmg = waitFor(sock, 'chatMsg', 7500, (p) => /damage roll[\s\S]*vs\. (Foe|Buddy)/.test(p.msg?.text ?? '')).catch(() => null);
  sock.emit('bennyUse', { characterId: chad.ch.id, use: 'reroll-trait', messageId: benny?.traitMsgIds?.at(-1) ?? missed.id });
  return (await dmg)?.msg ?? null;
});
ok(!!bought && !/No damage/.test(bought.text), `a Benny that turns a miss into a hit rolls real damage (${(bought?.text ?? 'never landed').replace(/\n/g, ' | ')})`);
await sleep(9000); // let the rest of that swing's damage cards land

// ---- in a fight: once per turn, one action however many are hit
const up = waitFor(sock, 'initiativeState', 6000, (p) => p.state?.active === true);
sock.emit('initAdd', { tokenId: chad.tok.id, name: 'Chad' });
sock.emit('initAdd', { tokenId: foe1.tok.id, name: 'Foe One' });
sock.emit('initSetActive', { active: true });
await up;
const why = (m) => (m.roll?.modWhy ?? []).join(' | ');
const swing = async (id) => { const c = card(/Chad (attacks|sweeps)/); act(id, foe1.tok); return c; };

const a1 = await swing('attack:0');
ok(!/Multi-Action/.test(why(a1)), 'first attack: no penalty');
const a2 = await swing('attack:1');
ok(/Two-Fisted/.test(why(a2)) && !/[−-]\d Multi-Action/.test(why(a2)), `second weapon rides free with Two-Fisted (${why(a2)})`);
await sleep(200);
ok(budgets[chad.tok.id]?.actions === 1, `and is not counted as an action (${budgets[chad.tok.id]?.actions})`);
const s1 = await swing('sweep:attack:0');
ok(/[−-]2 Multi-Action/.test(why(s1)) && !/[−-]4 Multi-Action/.test(why(s1)), 'a Sweep after that is the second action: −2 for every target, not more for each');
await sleep(200);
ok(budgets[chad.tok.id]?.actions === 2 && budgets[chad.tok.id]?.swept === true, 'the Sweep cost one action and is marked used');
lastError = '';
act('sweep:attack:0', chad.tok);
await sleep(400);
ok(/once per turn/.test(lastError), 'a second Sweep this turn is refused');

// ---- sales tax
const made = waitFor(sock, 'shops', 6000, (p) => p.shops.some((s) => s.name === 'Staff Shop'));
sock.emit('createShop', { name: 'Staff Shop' });
const shop = (await made).shops.find((s) => s.name === 'Staff Shop');
const taxed = waitFor(sock, 'shops', 6000, (p) => p.shops.some((s) => s.id === shop.id && s.taxPct === 10));
sock.emit('updateShop', { shopId: shop.id, taxPct: 10, items: [{ name: 'Net', price: 25 }] });
await taxed;
const purse = waitFor(sock, 'characterUpserted', 6000, (p) => p.character.id === foe2.ch.id && p.character.sheet.dollars === 54.9);
sock.emit('updateCharacter', { characterId: foe2.ch.id, patch: { dollars: 54.9 } });
await purse;
const buy = (left) => {
  const w = waitFor(sock, 'characterUpserted', 3000, (p) => p.character.id === foe2.ch.id && p.character.sheet.dollars === left).catch(() => null);
  sock.emit('buyItem', { shopId: shop.id, itemIndex: 0, characterId: foe2.ch.id });
  return w;
};
ok(await buy(27.4), '10% tax on a 25 item takes 27.50 and keeps the half');
const strict = waitFor(sock, 'shops', 6000, (p) => p.shops.some((s) => s.id === shop.id && s.allowDebt === false));
sock.emit('updateShop', { shopId: shop.id, allowDebt: false });
await strict;
lastError = '';
sock.emit('buyItem', { shopId: shop.id, itemIndex: 0, characterId: foe2.ch.id });
await sleep(400);
ok(/27\.5 with tax/.test(lastError), `27.40 covers the price but not the tax, so it is refused (${lastError.slice(0, 70)})`);

const open = waitFor(sock, 'shops', 6000, (p) => p.shops.some((s) => s.id === shop.id && s.allowDebt === true && s.taxPct === 10));
sock.emit('updateShop', { shopId: shop.id, allowDebt: true });
await open;
ok(await buy(-0.1), 'with debt allowed, the same purchase goes through and leaves the purse below zero');

sock.close();
console.log('');
console.log(failures === 0 ? 'edges: all checks passed' : `edges: ${failures} check(s) FAILED`);
await sleep(300);
process.exit(failures ? 1 : 0);
