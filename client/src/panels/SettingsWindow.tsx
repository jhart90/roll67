import { useEffect, useState } from 'react';
import type { DiceSpeed } from 'shared';
import { authHeaders } from '../api';
import { intents, useGameStore } from '../store/game';
import { openWindow } from '../store/windowManager';
import {
  MAP_COLORS_DEFAULT, ROLL_DETAILS, UI_THEMES, readClosedSections, saveClosedSections, type MapColors,
} from '../util/appearance';
import { WHEEL_COLORS } from '../util/palette';

/**
 * Everything about how the game looks and sounds to YOU.
 *
 * Nothing here is campaign state — two people at the same table can run
 * different themes and different wall colors without arguing about it. What
 * IS shared with another surface (the volume sliders, your token color) reads
 * and writes the same store fields those surfaces do, so the two can never
 * disagree: there is one value, shown twice.
 */
/**
 * One foldable section of the window.
 *
 * The header IS the control — the whole strip toggles, not just the caret, so
 * the target is the full width of the window rather than a 10px glyph. Which
 * sections are folded is remembered per browser, because a fold you have to
 * redo every time you open settings is worse than no fold at all.
 */
function Section({ title, closed, onToggle, children }: {
  title: string;
  closed: Set<string>;
  onToggle: (title: string) => void;
  children: React.ReactNode;
}) {
  const open = !closed.has(title);
  return (
    <>
      <button
        className="settings-head settings-head-btn"
        aria-expanded={open}
        title={open ? `Collapse ${title}` : `Expand ${title}`}
        onClick={() => onToggle(title)}
      >
        <span className="settings-caret">{open ? '▾' : '▸'}</span>
        {title}
      </button>
      {open && <div className="settings-section">{children}</div>}
    </>
  );
}

export function SettingsWindow() {
  const audioState = useGameStore((s) => s.audioState);
  const tracks = useGameStore((s) => s.audioTracks);
  const musicVolume = useGameStore((s) => s.localMusicVolume);
  const sfxVolume = useGameStore((s) => s.localSfxVolume);
  // Read back off presence, which is where it lives — never chosen means on.
  const turnGuide = useGameStore((s) => {
    const me = s.members.find((m) => m.userId === s.you?.userId);
    return me?.turnGuide !== false;
  });
  const setMusic = useGameStore((s) => s.setLocalMusicVolume);
  const setSfx = useGameStore((s) => s.setLocalSfxVolume);
  const theme = useGameStore((s) => s.uiTheme);
  const setTheme = useGameStore((s) => s.setUiTheme);
  const colors = useGameStore((s) => s.mapColors);
  const setColors = useGameStore((s) => s.setMapColors);
  const rollDetail = useGameStore((s) => s.rollDetail);
  const setRollDetail = useGameStore((s) => s.setRollDetail);
  const you = useGameStore((s) => s.you);
  const members = useGameStore((s) => s.members);
  const isDm = useGameStore((s) => s.isDm());

  const nowPlaying = tracks.find((t) => t.id === audioState.trackId);
  const myColor = members.find((m) => m.userId === you?.userId)?.playerColor ?? null;

  const [closed, setClosed] = useState<Set<string>>(() => new Set(readClosedSections()));
  function toggleSection(title: string) {
    setClosed((prev) => {
      const next = new Set(prev);
      next.has(title) ? next.delete(title) : next.add(title);
      saveClosedSections([...next]);
      return next;
    });
  }

  const patch = (over: Partial<MapColors>) => setColors({ ...colors, ...over });

  return (
    <div className="settings-window">
      <Section title="Sound" closed={closed} onToggle={toggleSection}>

      <div className="settings-row">
        <span className="settings-label">Now playing</span>
        <span className="settings-value">
          {nowPlaying
            ? <>{audioState.playing ? '▶' : '❚❚'} {nowPlaying.title}</>
            : <span className="dim">nothing playing</span>}
        </span>
      </div>

      {/* The same two values the jukebox shows. One store field each, so
          moving either slider moves the other. */}
      <VolumeRow label="Music" value={musicVolume} onChange={setMusic} />
      <VolumeRow label="Effects" value={sfxVolume} onChange={setSfx} />

      </Section>

      <Section title="Visual" closed={closed} onToggle={toggleSection}>

      <div className="settings-row">
        <span className="settings-label">Interface</span>
        <span className="settings-value settings-themes">
          {UI_THEMES.map((t) => (
            <button
              key={t.id}
              className={`settings-theme ${theme === t.id ? 'on' : ''}`}
              title={t.hint}
              onClick={() => setTheme(t.id)}
            >
              {t.label}
            </button>
          ))}
        </span>
      </div>

      {/* Where a roll's modifier shows its working. The tooltip keeps the log
          compact; itemizing it in the card costs a few lines and asks nothing
          of the reader, which is the better trade on a touchscreen or a
          shared screen. Same words either way. */}
      <div className="settings-row">
        <span className="settings-label">Roll modifiers</span>
        <span className="settings-value settings-themes">
          {ROLL_DETAILS.map((d) => (
            <button
              key={d.id}
              className={`settings-theme ${rollDetail === d.id ? 'on' : ''}`}
              title={d.hint}
              onClick={() => setRollDetail(d.id)}
            >
              {d.label}
            </button>
          ))}
        </span>
      </div>

      {/* An account setting rather than a local one: a guide belongs to the
          person being taught, so the DM standing in for them sees what THEY
          would see. The label says what it is; the guide explains itself. */}
      <div className="settings-row">
        <span className="settings-label">Combat turn guide</span>
        <span className="settings-value">
          <input
            type="checkbox"
            checked={turnGuide}
            title="Show what is left to spend this turn, over the map, on your turn"
            onChange={(e) => intents.setTurnGuide(e.target.checked)}
          />
        </span>
      </div>

      <ColorRow
        label="Walls" color={colors.wall} opacity={colors.wallOpacity}
        onColor={(wall) => patch({ wall })} onOpacity={(wallOpacity) => patch({ wallOpacity })}
      />
      <ColorRow
        label="Doors (closed)" color={colors.doorClosed} opacity={colors.doorClosedOpacity}
        onColor={(doorClosed) => patch({ doorClosed })} onOpacity={(doorClosedOpacity) => patch({ doorClosedOpacity })}
      />
      <ColorRow
        label="Doors (open)" color={colors.doorOpen} opacity={colors.doorOpenOpacity}
        onColor={(doorOpen) => patch({ doorOpen })} onOpacity={(doorOpenOpacity) => patch({ doorOpenOpacity })}
      />
      <div className="settings-row">
        <span className="settings-label" />
        <span className="settings-value">
          <button className="link" onClick={() => setColors({ ...MAP_COLORS_DEFAULT })}>
            reset map colors
          </button>
        </span>
      </div>

      {/* Your token color — the same account setting the pill at the bottom
          of the screen edits, through the same intent, so they always agree. */}
      <div className="settings-row">
        <span className="settings-label">Your color</span>
        <span className="settings-value settings-swatches">
          {WHEEL_COLORS.map((c) => (
            <button
              key={c}
              className={`settings-swatch ${myColor === c ? 'on' : ''}`}
              style={{ background: c }}
              title={c}
              onClick={() => intents.setPlayerColor(c)}
            />
          ))}
        </span>
      </div>

      <p className="dim settings-note">
        These are yours alone — they are stored on this browser and change
        nothing for anyone else at the table.
      </p>

      </Section>

      {isDm && <DmSection closed={closed} onToggle={toggleSection} />}
    </div>
  );
}

function VolumeRow({ label, value, onChange }: {
  label: string; value: number; onChange: (v: number) => void;
}) {
  return (
    <label className="settings-row">
      <span className="settings-label">{label}</span>
      <span className="settings-value">
        <input
          type="range" min={0} max={1} step={0.01} value={value}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <span className="settings-pct">{Math.round(value * 100)}%</span>
      </span>
    </label>
  );
}

function ColorRow({ label, color, opacity, onColor, onOpacity }: {
  label: string; color: string; opacity: number;
  onColor: (v: string) => void; onOpacity: (v: number) => void;
}) {
  return (
    <label className="settings-row">
      <span className="settings-label">{label}</span>
      <span className="settings-value">
        <input type="color" value={color} onChange={(e) => onColor(e.target.value)} />
        <input
          type="range" min={0.05} max={1} step={0.05} value={opacity}
          title="Opacity"
          onChange={(e) => onOpacity(Number(e.target.value))}
        />
        <span className="settings-pct">{Math.round(opacity * 100)}%</span>
      </span>
    </label>
  );
}

/** Bytes as the DM reads them: MB to one decimal, GB once that gets silly. */
function mb(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / (1024 ** 3)).toFixed(2)} GB`;
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 ** 2)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

/** The speeds, and what each is FOR — the tooltip is the whole explanation. */
const DICE_SPEEDS: Array<{ id: DiceSpeed; label: string; hint: string }> = [
  { id: 'cinematic', label: 'Cinematic', hint: 'Full throw, with a long beat between rolls to read each result. Best for a small table.' },
  { id: 'brisk', label: 'Brisk', hint: 'Full throw, short beat between rolls. Roughly halves the time a busy round spends on dice.' },
  { id: 'instant', label: 'Instant', hint: 'No dice thrown — results appear immediately. The card still shows every die.' },
];

/**
 * The DM's half of the settings window: the two things here that are not
 * personal preference.
 *
 * Dice speed is a CAMPAIGN setting on purpose. If one player runs instant and
 * another runs the full throw, the first knows the result several seconds
 * before the second — and reacts where everyone can see. One number for the
 * table, and the DM's to choose.
 */

/**
 * Prepared chapters that fit this campaign's system. Loading one only adds
 * maps, NPCs, handouts and tables; nothing already in the campaign moves.
 * Two clicks, because twenty maps' worth of prep is tedious to delete by hand.
 */
function ChapterPacks({ campaignId }: { campaignId: string }) {
  const [packs, setPacks] = useState<Array<{ id: string; name: string; summary: string; loaded: boolean }>>([]);
  const [armed, setArmed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/api/campaigns/${campaignId}/chapter-packs`, { headers: authHeaders() })
      .then((r) => (r.ok ? r.json() : { packs: [] }))
      .then((d) => { if (live) setPacks(d.packs ?? []); })
      .catch(() => { /* no packs is a fine answer */ });
    return () => { live = false; };
  }, [campaignId]);

  async function load(id: string) {
    setBusy(true);
    try {
      const res = await fetch(`/api/campaigns/${campaignId}/chapter-packs/${id}`, { method: 'POST', headers: authHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'The chapter could not be loaded.');
      // Maps, sheets, tokens and chests all arrived outside the socket flow;
      // a reload is the one way to be sure every list shows them.
      window.location.reload();
    } catch (err) {
      useGameStore.getState().toast(err instanceof Error ? err.message : 'The chapter could not be loaded.');
      setBusy(false);
      setArmed(null);
    }
  }

  if (packs.length === 0) return null;
  return (
    <>
      {packs.map((p) => (
        <div className="settings-row" key={p.id}>
          <span className="settings-label">Chapter pack</span>
          <span className="settings-value" title={p.summary}>
            {p.name}{' — '}
            {p.loaded ? (
              <span>loaded</span>
            ) : armed === p.id ? (
              <>
                <button className="link" disabled={busy} onClick={() => load(p.id)}>
                  {busy ? 'loading…' : 'yes, add it to this campaign'}
                </button>
                {!busy && <button className="link" onClick={() => setArmed(null)}>not now</button>}
              </>
            ) : (
              <button className="link" title={p.summary} onClick={() => setArmed(p.id)}>load</button>
            )}
          </span>
        </div>
      ))}
    </>
  );
}

function DmSection({ closed, onToggle }: { closed: Set<string>; onToggle: (t: string) => void }) {
  const campaign = useGameStore((s) => s.campaign);
  const speed = campaign?.diceSpeed ?? 'cinematic';
  const [busy, setBusy] = useState(false);
  const [armWipe, setArmWipe] = useState(false);
  // null = not editing; a string = the draft in the rename box.
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const storage = useGameStore((s) => s.storageReport);
  // The delete flow, three states: closed, armed (asking for the name), and
  // typing. Kept separate from the rename draft so one can never submit the
  // other.
  const [armDelete, setArmDelete] = useState(false);
  const [deleteDraft, setDeleteDraft] = useState('');

  function submitRename() {
    const trimmed = (nameDraft ?? '').trim();
    if (trimmed && trimmed !== campaign?.name) intents.renameCampaign(trimmed);
    setNameDraft(null);
  }

  // The body is read chunk by chunk rather than as one blob, so the progress
  // window can show bytes against the exact total the server declares. The
  // browser's own download only appears once the whole file is here, which
  // used to be a silent wait of a minute or more on a big campaign.
  async function downloadBackup() {
    if (!campaign) return;
    setBusy(true);
    const progress = (patch: Partial<NonNullable<ReturnType<typeof useGameStore.getState>['backupProgress']>>) =>
      useGameStore.setState((s) => ({ backupProgress: { received: 0, total: 0, files: 0, phase: 'packing', ...s.backupProgress, ...patch } }));
    useGameStore.setState({ backupProgress: { received: 0, total: 0, files: 0, phase: 'packing' } });
    openWindow('backupProgress', 'main', {}, `Backup — ${campaign.name}`);
    try {
      const res = await fetch(`/api/campaigns/${campaign.id}/backup`, { headers: authHeaders() });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Backup failed');
      const total = Number(res.headers.get('content-length')) || 0;
      const files = Number(res.headers.get('x-backup-files')) || 0;
      progress({ total, files, phase: 'downloading' });
      const chunks: BlobPart[] = [];
      let received = 0;
      if (res.body) {
        const reader = res.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          received += value.byteLength;
          progress({ received });
        }
      } else {
        const blob = await res.blob();
        chunks.push(blob);
        received = blob.size;
      }
      if (total > 0 && received !== total) throw new Error(`The download stopped short — ${received} of ${total} bytes arrived. Try again.`);
      const url = URL.createObjectURL(new Blob(chunks, { type: 'application/octet-stream' }));
      const a = document.createElement('a');
      a.href = url;
      const slug = campaign.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'campaign';
      a.download = `${slug}-${new Date().toISOString().slice(0, 10)}.r67campaign`;
      a.click();
      URL.revokeObjectURL(url);
      progress({ received: total || received, total: total || received, phase: 'done', name: a.download });
      useGameStore.getState().toast('Backup saved. Keep it somewhere that isn’t this server.', 'info');
    } catch (err) {
      progress({ phase: 'failed', error: err instanceof Error ? err.message : 'Backup failed' });
      useGameStore.getState().toast(err instanceof Error ? err.message : 'Backup failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Section title="Table (DM)" closed={closed} onToggle={onToggle}>

      {/* A rename is just a new label on the same row — members, invite code,
          maps and history all stay exactly where they are. */}
      <div className="settings-row">
        <span className="settings-label">Campaign name</span>
        <span className="settings-value">
          {nameDraft === null ? (
            <>
              <span className="settings-campaign-name">{campaign?.name}</span>
              <button className="link" onClick={() => setNameDraft(campaign?.name ?? '')}>rename</button>
            </>
          ) : (
            <>
              <input
                className="settings-rename-input"
                value={nameDraft}
                maxLength={60}
                autoFocus
                onChange={(e) => setNameDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') submitRename();
                  if (e.key === 'Escape') setNameDraft(null);
                }}
              />
              <button className="link" disabled={!nameDraft.trim()} onClick={submitRename}>save</button>
              <button className="link" onClick={() => setNameDraft(null)}>cancel</button>
            </>
          )}
        </span>
      </div>

      <div className="settings-row">
        <span className="settings-label">Dice speed</span>
        <span className="settings-value settings-themes">
          {DICE_SPEEDS.map((s) => (
            <button
              key={s.id}
              className={`settings-theme ${speed === s.id ? 'on' : ''}`}
              title={s.hint}
              onClick={() => intents.setDiceSpeed(s.id)}
            >
              {s.label}
            </button>
          ))}
        </span>
      </div>

      <div className="settings-row">
        <span className="settings-label">Chat log</span>
        <span className="settings-value">
          {/* Two clicks, not a browser confirm: the first arms it, and looking
              away disarms it. Erasing months of table history deserves exactly
              one deliberate second thought, and no more ceremony than that. */}
          {armWipe ? (
            <>
              <button className="link danger" onClick={() => { intents.chatWipe(); setArmWipe(false); }}>
                really wipe it all
              </button>
              <button className="link" onClick={() => setArmWipe(false)}>keep it</button>
            </>
          ) : (
            <button
              className="link"
              title="Erases the chat log for everyone, permanently. A backup captures it first if it matters."
              onClick={() => setArmWipe(true)}
            >wipe the whole log</button>
          )}
        </span>
      </div>

      <div className="settings-row">
        <span className="settings-label">Backup</span>
        <span className="settings-value">
          <button
            className="link"
            title="One file holding the whole campaign — sheets, maps, walls, chests, images, chat. Restores from the shelf screen."
            disabled={busy}
            onClick={downloadBackup}
          >
            {busy ? 'packing it up…' : 'download this campaign'}
          </button>
        </span>
      </div>

      {campaign && <ChapterPacks campaignId={campaign.id} />}

      {/* The volume is one bill for the whole server, so this reads across
          every campaign rather than just this one. Asked for, never polled:
          it walks the uploads directory and hashes same-sized files, which is
          cheap on demand and rude on a timer. */}
      <div className="settings-row settings-danger-row">
        <span className="settings-label">Server disk</span>
        <span className="settings-value settings-storage">
          {!storage ? (
            <button className="link" onClick={() => intents.storageGet()}>measure what is on disk</button>
          ) : (
            <>
              <span className="storage-total">{mb(storage.totalBytes)} used</span>
              <span className="storage-lines">
                <span>Uploads <b>{mb(storage.uploadsBytes)}</b> in {storage.uploadsCount} files</span>
                <span>Database <b>{mb(storage.dbBytes)}</b>{storage.walBytes > 0 ? ` (+${mb(storage.walBytes)} journal)` : ''}</span>
                <span className={storage.orphanBytes > 0 ? 'storage-waste' : ''}>
                  Orphaned <b>{mb(storage.orphanBytes)}</b> in {storage.orphanCount} files — nothing points at these
                </span>
                <span className={storage.duplicateBytes > 0 ? 'storage-waste' : ''}>
                  Duplicated <b>{mb(storage.duplicateBytes)}</b> across {storage.duplicateGroups} group(s) — the same bytes stored twice
                </span>
                {storage.sharedBytes > 0 && (
                  <span className="storage-saved">
                    Saved <b>{mb(storage.sharedBytes)}</b> by sharing identical uploads instead of storing them again
                  </span>
                )}
                {storage.missingCount > 0 && (
                  <span className="storage-waste">{storage.missingCount} record(s) whose file is gone — broken images, not wasted space</span>
                )}
              </span>
              {storage.byCampaign.length > 0 && (
                <span className="storage-lines">
                  <b>Biggest campaigns</b>
                  {storage.byCampaign.slice(0, 5).map((c) => (
                    <span key={c.campaignId}>{c.name} — {mb(c.bytes)} in {c.count} files</span>
                  ))}
                </span>
              )}
              {storage.largest.length > 0 && (
                <span className="storage-lines">
                  <b>Biggest files</b>
                  {storage.largest.slice(0, 5).map((f, i) => (
                    <span key={i}>{f.name} — {mb(f.bytes)} · {f.campaign}</span>
                  ))}
                </span>
              )}
              <span className="storage-actions">
                <button className="link" onClick={() => intents.storageGet()}>re-measure</button>
                <button
                  className="link danger"
                  disabled={storage.orphanCount === 0}
                  title={storage.orphanCount === 0
                    ? 'Every upload on disk is still claimed by something.'
                    : 'Delete uploads that no record points at. Anything still referenced is left alone.'}
                  onClick={() => intents.storageSweep()}
                >reclaim {mb(storage.orphanBytes)}</button>
              </span>
            </>
          )}
        </span>
      </div>

      {/* The end of the campaign. Nothing undoes this but a backup, so the
          backup is offered in the same breath, and the DM types the name
          rather than clicking twice — the point is to be sure WHICH campaign
          is being erased, which a second click cannot establish. */}
      <div className="settings-row settings-danger-row">
        <span className="settings-label">Delete</span>
        <span className="settings-value">
          {!armDelete ? (
            <button
              className="link danger"
              title="Erase this campaign and everything in it, for everyone, permanently."
              onClick={() => { setArmDelete(true); setDeleteDraft(''); }}
            >
              delete this campaign
            </button>
          ) : (
            <span className="settings-delete-form">
              <span className="dim">
                This erases every map, sheet, chest and message for everyone, and
                cannot be undone. Download a backup first if you might want it back.
                Type <strong>{campaign?.name}</strong> to confirm.
              </span>
              <input
                className="settings-rename-input"
                value={deleteDraft}
                placeholder={campaign?.name ?? ''}
                autoFocus
                onChange={(e) => setDeleteDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setArmDelete(false);
                  if (e.key === 'Enter' && deleteDraft.trim().toLowerCase() === (campaign?.name ?? '').trim().toLowerCase()) {
                    intents.deleteCampaign(deleteDraft);
                  }
                }}
              />
              <span className="settings-delete-actions">
                <button
                  className="link danger"
                  disabled={deleteDraft.trim().toLowerCase() !== (campaign?.name ?? '').trim().toLowerCase()}
                  onClick={() => intents.deleteCampaign(deleteDraft)}
                >
                  delete it forever
                </button>
                <button className="link" onClick={() => setArmDelete(false)}>keep it</button>
              </span>
            </span>
          )}
        </span>
      </div>
      </Section>
    </>
  );
}
