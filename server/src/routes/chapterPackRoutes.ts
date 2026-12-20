import { Router } from 'express';
import type { Server } from 'socket.io';
import { S2C } from 'shared';
import { requireAuth, type AuthedRequest } from '../auth.js';
import { campaigns, customItems, maps } from '../db/repos.js';
import { campaignRoom, dmRoom } from '../live/hub.js';
import { broadcastDirectory } from '../live/directory.js';
import { broadcastHandouts, broadcastTables } from '../live/handlers/table.js';
import { broadcastShops, broadcastWorldFolders } from '../live/handlers/world.js';
import { applyChapterPack, packAlreadyLoaded, type ChapterPack } from '../packs/chapterPack.js';
import { CSB_CHAPTER_3 } from '../packs/csbChapter3.js';
import { CSB_AUDITIONS } from '../packs/csbAuditions.js';

/**
 * Chapter packs over HTTP: the DM asks what prepared chapters fit this
 * campaign, and loads one. Loading only adds — see chapterPack.ts.
 */
const PACKS: ChapterPack[] = [CSB_CHAPTER_3, CSB_AUDITIONS];

/** Injected once the socket server exists; routes are mounted before it. */
let ioRef: Server | null = null;
export function attachChapterPackIo(io: Server): void { ioRef = io; }

export const chapterPackRouter = Router();

function isDmOf(req: AuthedRequest, campaignId: string): boolean {
  return campaigns.memberRole(campaignId, req.user!.id) === 'dm';
}

chapterPackRouter.get('/campaigns/:id/chapter-packs', requireAuth, (req, res) => {
  const campaign = campaigns.byId(req.params.id);
  if (!campaign) return res.status(404).json({ error: 'No such campaign.' });
  if (!isDmOf(req as AuthedRequest, campaign.id)) return res.status(403).json({ error: 'DM only.' });
  return res.json({
    packs: PACKS.filter((p) => p.system === campaign.system).map((p) => ({
      id: p.id, name: p.name, summary: p.summary, loaded: packAlreadyLoaded(p, campaign.id),
    })),
  });
});

chapterPackRouter.post('/campaigns/:id/chapter-packs/:packId', requireAuth, (req, res) => {
  const campaign = campaigns.byId(req.params.id);
  if (!campaign) return res.status(404).json({ error: 'No such campaign.' });
  if (!isDmOf(req as AuthedRequest, campaign.id)) return res.status(403).json({ error: 'DM only.' });
  const pack = PACKS.find((p) => p.id === req.params.packId);
  if (!pack) return res.status(404).json({ error: 'No such chapter pack.' });

  let report;
  try {
    report = applyChapterPack(pack, campaign.id, campaign.system, (req as AuthedRequest).user!.id);
  } catch (err) {
    return res.status(409).json({ error: err instanceof Error ? err.message : 'The chapter could not be loaded.' });
  }

  // Everything above was written outside the socket flow, so say so. The DM's
  // own client reloads after this; these keep anyone else at the table honest.
  if (ioRef) {
    ioRef.to(dmRoom(campaign.id)).emit(S2C.MAP_LIST, { maps: maps.forCampaign(campaign.id) });
    ioRef.to(campaignRoom(campaign.id)).emit(S2C.CUSTOM_ITEMS, { items: customItems.forCampaign(campaign.id) });
    broadcastWorldFolders(ioRef, campaign.id);
    broadcastDirectory(ioRef, campaign.id);
    broadcastHandouts(ioRef, campaign.id);
    broadcastTables(ioRef, campaign.id);
    broadcastShops(ioRef, campaign.id);
  }
  return res.json({ report });
});
