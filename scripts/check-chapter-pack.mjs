/**
 * Chapter packs: a prepared chapter loaded into a campaign that already exists.
 *
 * The promise is "only adds": the maps the DM already has are still there,
 * a second load is refused rather than doubling everything, a player cannot
 * load one, and a campaign in another system is not offered it.
 *
 * Run against a server on a throwaway DATA_DIR:
 *   node scripts/check-chapter-pack.mjs http://localhost:3116
 */
import { io } from 'socket.io-client';
const BASE = process.argv[2];
let failures = 0;
const ok = (c, l, d = '') => { console.log(`  ${c ? 'ok  ' : 'FAIL'} ${l}${d ? ` -- ${d}` : ''}`); if (!c) failures++; };
async function api(path, body, token, method) {
  const res = await fetch(`${BASE}${path}`, { method: method ?? (body ? 'POST' : 'GET'),
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}
async function login(u, p) { let r = await api('/api/register', { username: u, password: p }); if (r.status !== 200) r = await api('/api/login', { username: u, password: p }); return r.data; }
const connect = (t) => new Promise((res, rej) => { const s = io(BASE, { auth: { token: t } }); s.on('connect', () => res(s)); s.on('connect_error', rej); });
function waitFor(sock, ev, ms = 8000, f = () => true) {
  return new Promise((resolve, reject) => { const t = setTimeout(() => { sock.off(ev, h); reject(new Error(`timeout ${ev}`)); }, ms);
    function h(p) { if (!f(p)) return; clearTimeout(t); sock.off(ev, h); resolve(p); } sock.on(ev, h); });
}

const dm = await login('packdm', 'test1234');
const pl = await login('packplayer', 'test1234');
const camp = (await api('/api/campaigns', { name: 'Pack Test', system: 'swade' }, dm.token)).data.campaign;
await api('/api/campaigns/join', { inviteCode: camp.inviteCode }, pl.token);
const other = (await api('/api/campaigns', { name: 'Pack Test 5e', system: 'dnd5e' }, dm.token)).data.campaign;

const list = await api(`/api/campaigns/${camp.id}/chapter-packs`, null, dm.token);
const pack = list.data.packs?.find((p) => p.id === 'csb-ch3-stable-government');
ok(list.status === 200 && !!pack && pack.loaded === false, 'a SWADE campaign is offered the chapter, not yet loaded');
if (other) {
  const none = await api(`/api/campaigns/${other.id}/chapter-packs`, null, dm.token);
  ok(none.status === 200 && none.data.packs.length === 0, 'a campaign in another system is offered nothing');
}
ok((await api(`/api/campaigns/${camp.id}/chapter-packs`, null, pl.token)).status === 403, 'a player cannot list packs');
ok((await api(`/api/campaigns/${camp.id}/chapter-packs/${pack.id}`, null, pl.token, 'POST')).status === 403, 'a player cannot load one');

// What the DM had before, by id.
const s1 = await connect(dm.token);
const st1 = waitFor(s1, 'campaignState');
s1.emit('joinCampaign', { campaignId: camp.id });
const before = await st1;
const mapListed = waitFor(s1, 'mapList', 15000, (p) => p.maps.length > 1);

const applied = await api(`/api/campaigns/${camp.id}/chapter-packs/${pack.id}`, null, dm.token, 'POST');
const r = applied.data.report ?? {};
ok(applied.status === 200, 'the DM loads it', applied.data.error ?? '');
ok(r.maps === 10, '10 maps', String(r.maps));
ok(r.handouts === 19, '19 handouts', String(r.handouts));
ok(r.tables === 10, '10 rollable tables', String(r.tables));
ok(r.compendiumItems === 18, '18 compendium props', String(r.compendiumItems));
ok(r.counters === 1 && r.shops === 1, 'one Ego Meter, one market stall');
ok(r.tokens === r.characters && r.tokens > 60, 'one sheet per token', `${r.tokens} tokens`);
ok(r.chests === 11, '11 chests placed', String(r.chests));

const pushed = await mapListed.catch(() => null);
ok(!!pushed && pushed.maps.length === 11, 'the map list is pushed to the DM without a rejoin', String(pushed?.maps.length));
ok(!!pushed && pushed.maps.some((m) => m.id === before.campaign.activeMapId), 'the map that was there is still there');
s1.close();

const again = await api(`/api/campaigns/${camp.id}/chapter-packs/${pack.id}`, null, dm.token, 'POST');
ok(again.status === 409, 'a second load is refused', again.data.error ?? '');
const relist = await api(`/api/campaigns/${camp.id}/chapter-packs`, null, dm.token);
ok(relist.data.packs.find((p) => p.id === pack.id).loaded === true, 'and the pack now reads as loaded');

// A fresh join sees the whole chapter.
const s2 = await connect(dm.token);
const st2 = waitFor(s2, 'campaignState');
s2.emit('joinCampaign', { campaignId: camp.id });
const after = await st2;
ok(after.campaign.activeMapId === before.campaign.activeMapId, 'the active map did not move');
s2.close();

// The auditions pack: finished maps, and the chapter's own Quintus and Severin
// rather than second copies of them.
const opening = 'csb-ch3-citizens-council';
const aud = await api(`/api/campaigns/${camp.id}/chapter-packs/${opening}`, null, dm.token, 'POST');
const a = aud.data.report ?? {};
ok(aud.status === 200 && a.maps === 2, 'the auditions load on top: 2 maps', aud.data.error ?? '');
ok(a.handouts === 13, '13 handouts', String(a.handouts));
ok(a.tokens - a.characters === 4, 'Quintus, Severin, the goat and its owner reuse a sheet', `${a.tokens} tokens, ${a.characters} sheets`);
const s3 = await connect(dm.token);
const st3 = waitFor(s3, 'campaignState');
s3.emit('joinCampaign', { campaignId: camp.id });
const full = await st3;
const people = (n) => full.characters.filter((c) => c.name === n).length;
ok(people('Quintus Formulatus') === 1 && people('Marcus Severin') === 1 && people('Goat Owner') === 1, 'nobody is doubled');
const hallId = full.maps.find((m) => m.name === 'Rome: Council Audition Hall')?.id;
const shown = waitFor(s3, 'mapState', 8000, (p) => p.map?.id === hallId).catch(() => null);
s3.emit('viewMap', { mapId: hallId });
const hall = await shown;
ok(hall?.map.bgWidth === 1672 && hall?.map.bgHeight === 941, 'the hall has its art at full size', `${hall?.map.bgWidth}x${hall?.map.bgHeight}`);
const art = hall?.map.bgUrl ? await fetch(`${BASE}${hall.map.bgUrl}`) : null;
ok(art?.status === 200 && Number((await art.arrayBuffer()).byteLength) > 100000, 'and the picture is really served');
const sev = hall?.tokens?.find((t) => t.name === 'Marcus Severin');
ok(sev?.layer === 'gm', 'Severin waits on the GM layer');
s3.close();

// Nothing a pack loads may reach a player who has not been there: not the map
// names, not the handouts, not an open shop, not a prop in the compendium.
const ps = await connect(pl.token);
const heard = [];
ps.onAny((ev, p) => heard.push(`${ev} ${JSON.stringify(p)}`));
const pst = waitFor(ps, 'campaignState');
ps.emit('joinCampaign', { campaignId: camp.id });
await pst;
await new Promise((r) => setTimeout(r, 800));
const spoilers = ['Council Audition Hall', 'Applicants’ Courtyard', 'Citizenship Packet', 'Painted Sign', 'Applicant Token', 'Applicants’ Refreshments', 'Severin', 'Goat', 'Crispina', 'Chancery'];
// The compendium props of Chapter 3 proper are named for the DM to hand out and were always public.
const leaked = spoilers.filter((w) => heard.some((h) => !h.startsWith('customItems') && !h.startsWith('campaignState') && h.includes(w)));
const inState = heard.filter((h) => h.startsWith('campaignState')).map((h) => { const o = JSON.parse(h.slice(14)); delete o.customItems; return JSON.stringify(o); }).join('');
leaked.push(...spoilers.filter((w) => inState.includes(w)));
ok(heard.length > 3 && leaked.length === 0, 'a player is told nothing about any of it', leaked.join(', '));
ok(!heard.some((h) => h.includes('Applicant Token')), 'and the auditions put nothing in the compendium');
ps.close();
await new Promise((r) => setTimeout(r, 300));

console.log(failures ? `\n${failures} failure(s)` : '\nchapter pack: all good');
process.exit(failures ? 1 : 0);
