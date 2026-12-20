/**
 * The Roman field gadgets, worked by a PLAYER: charges, stored seals, the
 * Olive's mist, and a Lens report that only the DM may read.
 *
 * Run against a server started on a throwaway DATA_DIR:
 *   node scripts/check-gadgets.mjs http://localhost:3103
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
const dm = await login('gadgetdm', 'test1234');
const pl = await login('gadgetpl', 'test1234');
const camp = (await api('/api/campaigns', { name: 'Gadget Test', system: 'swade' }, dm.token)).data.campaign;
await api('/api/campaigns/join', { inviteCode: camp.inviteCode }, pl.token);
const sock = await connect(dm.token);
const psock = await connect(pl.token);
const st = waitFor(sock, 'campaignState');
sock.emit('joinCampaign', { campaignId: camp.id });
const mapId = (await st).campaign.activeMapId;
const pst = waitFor(psock, 'campaignState');
psock.emit('joinCampaign', { campaignId: camp.id });
await pst;
let err = '';
psock.on('errorMsg', (e) => { err = e.message ?? JSON.stringify(e); });
const heard = { dm: [], pl: [] };
sock.on('chatMsg', (p) => heard.dm.push(p.msg?.text ?? ''));
psock.on('chatMsg', (p) => heard.pl.push(p.msg?.text ?? ''));

const made = waitFor(sock, 'characterUpserted', 6000, (p) => p.character.name === 'Agent');
psock.emit('createCharacter', { name: 'Agent', system: 'swade' });
const id = (await made).character.id;
const names = ['Imperial Signet Emulator', 'Vox Populi', 'Equine Rapport Interface', "Neptune's Knot", 'Augur’s Lens', 'The Emergency Olive'];
let sheet = null;
sock.on('characterUpserted', (p) => { if (p.character.id === id) sheet = p.character.sheet; });
sock.emit('updateCharacter', { characterId: id, patch: { inventory: names.map((name) => ({ name, qty: 1 })) } });
const tok = async (name, q, r, more = {}) => {
  const t = waitFor(sock, 'tokenUpserted', 6000, (p) => p.token.name === name);
  sock.emit('createToken', { mapId, name, q, r, layer: 'token', ...more });
  return (await t).token;
};
await tok('Agent tok', 5, 5, { characterId: id });
await tok('Lurker', 7, 5, { layer: 'gm' });
await tok('Faraway', 20, 5);
const use = async (i, text, verb = 'use') => {
  err = '';
  psock.emit('gadgetUse', { characterId: id, index: i, name: names[i], verb, text });
  await sleep(250);
  return err;
};

ok(/Scan/.test(await use(0, 'a decree')), 'the Signet will not stamp before it has scanned a seal');
ok(await use(0, 'Seal of Caligula', 'scan') === '' && sheet.inventory[0].scanned === 'Seal of Caligula', 'scanning stores the seal');
for (let i = 0; i < 3; i++) await use(0, 'a decree');
ok(heard.pl.filter((t) => /copy of the seal \(Seal of Caligula\) on a decree/.test(t)).length === 3, 'it stamps three times');
ok(/no uses left/.test(await use(0, 'a fourth')), 'and not a fourth');

await use(1, 'Ave!'); await use(1, 'Ave!');
ok(heard.pl.filter((t) => /Vox Populi — “Ave!”/.test(t)).length === 2 && /no uses left/.test(await use(1, 'Ave!')), 'Vox Populi speaks twice');
ok(await use(2, 'calm') === '' && await use(3, 'anchor to mast') === '' && await use(3, 'again') === '', 'the bridle and the knot never run out');

await use(4);
const report = heard.dm.find((t) => /Within 6″ of Agent/.test(t)) ?? '';
ok(/Lurker \(hidden\)/.test(report) && !/Faraway/.test(report), `the Lens tells the DM what is within 6 tiles (${report.slice(0, 70)})`);
ok(!heard.pl.some((t) => /Lurker/.test(t)), 'and the player is never sent the hidden name');

const cloud = waitFor(psock, 'mapZones', 6000).catch(() => null);
await use(5);
const z = (await cloud)?.zones?.at(-1);
ok(z?.roundsLeft === 3 && z?.hex.q === 5 && z?.hex.r === 5 && z?.penalty === -4, 'the Olive puts three rounds of mist on the agent');
ok(/has been used/.test(await use(5)) && sheet.inventory[5].qty === 0, 'and there is only one olive');
const thin = waitFor(psock, 'mapZones', 6000, (p) => p.zones.length === 0).catch(() => null);
sock.emit('advanceTime', { step: 'minute' });
ok(await thin, 'outside a fight the mist clears as the clock moves');

sock.close(); psock.close();
console.log('');
console.log(failures === 0 ? 'gadgets: all checks passed' : `gadgets: ${failures} check(s) FAILED`);
await sleep(300);
process.exit(failures ? 1 : 0);
