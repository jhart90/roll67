import type { Server, Socket } from 'socket.io';
import {
  C2S, S2C, roll, systemFor, bestCastLevel, combatActions, hasEdge, offHandEdge, jokerDoubleEdge, calculatingOffset, soakBonus, sweepCaught, sweepBlocked, woundPenalty, critRange, hexDistance, hexToPixel, inBounds, num, rows, str, fmtMod,
  AMMO_BY_ROF, BENNY_FLIP_MS, MAX_WOUNDS, SECONDS_PER_ROUND, TIME_STEPS, restRecovery,
  CHASE_TRACK_DEFAULT, INITIATIVE_SLOTS, chaseIncrement, chaseAction, chaseRangeYards, changePosition, clampToTrack, speedBonus, canFlee, fleePenalty,
  opposedManeuver, ramDamage, boardOutcome, BOARD_MOD, EVADE_MOD, UNSTABLE_PLATFORM_MOD, FALL_FROM_VEHICLE_DAMAGE,
  bumpResult, chaseCritFailure, complicationFor, isComplicationCard, type ChaseTravel,
  isVehicle, maneuveringSkillFor, vehicleHandling, vehicleParry, vehicleWoundCap, repairAttempts, repairOutcome, REPAIR_HOURS_PER_WOUND, SKILLS_SWADE, SKILL_ATTR_SWADE, hasHeavyArmor, isAbomination, isConstruct, isUndead, sizeAttackMod, sizeAttackTag, swadeWoundCap, swadeEffectiveToughness, effectiveCover, coverGradeFor, COVER_LABEL, calledShotTag, clampCalledShotPenalty, dieSides, gangUpBonus, traitModWhy, reachableAlong, skillDie, soakSuccesses, swadeDamageOutcome, traitExpr, type CardBackSpec, type GangUpCombatant, type MapDef, type MapZone, type PlayingCard,
  coverAdjustedDamage, hotPotatoPenalty, type BlastCandidate, type BlastResponsePayload,
  applyDamageDefenses, attackAdvantage, conditionCombat, conditionsOf, critDamageExpr, getCondition, rayBlocked, sightSegments,
  swnMod, isPsychicMishap, rollMishap, hasSavageAttacker, obscureBetween, rangeFigure, tokensCaughtInAoe, usableAmount,
  type AoeShape, type DieRoll, type SheetCard, type RollCalloutInfo, type BennyAwardPayload, type BennyUsePayload, type BleedRollPayload, type ShakenRollPayload, type StunRollPayload, type IncapRollPayload, type IncapDeathPayload, type CombatAimPayload, type CastAoePayload, type Character, type CombatActionPayload, type DeathSavePayload, type Hex, type ImpactKind,
  type InitAddPayload, type InitiativeEntry, type InitRemovePayload, type InitRollMapPayload, type InitSetTurnPayload, type InitUpdatePayload, type InitiativeState,
  type AdvanceTimePayload, type AftermathRollPayload, type ChaseStartPayload, type DramaticTaskStartPayload, type DramaticTaskAdjustPayload, type DramaticTaskCountRollPayload, type DramaticTaskState,
  newDramaticTask, adjustTaskTokens, taskRound, taskStatus, tokensForRoll, isTaskComplication, type ChaseMovePayload, type ChaseActionPayload, type ChaseParticipant, type ChaseState, type HealingRollPayload, type VehicleOocRollPayload, type RepairRollPayload, type RequestSavePayload, type RequestTestPayload, type TestOutcomePayload, type RollBreakdown, type SheetData, type Token, type UndoEntry, type UsePowerPayload,
  buildDeck, shuffleDeck, cardName, cardShort, compareCardEntries, arrangeInitiative, moveInitiativeEntry, ungroupInitiativeEntry, syncInitiativeGroups,
  type InitMovePayload, type InitUngroupPayload, normalizeCardBack, swadeRangedArmor, swnReloadCheck, withRaiseDie,
  type AttackPreviewPayload, type AttackPreviewResultPayload, type CoverGrade, type InitCardCallPayload, type InitCardDrawPayload, type InitDealInPayload, type PendingCardDraw, type ReloadWeaponPayload,
  type InitRollCallPayload, type InitRollMinePayload, type PendingInitiative, type SoakRollPayload,
  swadeWoundsHealed, swadeRangeBand, swadeCritFail, swadeBurstCritFail, swadeAmmoLeft, swadeBennyMax, aoeCentredOnSelf, swadeToughness,
  cardDrawPlan, chooseCard, quickRedraws, type DrawPlan, swadeStowed, sanitizeCard, type CombatAction,
  activationOutcome, backlashPatch, castingBlocker, swadeArcaneExpr, ACTIVATION_TN, FAILED_ACTIVATION_PP,
  durationRounds, durationLabel, tickPowers, toggleFor, type ActivePower,
  fearCheckFailure, fearCheckMod, fearTableRow, fearTableTotal, PANICKED_OUTCOME, type RequestFearPayload,
} from 'shared';
import { campaigns, characters, chat, initiative, maps, tokens, redactChat } from '../../db/repos.js';
import { newId } from '../../db/db.js';
import { campaignRoom, campaignSockets, dmRoom, emitError, safe, sdata, userRoom } from '../hub.js';
import { aimStateFor, applyConditionTo, bennyPurse, emitBennyState, spendBenny as spendOneBenny, critFailFor, swadeHitText, applyHpDelta, applySwadeWoundHeal, breakAim, clearConcentrationEffects, computeHpDelta, dropCarriedLoot, floatHp, persistSheet, noteBennyRollMessage, postStatusLine, recordBennyRoll, recordResistRoll, reverseResistEffects, effectSnap, damageEffects, type ResistEffects, recordSoakRoll, resolveIncapacitation, resolveOutOfControl, takeOocOffer, setAimState, takeBennyRoll, takeSoakOffer } from '../hp.js';
import { socketsSeeingToken, syncMapVision } from '../visionService.js';
import { rollGate } from '../locks.js';
import { applyAdv } from './chat.js';
import { commitMovementForCharacter, emitMoveBudget, hasRunThisTurn, movedThisTurn, resetSwadeTurnMoves } from './tokens.js';

function requireCampaign(socket: Socket) {
  const d = sdata(socket);
  if (!d.campaignId || !d.role) throw new Error('Join a campaign first.');
  return d as typeof d & { campaignId: string; role: 'dm' | 'player' };
}

// A save is always a single d20 roll; client/src/table/dice3d.ts settles a
// single die within ~1700ms (delay 0 + dur up to 1450-1700ms). Add a 1s pause
// on top per the requested "wait for the animation, pause a beat" pacing.
const SAVE_STEP_DELAY_MS = 2800;
/** Between one Sweep target's damage card and the next. */
const SWEEP_DAMAGE_GAP_MS = 3500;

/**
 * Tests the dice have answered but the DM has not yet judged: the win is a
 * fact, what it earns is a ruling. Module scope, because sockets come and go
 * and the judgement may arrive on a different one than called for the Test.
 */
const pendingTests = new Map<string, {
  campaignId: string; targetCharacterId: string; attackerName: string; targetName: string; raise: boolean;
}>();
/** How long the "who is rolling" banner holds. Shorter than the beat
 *  between saves, so it clears before the next name goes up. */
const CALLOUT_HOLD_MS = 2000;

// General form of the same pacing, for rolls with more than one die (e.g. a
// multi-die damage/heal roll): client/src/table/dice3d.ts staggers each die's
// start by 110ms and gives it a 1450-1700ms roll-in (capped at the 12 dice
// the overlay actually renders), so this is that roll's worst-case on-screen
// settle time plus the same 1s pause. Used to delay the moment a roll's HP
// effect (and the floating number over the token) actually lands until after
// its own dice have visibly finished — never before, or the token reacts
// before the player has seen why.
/**
 * How long the client will plausibly animate a roll, plus a beat. MUST stay
 * chain-aware: ace chains animate sequentially (each bonus die waits for its
 * predecessor to land, flash and sit readable), so a count-based estimate
 * undershoots a 3-die chain by seconds and fires impacts/HP while dice are
 * still mid-air. Constants mirror client dice3d.ts: 110 wave stagger, 1700
 * max throw, 1250 ace gap, 12-die display cap, 20s ceiling.
 */
function diceSettleDelayMs(dice: number | Array<{ ace?: boolean }>): number {
  if (typeof dice === 'number') {
    const n = Math.max(1, Math.min(dice, 12));
    return (n - 1) * 110 + 1700 + 1000;
  }
  const shown = dice.slice(0, 12);
  if (shown.length === 0) return 1000;
  const settle: number[] = [];
  let wave = 0;
  let latest = 0;
  shown.forEach((d, i) => {
    const cont = i > 0 && shown[i - 1].ace === true;
    const delay = cont ? settle[i - 1] + 1250 : (wave += i === 0 ? 0 : 110);
    settle[i] = delay + 1700;
    latest = Math.max(latest, settle[i]);
  });
  return Math.min(latest, 20000) + 1000;
}

// How long a ranged shot's travel animation takes on screen (see
// client/src/table/impactFx.tsx's Projectile). Scheduled to land exactly
// when the matching HP_FLOAT fires -- see emitProjectile's call site.
const PROJECTILE_FLIGHT_MS = 500;

/** A ranged attack's shot, timed to arrive right as its damage/heal lands
 *  (see the setTimeout math around this function's call site). */
function emitProjectile(
  io: Server, campaignId: string, mapId: string, fromTokenId: string, toTokenId: string, damageType?: string,
): void {
  io.to(campaignRoom(campaignId)).emit(S2C.PROJECTILE, { mapId, fromTokenId, toTokenId, damageType, flightMs: PROJECTILE_FLIGHT_MS });
}

/** An AoE spell's detonation, timed to play once its damage roll has settled
 *  (see call sites' setTimeout math). Point-target shapes (sphere/cylinder)
 *  get a projectile flight before the burst; self-origin shapes (cone) burst
 *  immediately with no travel time. */
function emitAoeBurst(
  io: Server, campaignId: string, mapId: string, shape: AoeShape, sizeFt: number, sizeHexes: number | undefined, widthFt: number | undefined,
  originHex: Hex, aimHex: Hex, damageType?: string,
): void {
  const flightMs = shape === 'sphere' || shape === 'cylinder' ? PROJECTILE_FLIGHT_MS : 0;
  io.to(campaignRoom(campaignId)).emit(S2C.AOE_BURST, { mapId, shape, sizeFt, sizeHexes, widthFt, originHex, aimHex, damageType, flightMs });
}

/** Players never receive hidden entries; the DM sees everything. The card
 *  deck's remaining contents never leave the server for ANYONE — clients get
 *  only the count (knowing the next card up would spoil the draw). */
/**
 * Stamp each entry with who controls it. Players only ever receive their own
 * character sheets, so they cannot resolve token → character → owner
 * themselves; the initiative window needs it for every combatant to show
 * "controlled by" and to decide who may end the current turn.
 */
function withOwners(campaignId: string, entries: InitiativeEntry[]): InitiativeEntry[] {
  const names = new Map(campaigns.members(campaignId).map((m) => [m.userId, m.username]));
  return entries.map((e) => {
    const tok = e.tokenId ? tokens.byId(e.tokenId) : undefined;
    const ch = tok?.characterId ? characters.byId(tok.characterId) : undefined;
    const ownerUserId = ch?.ownerUserId ?? null;
    return {
      ...e,
      ownerUserId,
      ownerName: ownerUserId ? names.get(ownerUserId) ?? null : null,
      color: tok?.color ?? null,
    };
  });
}

function combatantChar(state: InitiativeState, idx: number): Character | undefined {
  const entry = state.entries[idx];
  const tok = entry?.tokenId ? tokens.byId(entry.tokenId) : undefined;
  return tok?.characterId ? characters.byId(tok.characterId) : undefined;
}

/** The powers currently running on a sheet, as the rules layer wants them. */
function activePowersOf(sheet: SheetData): ActivePower[] {
  return rows(sheet, 'activePowers')
    .map((r) => ({ name: str(r, 'name', ''), rounds: num(r, 'rounds', 0), upkeep: num(r, 'upkeep', 0) }))
    .filter((p) => p.name !== '' && p.rounds > 0);
}

/**
 * Casting a power whose duration is a count of rounds starts the clock. Only
 * round-based durations are filed here — 10 minutes or an hour is the table's
 * business, not the initiative loop's. Recasting a power already running
 * refreshes it rather than stacking a second copy, which is what the book's
 * "starting a new one ends the old" amounts to for a single power.
 */
function startPowerDuration(
  io: Server, campaignId: string, actor: Character,
  action: { label: string; duration?: string; ppCost?: number }, undo: UndoEntry[],
): Character {
  const total = durationRounds(action.duration);
  if (total === undefined) return actor;
  const name = action.label.trim();
  undo.push({ t: 'field', characterId: actor.id, key: 'activePowers', value: rows(actor.sheet, 'activePowers') });

  const kept = activePowersOf(actor.sheet).filter((p) => p.name.toLowerCase() !== name.toLowerCase());
  const next = [...kept, { name, rounds: total, upkeep: action.ppCost ?? 1 }];
  const patch: SheetData = { activePowers: next };
  const toggle = toggleFor(name);
  if (toggle) {
    undo.push({ t: 'field', characterId: actor.id, key: toggle, value: actor.sheet[toggle] ?? false });
    patch[toggle] = true;
  }

  const out = persistSheet(io, campaignId, actor, patch);
  postStatusLine(io, campaignId, `${actor.name} holds ${name} — ${durationLabel(action.duration)}.`);
  return out;
}

/**
 * End of the caster's turn: every running power loses a round, and the ones
 * that hit zero drop off — clearing any sheet toggle they were driving so a
 * lapsed Armor stops quietly adding Toughness.
 */
function expirePowerDurations(io: Server, campaignId: string, ch: Character): Character {
  const active = activePowersOf(ch.sheet);
  if (active.length === 0) return ch;
  const { running, expired } = tickPowers(active);
  if (expired.length === 0 && running.length === active.length) return ch;

  const patch: SheetData = { activePowers: running };
  for (const p of expired) {
    const toggle = toggleFor(p.name);
    if (toggle) patch[toggle] = false;
  }
  const out = persistSheet(io, campaignId, ch, patch);
  for (const p of expired) postStatusLine(io, campaignId, `${ch.name}: ${p.name} runs out.`);
  return out;
}

/**
 * End of a SWADE combatant's turn: Vulnerable and Distracted expire — unless
 * a condition that inflicts them (Stunned, Bound, Entangled) is still active.
 */
function expireTurnConditions(io: Server, campaignId: string, ch: Character): void {
  ch = expirePowerDurations(io, campaignId, ch);
  let conds = conditionsOf(ch.sheet);
  // An aim held all the way through the follow-up turn is lost — the bonus
  // had to ride the FIRST action ('fresh' means the aim was taken THIS turn
  // and survives into the next one).
  if (conds.includes('aiming') && aimStateFor(campaignId, ch.id) !== 'fresh') {
    breakAim(io, campaignId, ch, 'lowers the weapon — the aim expires unused.');
    ch = characters.byId(ch.id) ?? ch;
    conds = conditionsOf(ch.sheet);
  }
  const drop: string[] = [];
  if (conds.includes('vulnerable') && !conds.includes('stunned')) drop.push('vulnerable');
  if (conds.includes('distracted') && !['bound', 'entangled', 'stunned'].some((c) => conds.includes(c))) drop.push('distracted');
  if (drop.length === 0) return;
  persistSheet(io, campaignId, ch, { conditions: conds.filter((c) => !drop.includes(c)) });
  for (const id of drop) {
    postStatusLine(io, campaignId, `${ch.name} is no longer ${getCondition(id)?.label ?? id}.`);
  }
}

/**
 * The Bleeding Out Vigor roll: die on a failure, hang on with a success,
 * stabilize on a raise. Returns false if the character died.
 */
function resolveBleedingOut(io: Server, campaignId: string, ch: Character): boolean {
  const b = roll(traitExpr(ch.sheet, dieSides(String(ch.sheet.vigor ?? 'd4'))));
  const ok = b.total >= 4;
  if (b.total >= 8) {
    persistSheet(io, campaignId, ch, { conditions: conditionsOf(ch.sheet).filter((c) => c !== 'bleeding') });
  } else if (!ok) {
    persistSheet(io, campaignId, ch, { hp: 0 });
  }
  const msg = chat.add(campaignId, {
    userId: null, fromName: 'System', fromCharacter: ch.name, characterId: ch.id, kind: 'roll',
    text: b.total >= 8
      ? `${ch.name} stabilizes — Vigor roll (raise)`
      : ok
        ? `${ch.name} clings to life — Vigor roll`
        : `${ch.name} succumbs to their wounds — Vigor roll failed`,
    roll: { ...b, outcome: ok ? 'success' as const : 'failure' as const }, recipients: null,
  });
  io.to(campaignRoom(campaignId)).emit(S2C.CHAT, { msg });
  if (!ok) postStatusLine(io, campaignId, `💀 ${ch.name} has died.`);
  return ok;
}

/**
 * Start of a SWADE combatant's turn: Bleeding Out (Vigor or die), Stunned
 * (free Vigor to come to), then Shaken (Spirit to shake it off). Each one
 * prompts whoever runs the character — the roll is theirs to click.
 */
function startOfTurnRecovery(io: Server, campaignId: string, chIn: Character): void {
  let ch = chIn;
  const reread = () => { ch = characters.byId(ch.id) ?? ch; };
  // Defend's +4 Parry lasts exactly until this moment — their turn is back.
  if (conditionsOf(ch.sheet).includes('defending')) {
    persistSheet(io, campaignId, ch, { conditions: conditionsOf(ch.sheet).filter((c) => c !== 'defending') });
    postStatusLine(io, campaignId, `${ch.name} is no longer Defending.`);
    reread();
  }

  // Regeneration goes first, and before the Incapacitated gate below: a
  // regenerating creature heals whether or not it is down, and a roll good
  // enough to pull it back over the line stands it up in time to act.
  if (str(ch.sheet, 'regeneration', '') === 'fast' && num(ch.sheet, 'wounds', 0) > 0) {
    resolveFastRegeneration(io, campaignId, ch);
    reread();
  }

  // Bleeding Out: die on a failure, hang on with a success, stabilize on a
  // raise. A player-owned character gets the prompt and rolls it themself;
  // ownerless NPCs roll automatically.
  if (conditionsOf(ch.sheet).includes('bleeding')) {
    // Owned characters prompt their player; the DM's own tokens prompt the DM.
    const room = ch.ownerUserId ? userRoom(ch.ownerUserId) : dmRoom(campaignId);
    io.to(room).emit(S2C.BLEED_PROMPT, { characterId: ch.id, name: ch.name });
    postStatusLine(io, campaignId, `🩸 ${ch.name} is Bleeding Out — waiting on their Vigor roll…`);
    return;
  }
  // Down is down: no Stunned/Shaken recovery while Incapacitated.
  if (conditionsOf(ch.sheet).includes('incapacitated')) return;

  // An aim taken last turn ripens: the FIRST action this turn may collect it.
  if (conditionsOf(ch.sheet).includes('aiming')) setAimState(campaignId, ch.id, 'ready');

  // Stunned: whoever runs this character rolls the free Vigor themself —
  // same prompt pattern as Shaken and Bleeding Out, so every recovery roll
  // is the player's own click.
  if (conditionsOf(ch.sheet).includes('stunned')) {
    const room = ch.ownerUserId ? userRoom(ch.ownerUserId) : dmRoom(campaignId);
    io.to(room).emit(S2C.STUN_PROMPT, { characterId: ch.id, name: ch.name });
  }

  // Shaken: whoever runs this character rolls Spirit themself — the prompt
  // goes to the owning player, or to the DM's screen for their own tokens.
  if (conditionsOf(ch.sheet).includes('shaken')) {
    const room = ch.ownerUserId ? userRoom(ch.ownerUserId) : dmRoom(campaignId);
    io.to(room).emit(S2C.SHAKEN_PROMPT, { characterId: ch.id, name: ch.name });
  }
}

/**
 * SWADE venom.
 *
 * The bite has to actually tell — a hit that does not at least Shake never
 * delivers the poison, which is the rule that stops a venomous creature being
 * a save-or-die machine that ignores armour. Then the victim rolls Vigor,
 * modified by the strength of the poison, and pays for a failure.
 *
 * What failure costs is the creature's own line to state (the Hazards table
 * runs from a level of Fatigue to lethal), so the attack row carries it and
 * this only decides when to ask and what to do with the answer.
 */
function resolvePoison(
  io: Server, campaignId: string, target: Character,
  poison: { mod: number; effect: string; kind?: string }, sourceLabel: string,
): void {
  const fresh = characters.byId(target.id) ?? target;
  const poisonExpr = traitExpr(fresh.sheet, dieSides(String(fresh.sheet.vigor ?? 'd4')), poison.mod);
  const br = roll(poisonExpr);
  const resisted = br.total >= 4;
  const effectWord = poison.effect === 'incapacitated' ? 'Incapacitated'
    : poison.effect === 'shaken' ? 'Shaken'
      : poison.effect === 'paralyzed' ? 'Paralysed'
        : 'a level of Fatigue';
  const label = poison.kind === 'infection' ? 'Infection' : 'Poison';
  const msg = chat.add(campaignId, {
    userId: null, fromName: 'System', kind: 'roll', characterId: fresh.id,
    text: `${fresh.name} resists the ${label.toLowerCase()} from ${sourceLabel} — Vigor roll${poison.mod ? ` ${fmtMod(poison.mod)}` : ''}: ${br.total} vs TN 4\n`
      + (resisted ? `RESISTED — shrugs it off` : `FAILED — ${effectWord}`),
    callout: {
      who: fresh.name, byUserId: fresh.ownerUserId ?? null, tone: 'save',
      what: `resisting ${label.toLowerCase()} — Vigor`,
    },
    roll: { ...br, outcome: resisted ? 'success' as const : 'failure' as const }, recipients: null,
  });
  io.to(campaignRoom(campaignId)).emit(S2C.CHAT, { msg });
  if (resisted) return;
  // Banked before the effect lands below, so a Benny that turns this into a
  // success knows exactly what to take back off.
  recordResistRoll(io, campaignId, fresh, {
    expr: poisonExpr, total: br.total, tn: 4, label: `their resist against the ${label.toLowerCase()}`,
    source: `the ${label.toLowerCase()} from ${sourceLabel}`, msgId: msg.id,
    critFail: swadeRollFailed(fresh, br.dice), settleMs: 1000,
    conditions: poison.effect === 'fatigue' ? [] : [poison.effect === 'paralyzed' ? 'paralyzed' : poison.effect === 'shaken' ? 'shaken' : 'incapacitated'],
    fatigue: poison.effect === 'fatigue',
  });
  if (poison.effect === 'fatigue') {
    // Fatigue is a track, not a condition: two levels and they are out.
    const after = Math.min(2, num(fresh.sheet, 'fatigue', 0) + 1);
    persistSheet(io, campaignId, fresh, { fatigue: after });
    postStatusLine(io, campaignId, `${fresh.name} is Fatigued by ${label.toLowerCase()} (${after} of 2).`);
    if (after >= 2) applyConditionTo(io, campaignId, characters.byId(fresh.id) ?? fresh, 'incapacitated', label.toLowerCase());
    return;
  }
  // Paralysis also Stuns, per the book: rigid AND rattled.
  if (poison.effect === 'paralyzed') {
    applyConditionTo(io, campaignId, fresh, 'stunned', label.toLowerCase());
    applyConditionTo(io, campaignId, characters.byId(fresh.id) ?? fresh, 'paralyzed', label.toLowerCase());
    postStatusLine(io, campaignId, `${fresh.name} is Paralysed — no action of any kind, even speech, for 2d6 rounds.`);
    return;
  }
  applyConditionTo(io, campaignId, fresh, poison.effect === 'shaken' ? 'shaken' : 'incapacitated', label.toLowerCase());
}

/**
 * Fast Regeneration: a Vigor roll at the start of every turn knits a Wound
 * shut, two on a raise — and it happens even while Incapacitated, which is
 * the whole horror of the troll. It gets back up.
 *
 * Rolled rather than prompted: there is no decision in it, so a click would
 * only be a click. It does NOT clear Shaken — flesh closing over is not the
 * same as getting your wits back, and the creature still has to shake that
 * off on its own.
 *
 * What it cannot regenerate — fire for a troll, silver for a werewolf — is
 * the DM's to hold back. Nothing on a sheet records which Wound came from
 * what, so the engine cannot know, and pretending otherwise would be worse
 * than leaving it to the person who watched it happen.
 */
function resolveFastRegeneration(io: Server, campaignId: string, ch: Character): void {
  const br = roll(traitExpr(ch.sheet, dieSides(String(ch.sheet.vigor ?? 'd4'))));
  const healed = swadeWoundsHealed(br.total >= 4, br.total >= 8);
  const outcome = healed > 0
    ? `knits shut ${healed} Wound${healed === 1 ? '' : 's'}`
    : 'the flesh holds where it is';
  const msg = chat.add(campaignId, {
    userId: null, fromName: 'System', kind: 'roll', characterId: ch.id,
    text: `${ch.name} — Regeneration (Vigor): ${outcome}`,
    roll: { ...br, outcome: healed > 0 ? 'success' as const : 'failure' as const }, recipients: null,
  });
  io.to(campaignRoom(campaignId)).emit(S2C.CHAT, { msg });
  if (healed > 0) applySwadeWoundHeal(io, campaignId, ch, healed, false);
}

/**
 * The Stunned recovery: Vigor vs 4 — success comes to (but Vulnerable and
 * Distracted until the end of their next turn); a raise clears those too.
 * Prone stays until they spend the Pace to stand.
 */
export function resolveStunRecovery(io: Server, campaignId: string, ch: Character): void {
  const b = roll(traitExpr(ch.sheet, dieSides(String(ch.sheet.vigor ?? 'd4'))));
  const ok = b.total >= 4;
  if (ok) {
    const raise = b.total >= 8;
    let conds = conditionsOf(ch.sheet).filter((c) => c !== 'stunned');
    conds = raise
      ? conds.filter((c) => c !== 'vulnerable' && c !== 'distracted')
      : [...new Set([...conds, 'vulnerable', 'distracted'])];
    persistSheet(io, campaignId, ch, { conditions: conds });
  }
  const msg = chat.add(campaignId, {
    userId: null, fromName: 'System', fromCharacter: ch.name, characterId: ch.id, kind: 'roll',
    text: ok
      ? `${ch.name} is no longer Stunned${b.total >= 8 ? '' : ' (but Vulnerable and Distracted)'} — Vigor roll`
      : `${ch.name} is still Stunned — Vigor roll`,
    roll: { ...b, outcome: ok ? 'success' as const : 'failure' as const }, recipients: null,
  });
  io.to(campaignRoom(campaignId)).emit(S2C.CHAT, { msg });
}

/** The Shaken recovery: Spirit vs 4 — success stands them back up. */
export function resolveShakenRecovery(io: Server, campaignId: string, ch: Character): void {
  // A construct is +2 to come out of it: there is less of it to rattle.
  const b = roll(traitExpr(ch.sheet, dieSides(String(ch.sheet.spirit ?? 'd4')), isConstruct(ch.sheet) ? 2 : 0));
  const recovered = b.total >= 4;
  if (recovered) {
    persistSheet(io, campaignId, ch, { conditions: conditionsOf(ch.sheet).filter((c) => c !== 'shaken') });
  }
  const msg = chat.add(campaignId, {
    userId: null, fromName: 'System', fromCharacter: ch.name, characterId: ch.id, kind: 'roll',
    text: recovered ? `${ch.name} shakes it off — Spirit roll` : `${ch.name} is still Shaken — Spirit roll`,
    callout: { what: 'shaking it off — Spirit', tone: 'recover' },
    roll: { ...b, outcome: recovered ? 'success' as const : 'failure' as const }, recipients: null,
  });
  io.to(campaignRoom(campaignId)).emit(S2C.CHAT, { msg });
}

/** SWADE Multi-Action tracking: actions taken this turn, per character. */
const swadeActionCounts = new Map<string, Map<string, number>>();

/** Who has spent this turn Recalling a returning weapon (the Plasma-Javelin).
 *  The Recall is the whole turn, so they attack with nothing until their
 *  next one. Cleared with the action ledger. */
const swadeRecalling = new Map<string, Set<string>>();
function recallingThisTurn(campaignId: string, characterId: string): boolean {
  return swadeRecalling.get(campaignId)?.has(characterId) ?? false;
}

/** What each character's Edges have already done this turn, and which weapons
 *  they have swung — the once-per-turn half of the action ledger. */
interface EdgeTurn { used: Set<string>; swung: Array<{ index: number; ranged: boolean }> }
const swadeEdgeTurns = new Map<string, Map<string, EdgeTurn>>();
function edgeTurnOf(campaignId: string, characterId: string): EdgeTurn | undefined {
  return swadeEdgeTurns.get(campaignId)?.get(characterId);
}
function edgeUsed(campaignId: string, characterId: string, edge: string): boolean {
  return edgeTurnOf(campaignId, characterId)?.used.has(edge) ?? false;
}
/** Record something for this turn. Outside a fight there are no turns, so
 *  nothing is ever "already used" and nothing is kept. */
function noteEdgeTurn(campaignId: string, characterId: string, note: (t: EdgeTurn) => void): void {
  if (!initiative.get(campaignId).active) return;
  const per = swadeEdgeTurns.get(campaignId) ?? new Map<string, EdgeTurn>();
  swadeEdgeTurns.set(campaignId, per);
  const turn = per.get(characterId) ?? { used: new Set<string>(), swung: [] };
  per.set(characterId, turn);
  note(turn);
}
export function sweptThisTurn(campaignId: string, characterId: string): boolean {
  return edgeUsed(campaignId, characterId, 'Sweep');
}

/** Everything the ledger holds, gone: a new turn, or the end of the fight. */
function clearTurnLedger(campaignId: string): void {
  swadeActionCounts.delete(campaignId);
  swadeRecalling.delete(campaignId);
  swadeEdgeTurns.delete(campaignId);
}

/** The Action Card this character is acting on, if cards are in play. */
function actionCardRank(campaignId: string, characterId: string): number | undefined {
  const st = initiative.get(campaignId);
  if (!st.active) return undefined;
  return st.entries.find((e) => (e.tokenId ? tokens.byId(e.tokenId)?.characterId : undefined) === characterId)?.card?.rank;
}

/**
 * Is this the second weapon's attack that Two-Fisted (or Two-Gun Kid) gives
 * away? It has to be a DIFFERENT weapon from one already used the same way
 * this turn, and it is given once. Names the Edge, or null.
 */
function freeOffHand(campaignId: string, actor: Character, action: CombatAction): string | null {
  if (action.source !== 'attack' || action.healsWounds || action.maneuver || action.sweep || action.id === 'unarmed') return null;
  const edge = offHandEdge(actor.sheet, action.ranged);
  const turn = edgeTurnOf(campaignId, actor.id);
  if (!edge || !turn || turn.used.has(edge)) return null;
  return turn.swung.some((w) => w.ranged === action.ranged && w.index !== action.index)
    && !turn.swung.some((w) => w.index === action.index) ? edge : null;
}

/** How many actions this character has already spent this turn — what the
 *  Multi-Action penalty is counted from, and what the turn coach reads. */
export function actionsTakenThisTurn(campaignId: string, characterId: string): number {
  return swadeActionCounts.get(campaignId)?.get(characterId) ?? 0;
}

/**
 * Spend an action on something that is not an attack — working a device,
 * mostly. Same ledger the Multi-Action penalty counts from, so a player who
 * lights a projector and then swings pays the −2 they should.
 */
export function spendAction(campaignId: string, characterId: string): void {
  if (!initiative.get(campaignId).active) return;
  const per = swadeActionCounts.get(campaignId) ?? new Map<string, number>();
  swadeActionCounts.set(campaignId, per);
  per.set(characterId, (per.get(characterId) ?? 0) + 1);
  // Acting from a hex is choosing it: whatever walk led here is now spent.
  commitMovementForCharacter(campaignId, characterId);
}

/**
 * What the NEXT action this turn would be penalised by: -2 per action already
 * taken, -4 at worst.
 *
 * Strictly a question, never an answer that changes the ledger. It used to
 * count the action as a side effect of being asked, which was fine for the one
 * caller that only asked when committing -- and then the attack preview
 * started asking on hover. Merely considering a shot spent an action, so the
 * shot that followed paid a Multi-Action penalty for itself, and Aiming (which
 * demands an untouched turn) refused to start. Spending is `spendAction`'s
 * job, at the point of no return; asking is free.
 */
function multiActionPenaltyFor(campaignId: string, characterId: string): number {
  if (!initiative.get(campaignId).active) return 0;
  return Math.min(2, actionsTakenThisTurn(campaignId, characterId)) * -2;
}

/** Does this creature's Immunity list cover the damage type of an attack? */
function isImmuneTo(character: Character, damageType: string | undefined): boolean {
  if (!damageType) return false;
  return applyDamageDefenses(character.system, character.sheet, damageType, 1).amount === 0;
}

function bestSkillOf(sheet: SheetData, names: string[]): { name: string; sides: number } {
  let best = { name: names[0], sides: skillDie(sheet, names[0]) };
  for (const n of names) {
    const s = skillDie(sheet, n);
    if (s > best.sides) best = { name: n, sides: s };
  }
  return best;
}

/**
 * SWADE combat maneuvers — Touch Attack, Support, and the opposed trio
 * (Push, Grapple, Test). Opposed rolls pace like everything else: attacker's
 * card, then the defender's resistance once those dice settle, then effects.
 */
function resolveSwadeManeuver(
  io: Server, d: { campaignId: string; userId: string; username: string }, socket: Socket,
  kind: 'push' | 'grapple' | 'test' | 'support' | 'touch',
  actor: Character, targetChar: Character | undefined, src: Token, tgt: Token, map: MapDef,
): void {
  const campaignId = d.campaignId;
  if (!targetChar) { emitError(socket, 'That maneuver needs a character target.'); return; }
  const postRoll = (ch: Character, text: string, br: ReturnType<typeof roll>, ok: boolean | null, callout?: RollCalloutInfo) => {
    const msg = chat.add(campaignId, {
      userId: d.userId, fromName: d.username, fromCharacter: ch.name,
      characterId: ch.id, statsUserId: ch.ownerUserId, kind: 'roll', text,
      ...(callout ? { callout } : {}),
      roll: ok === null ? br : { ...br, outcome: ok ? 'success' as const : 'failure' as const },
      recipients: null,
    });
    io.to(campaignRoom(campaignId)).emit(S2C.CHAT, { msg });
    return msg;
  };
  const mapMod = multiActionPenaltyFor(campaignId, actor.id);
  spendAction(campaignId, actor.id);

  if (kind === 'touch') {
    const br = roll(traitExpr(actor.sheet, skillDie(actor.sheet, 'Fighting'), 2 + mapMod));
    const parry = Number(systemFor('swade').derive(targetChar.sheet).ac) || 2;
    const hit = br.total >= parry;
    postRoll(actor, `${actor.name} makes a touch attack on ${targetChar.name} — Fighting +2 vs Parry ${parry}: ${hit ? 'TOUCHED' : 'MISS'}`, br, hit);
    return;
  }
  if (kind === 'support') {
    const sk = bestSkillOf(actor.sheet, ['Athletics', 'Common Knowledge', 'Notice', 'Persuasion', 'Stealth']);
    const br = roll(traitExpr(actor.sheet, sk.sides, mapMod));
    const gain = br.total >= 8 ? 2 : br.total >= 4 ? 1 : 0;
    if (gain > 0) {
      persistSheet(io, campaignId, targetChar, { supportBonus: Math.min(4, num(targetChar.sheet, 'supportBonus', 0) + gain) });
    }
    postRoll(actor, `${actor.name} supports ${targetChar.name} (${sk.name}): ${gain > 0 ? `+${gain} on their next roll` : 'no help this time'}`, br, gain > 0);
    return;
  }

  // The opposed trio: attacker must score a success (4+) AND beat the
  // defender's total; beating it by 4+ is a raise.
  const spec = kind === 'push'
    ? { aLabel: 'Strength', aSides: dieSides(String(actor.sheet.strength ?? 'd4')), dLabel: 'Strength', dSides: dieSides(String(targetChar.sheet.strength ?? 'd4')) }
    : kind === 'grapple'
      ? { aLabel: 'Athletics', aSides: skillDie(actor.sheet, 'Athletics'), dLabel: 'Athletics', dSides: skillDie(targetChar.sheet, 'Athletics') }
      : (() => {
        // Fearless creatures cannot be Intimidated, but they CAN be Taunted —
        // ridicule draws their attention where fear finds nothing to grip. So
        // the Test drops Intimidation from the skills it would pick between
        // rather than failing outright.
        const fearless = targetChar.sheet.fearless === true;
        const sk = bestSkillOf(actor.sheet, fearless ? ['Taunt', 'Athletics'] : ['Taunt', 'Intimidation', 'Athletics']);
        if (fearless) postStatusLine(io, campaignId, `${targetChar.name} is Fearless — Intimidation finds nothing to grip; ${actor.name} tries ${sk.name} instead.`);
        const attr = SKILL_ATTR_SWADE[sk.name] ?? 'smarts';
        return { aLabel: sk.name, aSides: sk.sides, dLabel: attr[0].toUpperCase() + attr.slice(1), dSides: dieSides(String(targetChar.sheet[attr] ?? 'd4')) };
      })();
  const verb = kind === 'push' ? 'push' : kind === 'grapple' ? 'grapple' : 'rattle';
  const aBr = roll(traitExpr(actor.sheet, spec.aSides, mapMod));
  postRoll(actor, `${actor.name} tries to ${verb} ${targetChar.name} — ${spec.aLabel}`, aBr, null);

  setTimeout(() => {
    const freshTarget = characters.byId(targetChar.id);
    if (!freshTarget) return;
    const dExpr = traitExpr(freshTarget.sheet, spec.dSides);
    const dBr = roll(dExpr);
    const success = aBr.total >= 4 && aBr.total > dBr.total;
    const raiseWin = success && aBr.total - dBr.total >= 4;
    // The defender's arm: say it is a resist, against what, and what it cost.
    const lost = kind === 'test' ? (raiseWin ? 'Distracted and Shaken' : 'Distracted')
      : kind === 'grapple' ? (raiseWin ? 'Bound' : 'Entangled')
        : (raiseWin ? 'shoved back 2 and Prone' : 'shoved back');
    const dMsg = postRoll(
      freshTarget,
      `${freshTarget.name} resists ${actor.name}\u2019s ${kind === 'test' ? 'Test' : kind === 'grapple' ? 'Grapple' : 'Push'}`
        + ` — ${spec.dLabel}: ${dBr.total} vs their ${spec.aLabel} ${aBr.total}\n`
        + (success ? `FAILED — ${lost}` : 'RESISTED — holds firm'),
      dBr, !success,
      { who: freshTarget.name, byUserId: freshTarget.ownerUserId ?? null, tone: 'save', what: `resisting ${actor.name}\u2019s ${verb} — ${spec.dLabel}` },
    );
    // Losing a Test or a Grapple is the defender's to buy back: they need to
    // MATCH the attacker's total (ties go to the resister). A Push already
    // moved them, which no reroll puts back, so it is not offered.
    if (success && kind !== 'push') {
      recordResistRoll(io, campaignId, freshTarget, {
        expr: dExpr, total: dBr.total, tn: aBr.total,
        label: `their resist against ${actor.name}'s ${verb}`,
        source: `${actor.name}'s ${kind === 'test' ? 'Test' : 'Grapple'}`,
        msgId: dMsg.id, critFail: swadeRollFailed(freshTarget, dBr.dice),
        settleMs: diceSettleDelayMs(dBr.dice) + 1500,
        conditions: kind === 'test' ? ['distracted', 'shaken'] : ['entangled', 'bound'],
      });
    }

    setTimeout(() => {
      const fresh = characters.byId(targetChar.id);
      if (!fresh) return;
      if (!success) {
        postStatusLine(io, campaignId, `${fresh.name} holds firm against ${actor.name}'s ${verb}.`);
        return;
      }
      if (kind === 'test') {
        applyConditionTo(io, campaignId, fresh, 'distracted', `${actor.name}'s Test`);
        if (raiseWin) applyConditionTo(io, campaignId, characters.byId(fresh.id) ?? fresh, 'shaken', `${actor.name}'s Test`);
        postStatusLine(io, campaignId, `${actor.name}'s Test rattles ${fresh.name}${raiseWin ? ' badly — Distracted and Shaken!' : ' — Distracted!'}`);
      } else if (kind === 'grapple') {
        applyConditionTo(io, campaignId, fresh, raiseWin ? 'bound' : 'entangled', `${actor.name}'s Grapple`);
        // The grappler is wide open while holding on.
        applyConditionTo(io, campaignId, characters.byId(actor.id) ?? actor, 'vulnerable', 'grappling');
        postStatusLine(io, campaignId, `${actor.name} grapples ${fresh.name} — ${raiseWin ? 'Bound' : 'Entangled'}!`);
      } else {
        // Push: knocked back 1 hex (2 and Prone on a raise), held up by walls.
        const live = tokens.byId(tgt.id);
        if (!live) return;
        let cur = { q: live.q, r: live.r };
        const steps = raiseWin ? 2 : 1;
        const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
        for (let s = 0; s < steps; s++) {
          let bestHex = cur;
          let bestDist = hexDistance({ q: src.q, r: src.r }, cur);
          for (const [dq, dr] of DIRS) {
            const cand = { q: cur.q + dq, r: cur.r + dr };
            if (!inBounds(cand, map.grid)) continue;
            const dd = hexDistance({ q: src.q, r: src.r }, cand);
            if (dd > bestDist) { bestDist = dd; bestHex = cand; }
          }
          const stop = reachableAlong(cur, bestHex, { grid: map.grid, walls: map.walls, doors: map.doors });
          if (stop.q === cur.q && stop.r === cur.r) break;
          cur = stop;
        }
        if (cur.q !== live.q || cur.r !== live.r) {
          tokens.move(live.id, cur.q, cur.r);
          const moved = tokens.byId(live.id)!;
          for (const s of socketsSeeingToken(io, campaignId, moved)) {
            s.emit(S2C.TOKEN_MOVED, { tokenId: live.id, q: cur.q, r: cur.r });
          }
          syncMapVision(io, campaignId, live.mapId, { hexes: [{ q: live.q, r: live.r }, cur] });
        }
        if (raiseWin) applyConditionTo(io, campaignId, fresh, 'prone', `${actor.name}'s Push`);
        postStatusLine(io, campaignId, `${actor.name} shoves ${fresh.name} back${raiseWin ? ' hard — knocked Prone!' : '.'}`);
      }
    }, diceSettleDelayMs(dBr.dice));
  }, diceSettleDelayMs(aBr.dice));
}

/** SWADE bookkeeping at every turn handover, for both advance paths. */
function processTurnTransition(io: Server, campaignId: string, state: InitiativeState, prevIdx: number): void {
  finishTurnTransition(io, campaignId, state, combatantChar(state, prevIdx));
}

/** Same, but with the finished combatant already resolved — a round-wrap
 *  redeal re-sorts the entries, so indexes into the old order go stale. */
function finishTurnTransition(io: Server, campaignId: string, state: InitiativeState, prev: Character | undefined): void {
  resetSwadeTurnMoves(campaignId);
  // Change Position is once per turn, so a new turn hands it back — and with
  // it the turn's chase action. Evading and a steadied wheel are both "until
  // your next turn", so they lapse on the same edge.
  if (state.chase) {
    for (const p of state.chase.participants) {
      p.movedThisTurn = false;
      p.actedThisTurn = false;
      p.evading = false;
      p.steadied = false;
    }
  }
  clearTurnLedger(campaignId);
  if (prev?.system === 'swade') expireTurnConditions(io, campaignId, prev);
  const ch = combatantChar(state, state.turnIdx);
  if (ch?.system === 'swade') startOfTurnRecovery(io, campaignId, ch);
  // A fresh turn is a fresh Pace: tell whoever is up what they have to spend,
  // so the map can shade the ground they can actually reach.
  const upNext = state.entries[state.turnIdx]?.tokenId;
  if (upNext) emitMoveBudget(io, campaignId, upNext);
  // …and whatever the Club they were dealt has waiting for them.
  resolveChaseComplication(io, campaignId, state);
}

/**
 * SWADE round 2+: deal everyone a fresh Action Card automatically — the
 * order reshuffles every round, per the book. The deck persists across
 * rounds and reshuffles only after a round in which a Joker was dealt.
 * Held combatants keep holding and draw no card.
 */
/**
 * One combatant's Action Card, with their Edges and Hindrances applied.
 *
 * Quick, Level Headed, Improved Level Headed and Hesitant all change the deal
 * rather than the card, so this is the single place that knows how: draw the
 * plan's worth of cards, let Quick throw back anything at or under a 5, act on
 * the best or worst as the plan says, and slide everything unused back under
 * the deck. Used by both the initial deal and the per-round redeal, because
 * SWADE redeals every round and the Edge has to fire every round with it.
 */
function drawActionCard(
  state: InitiativeState,
  sheet: SheetData | null,
): { card: PlayingCard; discarded: PlayingCard[]; plan: DrawPlan } {
  const plan = sheet ? cardDrawPlan(sheet) : { draw: 1, keep: 'best' as const, redrawAtOrBelow: 0, reasons: [] };
  const next = (): PlayingCard => {
    if (!state.deck || state.deck.length === 0) state.deck = shuffleDeck(buildDeck());
    return state.deck.shift()!;
  };
  const drawn: PlayingCard[] = [];
  for (let i = 0; i < plan.draw; i++) drawn.push(next());
  const discarded: PlayingCard[] = [];
  for (let i = 0; i < drawn.length; i++) {
    // Bounded: a pathological deck must not spin here forever.
    let guard = 0;
    while (quickRedraws(drawn[i], plan.redrawAtOrBelow) && guard++ < 20) {
      discarded.push(drawn[i]);
      drawn[i] = next();
    }
  }
  const card = chooseCard(drawn, plan.keep);
  for (const c of [...discarded, ...drawn]) if (c !== card) state.deck!.push(c);
  return { card, discarded, plan };
}

/**
 * Put the order in order.
 *
 * The tie-break depends on the round, so it is decided here rather than at the
 * five places that sort: round one was dealt a card at a time with the table
 * watching, so draw order settles it; every round after is dealt in a server
 * loop nobody saw, so the book's suit order does — see cards.ts.
 */
/**
 * Put the tracker in order. Card mode by the cards, otherwise by the rolled
 * value — either way through arrangeInitiative, so the DM's groups stay
 * together on their leader's card and rows moved by hand keep their place.
 */
function sortInitiative(state: InitiativeState): void {
  state.entries = state.cardMode
    ? arrangeInitiative(state.entries, (a, b) => compareCardEntries(a, b, state.round > 1 ? 'suit' : 'draw'))
    : arrangeInitiative(state.entries, (a, b) => b.value - a.value);
}

/** Sort the card order without moving the turn off whoever is acting. */
function resortKeepingTurn(state: InitiativeState): void {
  const currentId = state.entries[state.turnIdx]?.id;
  sortInitiative(state);
  if (currentId) {
    const idx = state.entries.findIndex((e) => e.id === currentId);
    if (idx >= 0) state.turnIdx = idx;
  }
  if (state.turnIdx >= state.entries.length) state.turnIdx = Math.max(0, state.entries.length - 1);
}

/**
 * What a placeholder was told to be in the card order: a real card (any of
 * the 54, jokers included) or a slot outside the deck. Validated here so a
 * client cannot hand the tracker a rank of 99 or a slot of −40.
 */
function placeholderPlacement(p: { card?: PlayingCard; slot?: number }): { card: PlayingCard; value: number; drawSeq: number } | { slot: number; value: number; drawSeq: number } | null {
  if (p.card && typeof p.card === 'object') {
    const rank = Math.round(Number(p.card.rank));
    const suit = p.card.suit;
    if (rank === 15) return { card: { rank: 15, suit: null, joker: p.card.joker === 'black' ? 'black' : 'red' }, value: 15, drawSeq: 0 };
    if (rank >= 2 && rank <= 14 && (suit === 'spades' || suit === 'hearts' || suit === 'diamonds' || suit === 'clubs')) {
      return { card: { rank, suit }, value: rank, drawSeq: 0 };
    }
  }
  const slot = Math.round(Number(p.slot));
  if ((INITIATIVE_SLOTS as readonly number[]).includes(slot)) return { slot, value: 0, drawSeq: 0 };
  return null;
}

/** The card back a token's character chose, or undefined for the classic.
 *  Normalized HERE, not trusted from the sheet: whatever a client managed to
 *  write into that field, what leaves this server is a valid spec whose
 *  colors are hex and whose pattern and border are two of the sixteen. */
function cardBackForToken(tokenId: string | null): CardBackSpec | undefined {
  const sheet = sheetForToken(tokenId);
  const v = sheet?.cardBack;
  if (v === undefined || v === null || v === '') return undefined;
  return normalizeCardBack(v);
}

/** The sheet behind a token, when there is one. */
function sheetForToken(tokenId: string | null): SheetData | null {
  if (!tokenId) return null;
  const tok = tokens.byId(tokenId);
  const ch = tok?.characterId ? characters.byId(tok.characterId) : undefined;
  return ch ? ch.sheet : null;
}

/**
 * Push the map's clouds out to everyone.
 *
 * Their own broadcast rather than a full map resend: a cloud thinning by one
 * round should not make every player's fog, doors and tokens round-trip.
 */
export function broadcastMapZones(io: Server, campaignId: string, mapId: string): void {
  const map = maps.byId(mapId);
  if (!map) return;
  io.to(campaignRoom(campaignId)).emit(S2C.MAP_ZONES, { mapId, zones: map.zones ?? [] });
}

/**
 * A round passes and the smoke thins. Clouds that run out say so — the
 * table needs to know the −4 has gone as much as it needed to know it
 * arrived.
 */
function ageMapZones(io: Server, campaignId: string, rounds = 1): void {
  for (const meta of maps.forCampaign(campaignId)) {
    const map = maps.byId(meta.id);
    if (!map) continue;
    const zones: MapZone[] = map.zones ?? [];
    if (zones.length === 0) continue;
    const left = zones
      .map((z) => ({ ...z, roundsLeft: z.roundsLeft - rounds }))
      .filter((z) => z.roundsLeft > 0);
    const gone = zones.filter((z) => !left.some((l) => l.id === z.id));
    maps.setZones(map.id, left);
    broadcastMapZones(io, campaignId, map.id);
    for (const z of gone) postStatusLine(io, campaignId, `💨 The ${z.label} disperses.`);
  }
}

function redealRoundCards(io: Server, campaignId: string, state: InitiativeState): void {
  ageMapZones(io, campaignId);
  if (!state.active || !state.cardMode || state.entries.length === 0) return;
  if (state.jokerDealt) {
    state.deck = shuffleDeck(buildDeck());
    postStatusLine(io, campaignId, '🂠 A Joker was dealt last round — the action deck is reshuffled.');
  }
  state.jokerDealt = false;
  const dealt: Array<{ tokenId: string | null; name: string; card: PlayingCard; hidden: boolean; back?: CardBackSpec }> = [];
  // Which sides drew a Joker this round — paid out after the whole deal, so
  // the Bennies land once the table can see every card.
  const jokerDraws: Array<{ name: string; playerSide: boolean; hidden: boolean }> = [];
  for (const entry of state.entries) {
    // A placeholder keeps the card or slot the DM gave it: the lava does
    // not draw for initiative.
    if (entry.held || entry.placeholder) continue;
    // A group member acts on its leader's card (synced when the order is
    // arranged below); it does not draw one of its own.
    if (entry.groupId && state.entries.some((x) => x.id === entry.groupId)) continue;
    delete entry.manualOrder;
    const { card } = drawActionCard(state, sheetForToken(entry.tokenId));
    if (card.rank === 15) {
      state.jokerDealt = true;
      jokerDraws.push({
        name: entry.name,
        playerSide: entry.tokenId ? isPlayerSideToken(entry.tokenId) : false,
        hidden: !!entry.hidden,
      });
    }
    state.drawCounter = (state.drawCounter ?? 0) + 1;
    entry.card = card;
    entry.value = card.rank;
    entry.drawSeq = state.drawCounter;
    dealt.push({ tokenId: entry.tokenId, name: entry.name, card, hidden: entry.hidden, back: cardBackForToken(entry.tokenId) });
  }
  sortInitiative(state);
  state.turnIdx = 0;
  const msg = chat.add(campaignId, {
    userId: null, fromName: 'System', kind: 'system',
    text: `🂠 Round ${state.round} — new action cards are dealt.`,
    roll: null, recipients: null,
  });
  io.to(campaignRoom(campaignId)).emit(S2C.CHAT, { msg });
  // The table-wide reveal: face-down cards flipping in deal order. Hidden
  // combatants stay off screen; the DM reads theirs from the initiative list.
  io.to(campaignRoom(campaignId)).emit(S2C.ROUND_CARDS, {
    round: state.round,
    cards: dealt.filter((c) => !c.hidden).map(({ hidden: _h, ...rest }) => rest),
  });
  for (const j of jokerDraws) jokersWild(io, campaignId, j.name, j.playerSide, j.hidden);
  flagChaseComplications(io, campaignId, state);
}

export function initiativeViewFor(state: InitiativeState, isDm: boolean, campaignId: string): InitiativeState {
  const { deck, drawCounter, ...rest } = state;
  const view: InitiativeState = {
    ...rest,
    entries: withOwners(campaignId, rest.entries),
    ...(state.cardMode ? { deckRemaining: deck?.length ?? 0 } : {}),
  };
  if (isDm) return view;
  // A combatant the party cannot see must not announce itself on the chase
  // track either — the track is public, its hidden riders are not.
  const hiddenIds = new Set(view.entries.filter((e) => e.hidden).map((e) => e.id));
  return {
    ...view,
    entries: view.entries.filter((e) => !e.hidden),
    pendingDraws: view.pendingDraws?.filter((p) => !p.hidden),
    pendingRolls: view.pendingRolls?.filter((p) => !p.hidden),
    ...(view.chase ? {
      chase: { ...view.chase, participants: view.chase.participants.filter((p) => !hiddenIds.has(p.entryId)) },
    } : {}),
  };
}

export function broadcastInitiative(io: Server, campaignId: string): void {
  const state = initiative.get(campaignId);
  for (const socket of campaignSockets(io, campaignId)) {
    const d = sdata(socket);
    socket.emit(S2C.INITIATIVE, { state: initiativeViewFor(state, d.role === 'dm', campaignId) });
  }
}

interface GroupSaveSpec {
  campaignId: string;
  userId: string;
  username: string;
  tokenIds: string[];
  saveId: string;
  dc: number;
  damageExpr?: string;
  onSave: 'half' | 'negate';
  damageType?: string;
  label?: string;
  // Set only when this save was triggered by an AoE spell template (not the
  // DM's manual "call for save" tool) -- lets postDamage broadcast the
  // burst/ripple animation once the damage roll settles.
  aoeVisual?: { mapId: string; shape: AoeShape; sizeFt: number; sizeHexes?: number; widthFt?: number; originHex: Hex; aimHex: Hex };
  /** Condition inflicted on each character target that FAILS its save. */
  appliesCondition?: string;
  /** SWADE Evasion: the save is an Agility dive at −2. */
  evasion?: boolean;
  /** The attack's own resist modifier (Hapy's shriek: Spirit −1). */
  saveMod?: number;
  /** SWADE Group Roll: one roll decides the whole mob (see runGroupSave). */
  group?: boolean;
  /** SWADE Covering: somebody threw themselves on the grenade. They take
   *  double damage and never get to dive clear (they are diving the other
   *  way); their Toughness comes off everyone else's damage. */
  cover?: { tokenId: string; name: string; toughness: number };
  /** When the source spell is concentration: the caster to record the
   *  inflicted conditions on, so ending concentration lifts them. */
  concentrationCasterId?: string;
  /** Who set this off, so a kill is attributed to them and not to the spell. */
  attackerName?: string;
  /** …and their character id: the damage roll is THEIR roll, so it is their
   *  name on the card and their dice on the felt. Without it the card came
   *  out under the account name and threw the account's dice — or, worse,
   *  inherited the defender's, since the defender's save card was the last
   *  thing to name a character. */
  attackerId?: string | null;
  /**
   * The "casting" card this whole resolution belongs to. Every reversible
   * effect — damage, wounds, conditions — is appended to that message, so
   * Hide & Undo on the one card the DM can actually point at rewinds the
   * entire power rather than one roll out of the middle of it.
   */
  leadMessageId?: number;
}

/**
 * Roll each target's save one at a time — each posts as its own red/green
 * chat card, paced by the dice-settle delay — then (if there's a damage
 * expression) roll damage once and apply it per target based on their own
 * pass/fail. Shared by the DM's manual "call for save" tool and an AoE spell
 * cast once its template is locked in. Returns false (nothing posted) if
 * none of the given token ids resolve to a real token.
 */
/**
 * The card an area attack leads with: what is being used, by whom, before a
 * single die is thrown.
 *
 * Built from the action rather than the sheet row so it says what is actually
 * about to happen — the damage as modified, the template as aimed. It carries
 * the undo for the whole resolution, which is why it has to exist even when
 * the power is dull to look at: the DM needs one thing to right-click.
 */
/**
 * The arcane skill roll every SWADE power is cast with.
 *
 * The book gives one procedure for all of them: pick a target in Range, roll
 * the arcane skill, and under 4 the power does not activate. Two paths reach
 * this — a single-target power and an area template — and both used to skip
 * it: the area one simply dropped its template, and a resisted one went
 * straight to the defender's roll. Neither asked the caster to do anything.
 *
 * Returns null when the power does not go off, having already posted the card
 * and taken the one Power Point a failure costs. The caller stops there.
 */
/** Who is owed a natural healing roll, waiting on the GM's yes. */
const pendingNaturalHealing = new Map<string, string[]>();
/** …and which machines are owed time under a spanner. */
const pendingRepairs = new Map<string, { ids: string[]; hours: number }>();

/**
 * Who in this campaign is best placed to fix a machine: the highest Repair
 * die among the player characters, because the party mechanic is a person,
 * not a seat. Falls back to whoever is aboard it, so an NPC crew can still
 * patch their own boat.
 */
function bestMechanic(campaignId: string, vehicle: Character): Character | null {
  const pool = characters.forCampaign(campaignId)
    .filter((c) => c.system === 'swade' && !isVehicle(c.sheet) && c.ownerUserId);
  const aboard = tokens.forCharacter(vehicle.id).flatMap((vt) =>
    tokens.forMap(vt.mapId).filter((t) => t.mountedOn === vt.id)
      .flatMap((t) => (t.characterId ? [characters.byId(t.characterId)] : [])))
    .filter((c): c is Character => !!c);
  const candidates = pool.length > 0 ? pool : aboard;
  if (candidates.length === 0) return null;
  return candidates.reduce((best, c) =>
    skillDie(c.sheet, 'Repair') > skillDie(best.sheet, 'Repair') ? c : best);
}

/**
 * Repairs. A Wound on a hull is two hours under it with a spanner and a
 * Repair roll: a success mends one, a raise two, and a Critical Failure means
 * something else has been broken getting at it. Wrecked is not final — it is
 * a long job, and the wreck stops being a wreck the moment its Wounds come
 * back under the cap.
 *
 * Like natural healing, this is dice the GM did not ask for, so it asks.
 */
function runRepairs(io: Server, campaignId: string, shouldRoll: boolean): void {
  const pending = pendingRepairs.get(campaignId);
  pendingRepairs.delete(campaignId);
  if (!shouldRoll || !pending) return;
  const lines: string[] = [];
  for (const id of pending.ids) {
    let veh = characters.byId(id);
    if (!veh) continue;
    const mechanic = bestMechanic(campaignId, veh);
    if (!mechanic) { lines.push(`${veh.name}: nobody to work on it`); continue; }
    const cap = vehicleWoundCap(veh.sheet);
    let mended = 0;
    let worsened = 0;
    const attempts = repairAttempts(pending.hours, num(veh.sheet, 'wounds', 0));
    for (let i = 0; i < attempts; i++) {
      const wounds = num(veh.sheet, 'wounds', 0);
      if (wounds <= 0) break;
      const br = roll(traitExpr(mechanic.sheet, skillDie(mechanic.sheet, 'Repair')));
      const crit = critFailFor(io, campaignId, mechanic, br.dice);
      const fixed = crit ? -1 : repairOutcome(br.total);
      if (fixed === 0) continue;
      const next = Math.max(0, Math.min(wounds - fixed, cap + 1));
      const patch: SheetData = { wounds: next };
      // Back under the cap and it is a vehicle again rather than a wreck.
      if (next <= cap && conditionsOf(veh.sheet).includes('incapacitated')) {
        patch.conditions = conditionsOf(veh.sheet).filter((c) => c !== 'incapacitated');
      }
      veh = persistSheet(io, campaignId, veh, patch);
      if (fixed > 0) mended += fixed; else worsened += 1;
    }
    lines.push(mended || worsened
      ? `${veh.name}: ${mechanic.name} mends ${mended}${worsened ? `, breaks ${worsened} more` : ''} (now ${num(veh.sheet, 'wounds', 0)} of ${cap})`
      : `${veh.name}: ${mechanic.name} gets nowhere`);
  }
  if (lines.length === 0) return;
  postStatusLine(io, campaignId,
    `🔧 ${pending.hours} hour${pending.hours === 1 ? '' : 's'} of repairs — ${lines.join('; ')}.`);
}

/**
 * Natural Healing: a Vigor roll that mends a Wound, two on a raise, and a
 * Critical Failure makes things worse. Rolled only when the GM says so — a
 * week of downtime should not fire a dozen dice the moment the clock moves.
 */
function runNaturalHealing(io: Server, campaignId: string, shouldRoll: boolean): void {
  const ids = pendingNaturalHealing.get(campaignId) ?? [];
  pendingNaturalHealing.delete(campaignId);
  if (!shouldRoll || ids.length === 0) return;
  const clock = campaigns.clockSeconds(campaignId);
  const lines: string[] = [];
  for (const id of ids) {
    const ch = characters.byId(id);
    if (!ch || num(ch.sheet, 'wounds', 0) <= 0) continue;
    const br = roll(traitExpr(ch.sheet, dieSides(String(ch.sheet.vigor ?? 'd4'))));
    const crit = critFailFor(io, campaignId, ch, br.dice);
    const wounds = num(ch.sheet, 'wounds', 0);
    // A Critical Failure is the wound going bad: infection, blood loss, the
    // injury aggravated. One step the wrong way.
    const next = crit ? wounds + 1 : br.total >= 8 ? wounds - 2 : br.total >= 4 ? wounds - 1 : wounds;
    persistSheet(io, campaignId, ch, {
      wounds: Math.max(0, next),
      lastNaturalHealSec: clock,
      // Mending resets the clock the Golden Hour runs on: what is left is a
      // fresh state of the body, not the same hour-old injury.
      ...(next < wounds ? { woundsAtSec: clock } : {}),
    });
    lines.push(crit ? `${ch.name} worsens (${br.total} — Critical Failure)`
      : next < wounds ? `${ch.name} mends ${wounds - next} (${br.total})`
        : `${ch.name} holds steady (${br.total})`);
  }
  postStatusLine(io, campaignId, `🌿 Natural healing — ${lines.join('; ')}.`);
}

/** "Day 3 · 14:22" — the in-world clock as the table reads it. */
function clockLabel(seconds: number): string {
  const day = Math.floor(seconds / 86_400) + 1;
  const hh = String(Math.floor((seconds % 86_400) / 3600)).padStart(2, '0');
  const mm = String(Math.floor((seconds % 3600) / 60)).padStart(2, '0');
  return `Day ${day} · ${hh}:${mm}`;
}

/**
 * What the passing of time does to everyone's sheet.
 *
 * Every rule here answers the same question at a different magnitude — how
 * much passed, and what has that mended or cost — so they live together and
 * each decides for itself whether this passage is enough to matter to it.
 * Anything that wants DICE is not here: rolls the GM did not ask for are
 * noise, and those arrive as prompts (see the Aftermath prompt for the shape).
 *
 * Returns the lines for the report card, in the order they happened.
 */
function applyTimePassage(io: Server, campaignId: string, seconds: number, clockAfter: number): string[] {
  const notes: string[] = [];
  const hours = Math.floor(seconds / 3600);
  const rounds = Math.floor(seconds / SECONDS_PER_ROUND);
  // Smoke thins with the clock too, or a three-round mist outside a fight
  // would hang there until the next one.
  if (rounds > 0) ageMapZones(io, campaignId, rounds);
  const swadeChars = characters.forCampaign(campaignId).filter((c) => c.system === 'swade');

  for (const ch of swadeChars) {
    let cur = characters.byId(ch.id) ?? ch;

    // Running powers burn down in rounds, whatever the scale — an hour is
    // simply more rounds than any Duration survives.
    const active = activePowersOf(cur.sheet);
    if (active.length > 0) {
      const longest = Math.max(...active.map((p) => p.rounds));
      if (rounds >= longest) {
        // Everything lapses at once rather than looping a thousand ticks.
        const patch: SheetData = { activePowers: [] };
        for (const p of active) {
          const toggle = toggleFor(p.name);
          if (toggle) patch[toggle] = false;
        }
        cur = persistSheet(io, campaignId, cur, patch);
        notes.push(`${cur.name}: ${active.map((p) => p.name).join(', ')} run out.`);
      } else {
        for (let i = 0; i < rounds; i++) cur = expirePowerDurations(io, campaignId, cur);
      }
    }

    // The turn-scoped states are over the moment anything else happens; out
    // of combat there is no turn to end, so any passage of time ends them.
    const fleeting = conditionsOf(cur.sheet).filter((c) => ['aiming', 'defending', 'distracted', 'vulnerable'].includes(c));
    if (fleeting.length > 0) {
      cur = persistSheet(io, campaignId, cur, {
        conditions: conditionsOf(cur.sheet).filter((c) => !fleeting.includes(c)),
      });
    }

    if (hours > 0) {
      // Power Points come back at five an hour of rest. restRecovery has been
      // sitting in the rules module without a caller since it was written —
      // there was simply no clock to hang it on.
      const regained = restRecovery(cur.sheet, hours);
      if (regained > 0) {
        cur = persistSheet(io, campaignId, cur, { pp: num(cur.sheet, 'pp', 0) + regained });
        notes.push(`${cur.name} recovers ${regained} Power Point${regained === 1 ? '' : 's'}.`);
      }
      // The Golden Hour closing is worth announcing: it is the moment the
      // party's medic stops being able to help and the question becomes who
      // can cast, or who can wait five days.
      const woundedAt = num(cur.sheet, 'woundsAtSec', -1);
      if (woundedAt >= 0 && num(cur.sheet, 'wounds', 0) > 0
        && clockAfter - woundedAt >= 3600 && clockAfter - woundedAt - seconds < 3600) {
        notes.push(`The Golden Hour has closed on ${cur.name}'s wounds — only magic or natural healing now.`);
      }
      // An hour's rest clears ordinary Fatigue. Anything with a source that
      // outlasts an hour — poison still in the blood, a disease — is the GM's
      // to re-apply, which is the same call the book leaves them.
      const fatigue = num(cur.sheet, 'fatigue', 0);
      if (fatigue > 0) {
        cur = persistSheet(io, campaignId, cur, { fatigue: 0 });
        notes.push(`${cur.name} shakes off ${fatigue} level${fatigue === 1 ? '' : 's'} of Fatigue.`);
      }
    }
  }
  // Hours of downtime are also hours somebody could spend under a damaged
  // machine. Offered rather than rolled, for the same reason healing is.
  if (hours >= REPAIR_HOURS_PER_WOUND) {
    const broken = characters.forCampaign(campaignId)
      .filter((c) => c.system === 'swade' && isVehicle(c.sheet) && num(c.sheet, 'wounds', 0) > 0);
    if (broken.length > 0) {
      pendingRepairs.set(campaignId, { ids: broken.map((c) => c.id), hours });
      io.to(dmRoom(campaignId)).emit(S2C.REPAIR_PROMPT, { names: broken.map((c) => c.name), hours });
      notes.push(`${broken.map((c) => c.name).join(', ')} could be worked on — ${REPAIR_HOURS_PER_WOUND} hours a Wound.`);
    }
  }
  // A day or more: natural healing comes due every five days, and anything
  // that regenerates slowly gets its once-a-day roll. Both are DICE, so this
  // only reports who is owed one — the GM is asked before anything is rolled.
  if (seconds >= 86_400) {
    const owed = swadeChars.filter((c) => {
      if (num(c.sheet, 'wounds', 0) <= 0) return false;
      if (str(c.sheet, 'regeneration', '') === 'slow') return true;
      const last = num(c.sheet, 'lastNaturalHealSec', num(c.sheet, 'woundsAtSec', 0));
      return clockAfter - last >= 5 * 86_400;
    });
    if (owed.length > 0) {
      pendingNaturalHealing.set(campaignId, owed.map((c) => c.id));
      io.to(dmRoom(campaignId)).emit(S2C.HEALING_PROMPT, { names: owed.map((c) => c.name) });
      notes.push(`${owed.map((c) => c.name).join(', ')} ${owed.length === 1 ? 'is' : 'are'} due a natural healing roll.`);
    }
  }
  return notes;
}

/**
 * Aftermath: what became of the Extras left lying there.
 *
 * When the fighting stops, every Incapacitated Extra makes a Vigor roll.
 * Success and they pull through — to be patched up, taken prisoner, or
 * released, which is where the interesting problems start. Failure and the
 * fight killed them after all.
 *
 * Wild Cards are not here: they have their own Incapacitation roll and their
 * own Bleeding Out clock, both of which happen during the fight. This is the
 * roll nobody makes at a real table because it is a dozen dice for nameless
 * mooks — which is exactly the kind of bookkeeping a VTT should do for free.
 */
function downedExtras(campaignId: string) {
  return characters.forCampaign(campaignId).filter((c) => c.system === 'swade'
    && c.sheet.wildCard === false
    && conditionsOf(c.sheet).includes('incapacitated')
    && !conditionsOf(c.sheet).includes('dead'));
}

/** Ask the DM whether the fallen get their roll. Nothing happens until they say. */
function offerAftermath(io: Server, campaignId: string): void {
  const downed = downedExtras(campaignId);
  if (downed.length === 0) return;
  io.to(dmRoom(campaignId)).emit(S2C.AFTERMATH_PROMPT, { names: downed.map((c) => c.name) });
}

function aftermathForExtras(io: Server, campaignId: string, shouldRoll: boolean): void {
  const downed = downedExtras(campaignId);
  if (downed.length === 0) return;
  const survivors: string[] = [];
  const lost: string[] = [];

  /** The card that closes the whole business, once every die has landed. */
  const summarise = () => {
    const card: SheetCard = {
      name: '⚔️ Aftermath',
      theme: lost.length > survivors.length ? 'card-bad' : 'card-info',
      chips: [
        { text: `${downed.length} Extra${downed.length === 1 ? '' : 's'} down`, tone: 'qty' },
        ...(survivors.length ? [{ text: `${survivors.length} pulled through`, tone: 'bonus' }] : []),
        ...(lost.length ? [{ text: `${lost.length} died of their wounds`, tone: 'penalty' }] : []),
      ],
      notes: [
        ...(survivors.length ? [`Survived, and need seeing to — or guarding: ${survivors.join(', ')}.`] : []),
        ...(lost.length ? [`Did not: ${lost.join(', ')}.`] : []),
        shouldRoll
          ? 'Each Incapacitated Extra rolled Vigor against TN 4 once the fighting stopped.'
          : 'The DM waved the rolls: none of the fallen were going to get up.',
      ],
    };
    const msg = chat.add(campaignId, {
      userId: null, fromName: 'System', kind: 'system',
      text: `⚔️ Aftermath — ${survivors.length} of ${downed.length} downed Extras pulled through.`,
      card, roll: null, recipients: null,
    });
    io.to(campaignRoom(campaignId)).emit(S2C.CHAT, { msg });
  };

  const kill = (ch: Character) => {
    lost.push(ch.name);
    const fresh = characters.byId(ch.id) ?? ch;
    persistSheet(io, campaignId, fresh, { conditions: [...conditionsOf(fresh.sheet), 'dead'] });
  };

  // Waved off: no dice, one card, done.
  if (!shouldRoll) {
    for (const ch of downed) kill(ch);
    summarise();
    return;
  }

  /**
   * One at a time, and each one visibly.
   *
   * These rolls decide whether a person on the floor gets up, and rolling
   * them all in a silent loop behind a summary card told the table the
   * outcome without ever showing them the dice. So each Extra rolls its own
   * Vigor on screen, its own card says what it needed and what it got, and
   * the next one does not start until that throw has landed.
   */
  let i = 0;
  const step = (): void => {
    if (i >= downed.length) { summarise(); return; }
    const ch = characters.byId(downed[i]!.id) ?? downed[i]!;
    i++;
    const vigor = dieSides(String(ch.sheet.vigor ?? 'd4'));
    const expr = traitExpr(ch.sheet, vigor);
    const br = roll(expr);
    const survived = br.total >= 4;
    if (survived) survivors.push(ch.name); else kill(ch);
    const msg = chat.add(campaignId, {
      userId: null, fromName: 'System', fromCharacter: ch.name, characterId: ch.id,
      kind: 'roll',
      text: `⚔️ ${ch.name} — Vigor vs 4 to survive their wounds: `
        + (survived ? 'pulls through, and is still down but alive.' : 'dies of their wounds.'),
      roll: { ...br, outcome: survived ? 'success' as const : 'failure' as const },
      recipients: null,
      callout: { what: 'Vigor — Aftermath (TN 4)', tone: 'recover' },
    });
    io.to(campaignRoom(campaignId)).emit(S2C.CHAT, { msg });
    setTimeout(step, diceSettleDelayMs(br.dice));
  };
  step();
}

/**
 * Joker's Wild.
 *
 * A Joker is not just a good card. When a player character draws one, EVERY
 * player character takes a Benny — the table's luck turns together, which is
 * why the rule exists and why it lands better as a moment than as a bonus.
 * When the other side draws one, the GM's pool takes one and every enemy Wild
 * Card takes one, so a villain's Joker is felt the same way from the far side
 * of the screen.
 *
 * The draw itself already grants the +2 and the free placement in the round;
 * this is only the Bennies.
 */
/**
 * A SWADE roll that has already failed, whatever its total says.
 *
 * Snake eyes is a Critical Failure and a Critical Failure fails outright —
 * which is precisely the case where the total lies, since the modifiers that
 * carried a 1 and a 1 up over the target number are the thing it is immune
 * to. An Extra's lone 1 is left alone: the book only damns it on a confirming
 * d6, and calling for one on every save is noise nobody asked for.
 */
function swadeRollFailed(ch: Character | undefined, dice: DieRoll[]): boolean {
  return ch?.system === 'swade' && swadeCritFail(dice, ch.sheet.wildCard !== false);
}

/**
 * A burst of automatic fire: one attack roll per shot, and one Wild Die
 * between them.
 *
 * SWADE rolls the Shooting die once for EACH shot up to the weapon's Rate of
 * Fire, plus a single Wild Die a Wild Card may use in place of any one of
 * them. Every die that beats the target number is a separate hit, and every
 * one that beats it by 4 is a separate raise. Firing one roll at −2 and
 * calling a raise "two rounds on target" was a rough stand-in for that, and
 * it cost a burst most of the reason to fire one.
 *
 * Returns the shots' effective totals — the Wild Die already swapped in for
 * the worst of them where it helps — plus one breakdown to put on the card,
 * carrying every die that was thrown so the table watches the whole burst.
 */
function rollBurst(traitSides: number, wildCard: boolean, mod: number, shots: number): {
  breakdown: ReturnType<typeof roll>; totals: number[]; naturalFaces: number[];
} {
  const modStr = mod === 0 ? '' : mod > 0 ? `+${mod}` : `${mod}`;
  const arms = Array.from({ length: shots }, () => roll(`1d${traitSides}!${modStr}`));
  const wild = wildCard ? roll(`1d6!${modStr}`) : null;
  const totals = arms.map((a) => a.total);
  // The Wild Die stands in for whichever shot it improves most, which is
  // always the worst one — using it anywhere else would throw a hit away.
  if (wild) {
    let worst = 0;
    for (let i = 1; i < totals.length; i++) if (totals[i] < totals[worst]) worst = i;
    if (wild.total > totals[worst]) totals[worst] = wild.total;
  }
  const dice = [
    ...arms.flatMap((a) => a.dice),
    ...(wild ? wild.dice.map((dieRoll) => ({ ...dieRoll, wild: true })) : []),
  ];
  // The first throw of each chain: a 1 that ended an ace is not a 1 (see
  // swadeNaturalOne), and only natural faces count toward a Critical Failure.
  const naturalFaces = [
    ...arms.map((a) => a.dice[0]?.value ?? 0),
    ...(wild ? [wild.dice[0]?.value ?? 0] : []),
  ];
  const detail = `${shots}×1d${traitSides}!${modStr} (${totals.join(', ')})`
    + (wild ? ` · Wild 1d6!${modStr} (${wild.total})` : '');
  return {
    breakdown: {
      // Not `3d8!-6`: that reads as one roll of three dice added together,
      // which is the opposite of what a burst is. Each shot stands alone and
      // the best of them is the result.
      expression: `best of ${shots}×1d${traitSides}!${modStr}`,
      total: Math.max(...totals),
      dice,
      detail,
      burstShots: shots,
    },
    totals,
    naturalFaces,
  };
}

/**
 * Put a cover on a roll that no longer counts, on every screen at once.
 *
 * The card stays: those dice were thrown and watched, and a log that quietly
 * loses them is a log nobody can follow. It simply wears a note saying what
 * overtook it.
 */
function markObsolete(io: Server, campaignId: string, messageId: number, reason: string): void {
  chat.setObsolete(messageId, reason);
  const updated = chat.byId(messageId);
  if (!updated) return;
  for (const s of campaignSockets(io, campaignId)) {
    s.emit(S2C.CHAT_UPDATED, { msg: redactChat(updated, sdata(s).role === 'dm') });
  }
}

function jokersWild(
  io: Server, campaignId: string, drawerName: string, drawnByPlayerSide: boolean, hidden = false,
): void {
  const all = characters.forCampaign(campaignId).filter((c) => c.system === 'swade');
  // Everyone actually IN this fight, by character. A Joker is a turn of luck
  // at this table, in this room — not a dividend paid to every villain the
  // campaign has ever written down, half of whom are on another map.
  const inTheFight = new Set(
    initiative.get(campaignId).entries
      .flatMap((e) => (e.tokenId ? [tokens.byId(e.tokenId)?.characterId] : []))
      .filter((id): id is string => !!id),
  );
  // Who the chips go to. Heroes share a Joker between them, wherever they are
  // standing — the book gives the party its luck as a party. The other side
  // pays only the Wild Cards fighting for it, and the GM's pool.
  const paid = drawnByPlayerSide
    ? all.filter((c) => c.ownerUserId)
    // Extras hold no Bennies, so there is nobody else on that side to pay.
    : all.filter((c) => !c.ownerUserId && c.sheet.wildCard !== false && inTheFight.has(c.id));
  for (const ch of paid) {
    persistSheet(io, campaignId, ch, { bennies: num(ch.sheet, 'bennies', 0) + 1 });
  }
  const pool = drawnByPlayerSide ? null : campaigns.setGmBennies(campaignId, campaigns.gmBennies(campaignId) + 1);
  if (pool !== null) io.to(dmRoom(campaignId)).emit(S2C.GM_BENNIES, { count: pool });

  // One card, everything a Joker means. It is the best thing that can happen
  // to a combatant in SWADE and it changes four separate things at once — a
  // one-line "Joker!" leaves three of them for somebody to remember.
  const card: SheetCard = {
    name: `🃏 Joker — ${drawerName}`,
    theme: drawnByPlayerSide ? 'card-good' : 'card-bad',
    chips: [
      { text: 'Acts anywhere in the round', tone: 'skill' },
      { text: '+2 to every Trait roll', tone: 'bonus' },
      { text: '+2 to damage', tone: 'damage' },
      ...(paid.length ? [{ text: `+1 Benny × ${paid.length}`, tone: 'bonus' }] : []),
      ...(pool !== null ? [{ text: `GM pool: ${pool}`, tone: 'qty' }] : []),
    ],
    notes: [
      drawnByPlayerSide
        ? `Joker's Wild — every hero takes a Benny${paid.length ? `: ${paid.map((c) => c.name).join(', ')}.` : '.'}`
        : `Joker's Wild for the other side — a Benny to the GM's pool${
          paid.length
            ? `, and one to every GM Wild Card in this fight: ${paid.map((c) => c.name).join(', ')}.`
            : '. No GM Wild Card is in this fight to take one.'}`,
      `${drawerName} may act at any point in the round, interrupting anyone, and carries +2 on every Trait roll and damage roll until the round ends.`,
      'The action deck is reshuffled at the end of this round.',
    ],
  };
  const flat = [...card.chips.map((c) => c.text), ...card.notes].join(' · ');
  const msg = chat.add(campaignId, {
    userId: null, fromName: 'System', kind: 'system',
    text: `🃏 ${card.name}: ${flat}`,
    card, roll: null, recipients: null,
  });
  // A combatant the party cannot see must not announce itself by name. The
  // Bennies are still paid — the DM reads the card, the players find out when
  // the thing acts out of turn.
  io.to(hidden ? dmRoom(campaignId) : campaignRoom(campaignId)).emit(S2C.CHAT, { msg });
}

/** Whose side is this combatant on? Owned by a player = the heroes' side. */
function isPlayerSideToken(tokenId: string): boolean {
  const tok = tokens.byId(tokenId);
  const ch = tok?.characterId ? characters.byId(tok.characterId) : undefined;
  return !!ch?.ownerUserId;
}

/**
 * Put a Soak result on the sheet: the Wounds it took back, the Shaken it
 * clears when it soaks the lot, and standing up again if that brought the
 * character under their Wound cap.
 *
 * `alreadyRemoved` is what an earlier roll on this SAME attack already took
 * off, so a Benny reroll applies only the difference — soaking twice for the
 * same two Wounds would heal four.
 */
function applySoakResult(
  io: Server, campaignId: string, ch: Character,
  offerWounds: number, total: number, alreadyRemoved: number, benniesLeft?: number,
): { removed: number; woundsAfter: number } {
  const fresh = characters.byId(ch.id) ?? ch;
  const removed = Math.max(alreadyRemoved, Math.min(offerWounds, soakSuccesses(total)));
  const extra = removed - alreadyRemoved;
  const woundsAfter = Math.max(0, num(fresh.sheet, 'wounds', 0) - extra);
  const patch: Record<string, unknown> = {};
  if (benniesLeft !== undefined) patch.bennies = benniesLeft;
  if (extra > 0) patch.wounds = woundsAfter;
  let conds = conditionsOf(fresh.sheet);
  if (removed === offerWounds && removed > 0) conds = conds.filter((c) => c !== 'shaken');
  // Soaking back under the cap stands you up again — the cap, not a flat 3,
  // or a Huge creature would stay down at 4 Wounds it can actually carry.
  const soakCap = swadeWoundCap({
    wildCard: fresh.sheet.wildCard !== false,
    size: num(fresh.sheet, 'size', 0),
    override: num(fresh.sheet, 'maxWoundsOverride', 0),
    resilient: str(fresh.sheet, 'resilient', ''),
  });
  if (woundsAfter <= soakCap) conds = conds.filter((c) => c !== 'incapacitated' && c !== 'bleeding');
  patch.conditions = conds;
  persistSheet(io, campaignId, fresh, patch);
  return { removed, woundsAfter };
}

/** What each Benny buys, as the subheading the coin reveals. */
const BENNY_REASON: Record<string, string> = {
  'recover-shaken': 'to Recover from Shaken',
  'reroll-trait': 'to reroll a Trait test',
  'reroll-damage': 'to reroll damage',
  'soak': 'to Soak Wounds',
  'redraw-card': 'to draw a new Action Card',
  'regain-pp': 'to regain 5 Power Points',
  'influence': 'to influence the story',
};

/**
 * Flip the coin on every screen. The landing face is chosen here, not per
 * client — everyone is watching the same coin, and two people seeing it land
 * differently would give away that the flip is decoration.
 */
function flipBenny(io: Server, campaignId: string, name: string, reason: string): void {
  io.to(campaignRoom(campaignId)).emit(S2C.BENNY_FLIP, {
    name, reason, face: Math.random() < 0.5 ? 'benny' : 'csb',
  });
}

function activatePower(
  io: Server, campaignId: string, userId: string, username: string, socket: Socket,
  actor: Character, action: CombatAction, undo: UndoEntry[], threadId?: number,
): { actor: Character; raise: boolean } | null {
  const cost = Math.max(0, action.ppCost ?? 0);
  const blocked = castingBlocker(conditionsOf(actor.sheet));
  if (blocked) { emitError(socket, `${actor.name}: ${blocked}`); return null; }

  const pp = num(actor.sheet, 'pp', 0);
  if (pp < Math.min(cost, FAILED_ACTIVATION_PP) || (cost > 0 && pp < FAILED_ACTIVATION_PP)) {
    emitError(socket, `Not enough Power Points (${pp} left).`);
    return null;
  }
  // Shorting is not offered by the UI yet, so a cast always pays in full —
  // but the outcome maths already handles a short cast, so wiring a chooser
  // in later needs nothing here to change.
  const paid = Math.min(pp, cost);
  if (cost > 0 && paid < cost && paid < FAILED_ACTIVATION_PP) {
    emitError(socket, `Not enough Power Points (${pp} left, ${action.label} costs ${cost}).`);
    return null;
  }

  const expr = swadeArcaneExpr(actor.sheet);
  if (!expr) { emitError(socket, `${actor.name} has no arcane skill set.`); return null; }
  const br = roll(expr);
  const out = activationOutcome({
    confirmCritFail: () => roll('1d6').total,
    total: br.total, dice: br.dice, wildCard: actor.sheet.wildCard !== false, cost, paid,
  });

  undo.push({ t: 'field', characterId: actor.id, key: 'pp', value: pp });
  const patch: SheetData = { pp: Math.max(0, pp - out.ppSpent) };
  if (out.backlash) {
    // Backlash takes a level of Fatigue AND drops every power already running,
    // so both of those have to be recoverable too.
    undo.push(
      { t: 'field', characterId: actor.id, key: 'fatigue', value: num(actor.sheet, 'fatigue', 0) },
      { t: 'field', characterId: actor.id, key: 'activePowers', value: rows(actor.sheet, 'activePowers') },
    );
    Object.assign(patch, backlashPatch(actor.sheet));
  }
  const updated = persistSheet(io, campaignId, actor, patch);

  const msg = chat.add(campaignId, {
    userId, fromName: username,
    fromCharacter: actor.name, characterId: actor.id,
    kind: 'roll',
    text: `${actor.name} — ${action.label}: ${out.activated ? (out.verdict === 'raise' ? 'Activated with a raise' : 'Activated') : out.verdict === 'backlash' ? 'BACKLASH' : 'Failed to activate'} (TN ${ACTIVATION_TN})`,
    outcomeNote: `${out.summary} ${out.ppSpent} PP spent.`,
    roll: { ...br, outcome: out.activated ? 'success' as const : 'failure' as const },
    recipients: null,
    threadId,
  });
  io.to(campaignRoom(campaignId)).emit(S2C.CHAT, { msg });

  if (out.backlash) {
    postStatusLine(io, campaignId, `${actor.name} suffers Backlash — a level of Fatigue, and every power they had running ends.`, threadId);
  }
  return out.activated ? { actor: updated, raise: out.verdict === 'raise' } : null;
}

function postCastCard(
  io: Server, campaignId: string, userId: string, username: string,
  actor: Character, action: CombatAction, label: string, ppSpent: number,
): number {
  const chips: { text: string; tone: string }[] = [];
  if (action.aoe) {
    const size = action.aoe.sizeHexes ? `${action.aoe.sizeHexes} tiles` : `${action.aoe.sizeFt} ft`;
    chips.push({ text: `${action.aoe.shape} ${size}`, tone: 'range' });
  }
  if (usableAmount(action.amountExpr)) chips.push({ text: action.amountExpr, tone: 'damage' });
  if (action.damageType) chips.push({ text: action.damageType, tone: 'plain' });
  if (action.rangeFt > 0) chips.push({ text: `Range ${rangeFigure(actor.system, action.rangeFt, action)} ft`, tone: 'range' });
  if (ppSpent > 0) chips.push({ text: `${ppSpent} PP`, tone: 'use' });
  if (action.saveId) chips.push({ text: `resisted by ${action.saveId}`, tone: 'skill' });
  if (action.appliesCondition) chips.push({ text: getCondition(action.appliesCondition)?.label ?? action.appliesCondition, tone: 'severity' });

  const card = sanitizeCard({ name: label, chips, notes: [] });
  const msg = chat.add(campaignId, {
    userId, fromName: username,
    fromCharacter: actor.name, characterId: actor.id,
    kind: 'say',
    text: `${actor.name} is using power: ${label}`,
    outcomeNote: `${actor.name} is using power:`,
    card,
    roll: null, recipients: null,
  });
  io.to(campaignRoom(campaignId)).emit(S2C.CHAT, { msg });
  return msg.id;
}

/**
 * The bold line under a SWADE resist roll: did they resist, and what did that
 * spare them (or not).
 *
 * Every resisted effect posts the DEFENDER's dice, often filed under the
 * attacker's name. "Success (DC 4)" left the table guessing whose success it
 * was and what it bought; this says it in the defender's terms.
 */
function resistVerdict(o: { passed: boolean; condition?: string; dealsDamage?: boolean; evasion?: boolean }): string {
  const cond = o.condition ? (getCondition(o.condition)?.label ?? o.condition) : '';
  if (o.evasion) {
    return o.passed ? 'DIVES CLEAR — no damage'
      : `CAUGHT — ${['takes the damage', cond].filter(Boolean).join(', ')}`;
  }
  if (o.passed) return `RESISTED — ${cond ? `not ${cond}` : 'no effect'}${o.dealsDamage ? ', no damage' : ''}`;
  return `FAILED — ${[cond, o.dealsDamage ? 'takes the damage' : ''].filter(Boolean).join(', ') || 'the effect lands'}`;
}

/** "Tester resists the Turret's Sonic Shriek" — the heading of a resist card. */
function resistHeading(who: string, attacker: string | undefined, what: string | undefined, evasion = false): string {
  const source = what?.trim() ? `${attacker ? `${attacker}\u2019s ` : ''}${what.trim()}` : (attacker ? `${attacker}\u2019s attack` : 'the effect');
  return evasion ? `${who} dives clear of ${source}` : `${who} resists ${source}`;
}

/** Fold an attack's resist modifier ("Vigor −2 or Stunned") into the
 *  target's roll, and say so on the label so the card shows why it failed. */
function withSaveMod(sc: { expr: string; label: string }, mod: number | undefined): void {
  if (!mod) return;
  sc.expr = `${sc.expr}${mod > 0 ? '+' : ''}${mod}`;
  sc.label = `${sc.label} ${mod > 0 ? '+' : '−'}${Math.abs(mod)}`;
}

function runGroupSave(io: Server, spec: GroupSaveSpec): boolean {
  const targets: { tok: Token; ch: Character | undefined; sc: { expr: string; threshold: number; label: string } }[] = [];
  let touchedMap: string | null = null;
  for (const tid of spec.tokenIds) {
    const tok = tokens.byId(tid);
    if (!tok) continue;
    touchedMap = tok.mapId;
    const ch = tok.characterId ? characters.byId(tok.characterId) : undefined;
    const sc = ch ? systemFor(ch.system).saveCheck(ch.sheet, spec.saveId, spec.dc) : { expr: '1d20', threshold: spec.dc, label: spec.saveId };
    // Evasion is a desperate dive: the Agility roll takes −2.
    if (spec.evasion && ch) sc.expr = `${sc.expr}-2`;
    if (ch) withSaveMod(sc, spec.saveMod);
    targets.push({ tok, ch, sc });
  }
  if (targets.length === 0) return false;

  const hasDamage = !!spec.damageExpr && usableAmount(spec.damageExpr);
  const results: { tok: Token; ch: Character | undefined; passed: boolean }[] = [];

  /**
   * The Group Roll: one Trait die and a Wild Die stand for a whole mob of
   * like Extras, and that one result is every one of their results.
   *
   * The Wild Die is the point. A group of Extras rolling together is treated
   * as a single competent actor rather than eight separate chances to fumble
   * — which is both faster and kinder to them, and is why the book offers it.
   * So the expression is forced into `best(trait, 1d6!)` even though not one
   * of them would roll a Wild Die alone.
   */
  const groupExpr = (expr: string): string =>
    expr.startsWith('best(') ? expr : expr.replace(/^1d(\d+)!/, 'best(1d$1!, 1d6!)');

  // Inflict the spec's condition on every character target that failed its
  // save (skipped for bare tokens: no sheet to carry a condition). Runs at
  // damage-apply time for damaging saves, or after the final save card for
  // condition-only ones.
  const applyConditions = (): void => {
    if (!spec.appliesCondition) return;
    for (const { ch, passed } of results) {
      if (passed || !ch) continue;
      const fresh = characters.byId(ch.id);
      if (!fresh) continue;
      if (spec.leadMessageId) {
        chat.appendUndo(spec.leadMessageId, [
          { t: 'field', characterId: fresh.id, key: 'conditions', value: conditionsOf(fresh.sheet) },
        ]);
      }
      applyConditionTo(
        io, spec.campaignId, fresh, spec.appliesCondition, spec.label ?? 'a spell',
        spec.concentrationCasterId ? characters.byId(spec.concentrationCasterId) : undefined,
      );
    }
  };

  const finish = (): void => {
    if (touchedMap) syncMapVision(io, spec.campaignId, touchedMap);
    const header = `${spec.label?.trim() || 'Saving throw'} — ${targets[0].sc.label}${spec.damageExpr ? ` DC ${spec.dc}` : ''}`;
    io.to(campaignRoom(spec.campaignId)).emit(S2C.TABLE_RESULT, { text: header, color: '#c98a3c' });
  };

  const postDamage = (): void => {
    const dmg = roll(spec.damageExpr!);
    const base = Math.max(0, dmg.total);
    const undo: UndoEntry[] = [];
    /** Sheet values as they stand before anything lands (see below). */
    const preState: UndoEntry[] = [];
    // Figure out who takes what now (for undo + the card), but hold off on
    // actually touching anyone's HP until this roll's own dice have settled.
    const applications: Array<() => void> = [];
    for (const { tok, ch, passed } of results) {
      let amt = passed ? (spec.onSave === 'half' ? Math.floor(base / 2) : 0) : base;
      // The covering body soaks its own Toughness out of the blast before
      // anyone else's resistances get a say.
      if (spec.cover) {
        amt = coverAdjustedDamage(amt, {
          isCoverer: tok.id === spec.cover.tokenId,
          coverToughness: spec.cover.toughness,
        });
      }
      if (ch && spec.damageType) amt = applyDamageDefenses(ch.system, ch.sheet, spec.damageType, amt).amount;
      if (amt <= 0) continue;
      if (!ch && !tok.bar) continue;
      undo.push(ch ? { t: 'hp', characterId: ch.id, delta: -amt } : { t: 'hp', tokenId: tok.id, delta: -amt });
      // Wounds and conditions live on the sheet, so the ONLY way back is the
      // value they held before this landed. Captured now, while it is still
      // true — by apply time the damage has already rewritten it.
      if (ch) preState.push(
        { t: 'field', characterId: ch.id, key: 'wounds', value: num(ch.sheet, 'wounds', 0) },
        { t: 'field', characterId: ch.id, key: 'conditions', value: conditionsOf(ch.sheet) },
      );
      applications.push(() => {
        let hit: string | null = null;
        if (ch) {
          const fresh = characters.byId(ch.id);
          if (fresh) {
            // The note carries the arithmetic — "10 vs Toughness 6 — Shaken".
            // A single-target hit shows it on its own card; an area attack has
            // no per-target card to put it on, so it goes out as its own line.
            // Without this the log jumps from one damage roll straight to
            // "X is Incapacitated" with nothing saying why.
            const { note } = applyHpDelta(io, spec.campaignId, fresh, -amt, spec.label ?? 'a saving throw', spec.attackerName, spec.damageType);
            const said = note.replace(/^\s*—\s*/, '').trim();
            if (said) postStatusLine(io, spec.campaignId, `${fresh.name}: ${said}`, spec.leadMessageId);
            hit = swadeHitText(fresh, characters.byId(fresh.id) ?? fresh);
          }
        } else {
          const live = tokens.byId(tok.id);
          if (live?.bar) {
            const nh = Math.max(0, live.bar.hp - amt);
            tokens.update(tok.id, { bar: { hp: nh, maxHp: live.bar.maxHp } });
            io.to(dmRoom(spec.campaignId)).emit(S2C.TOKEN_UPSERTED, { token: tokens.byId(tok.id)! });
          }
        }
        floatHp(io, spec.campaignId, tok.mapId, tok.id, -amt, 'aoe', spec.damageType, hit ?? undefined);
      });
    }
    // With a lead card the effects belong to IT, not to the damage roll:
    // undoing half a power is worse than not being able to undo it at all.
    const all = [...preState, ...undo];
    if (spec.leadMessageId && all.length > 0) chat.appendUndo(spec.leadMessageId, all);
    // What the number is about to MEET. A bare "9" tells the table nothing —
    // nine against what? — so the card names each Toughness it is measured
    // against, and the outcome follows as its own line once the dice land.
    const facing = results
      .filter(({ ch }) => ch?.system === 'swade')
      .map(({ tok, ch }) => `${tok.name} (Toughness ${swadeToughness(ch!.sheet)})`);
    const msg = chat.add(spec.campaignId, {
      userId: spec.userId, fromName: spec.username, kind: 'roll',
      // The damage is the ATTACKER's roll, whoever had to save against it.
      characterId: spec.attackerId ?? null,
      text: `${spec.label?.trim() || 'Saving throw'} — damage`, roll: dmg, recipients: null,
      ...(facing.length ? { outcomeNote: `vs ${facing.join(', ')}` } : {}),
      callout: { what: `${spec.label?.trim() || 'Damage'} — damage`, tone: 'damage' },
      threadId: spec.leadMessageId,
    }, !spec.leadMessageId && undo.length > 0 ? undo : undefined);
    io.to(campaignRoom(spec.campaignId)).emit(S2C.CHAT, { msg });
    const settleMs = diceSettleDelayMs(dmg.dice);
    setTimeout(() => {
      for (const apply of applications) apply();
      applyConditions();
      finish();
    }, settleMs);
    if (spec.aoeVisual) {
      const v = spec.aoeVisual;
      const flightMs = v.shape === 'sphere' || v.shape === 'cylinder' ? PROJECTILE_FLIGHT_MS : 0;
      setTimeout(() => emitAoeBurst(io, spec.campaignId, v.mapId, v.shape, v.sizeFt, v.sizeHexes, v.widthFt, v.originHex, v.aimHex, spec.damageType),
        Math.max(0, settleMs - flightMs));
    }
  };

  /**
   * One roll for the whole mob, posted as one card. Everything downstream —
   * damage, conditions, the undo trail — runs exactly as it does for
   * individual saves; only the number of dice changed.
   */
  const postGroupSave = (): void => {
    const { sc } = targets[0];
    const expr = groupExpr(sc.expr);
    const br = roll(expr);
    const passed = br.total >= sc.threshold && !swadeRollFailed(targets[0].ch, br.dice);
    for (const { tok, ch } of targets) results.push({ tok, ch, passed });
    const who = `${targets.length} × ${targets[0].tok.name}`;
    io.to(campaignRoom(spec.campaignId)).emit(S2C.ROLL_CALLOUT, {
      name: who,
      what: spec.evasion ? 'roll as a group to evade!' : `roll ${sc.label} as a group!`,
      holdMs: CALLOUT_HOLD_MS,
    });
    const swadeCard = targets[0].ch?.system === 'swade';
    const evadeLabel = spec.evasion ? `${sc.label} \u22122` : sc.label;
    const msg = chat.add(spec.campaignId, {
      userId: spec.userId, fromName: spec.username, kind: 'roll',
      text: swadeCard
        ? `${resistHeading(who, spec.attackerName, spec.label, spec.evasion)} — group ${evadeLabel}: ${br.total} vs TN ${sc.threshold}`
          + ' (one roll, with a Wild Die, stands for all of them)\n'
          + resistVerdict({ passed, condition: spec.appliesCondition, dealsDamage: hasDamage, evasion: spec.evasion })
        : `${who} — group ${sc.label}: ${passed ? 'Success' : 'Failure'} (DC ${sc.threshold})`
          + ' — one roll, with a Wild Die, stands for all of them',
      callout: {
        who, byUserId: targets[0].ch?.ownerUserId ?? null, tone: 'save',
        what: spec.evasion ? `diving clear as a group — ${evadeLabel}` : `resisting as a group — ${sc.label}`,
      },
      characterId: targets[0].ch?.id ?? null,
      roll: { ...br, outcome: passed ? 'success' as const : 'failure' as const }, recipients: null,
      threadId: spec.leadMessageId,
    });
    io.to(campaignRoom(spec.campaignId)).emit(S2C.CHAT, { msg });
    if (hasDamage) setTimeout(postDamage, SAVE_STEP_DELAY_MS);
    else setTimeout(() => { applyConditions(); finish(); }, diceSettleDelayMs(1));
  };

  const postSave = (i: number): void => {
    const { tok, ch, sc } = targets[i];
    // Whoever threw themselves on the grenade rolls nothing: they are not
    // trying to get clear of the blast, they are holding it down. Counted as
    // a failure so the full (then doubled) damage lands on them.
    if (spec.cover && tok.id === spec.cover.tokenId) {
      results.push({ tok, ch, passed: false });
      const msg = chat.add(spec.campaignId, {
        userId: spec.userId, fromName: spec.username, kind: 'system',
        text: `🛡️ ${tok.name} throws themselves onto ${spec.label?.trim() || 'the blast'} — no dive, double damage, and Toughness ${spec.cover.toughness} comes off everyone else's.`,
        characterId: ch?.id ?? null,
        roll: null, recipients: null,
      });
      io.to(campaignRoom(spec.campaignId)).emit(S2C.CHAT, { msg });
      if (i + 1 < targets.length) setTimeout(() => postSave(i + 1), SAVE_STEP_DELAY_MS);
      else if (hasDamage) setTimeout(postDamage, SAVE_STEP_DELAY_MS);
      else setTimeout(() => { applyConditions(); finish(); }, diceSettleDelayMs(1));
      return;
    }
    const br = roll(sc.expr);
    const passed = br.total >= sc.threshold && !swadeRollFailed(ch, br.dice);
    results.push({ tok, ch, passed });
    // Say whose roll this is on everyone's screen. A group save posts one card
    // at a time with a long beat between them; without this the table watches
    // results appear with no idea who is up or what they are rolling for.
    io.to(campaignRoom(spec.campaignId)).emit(S2C.ROLL_CALLOUT, {
      name: tok.name,
      what: spec.evasion ? 'is rolling to evade!' : `is rolling ${sc.label}!`,
      holdMs: CALLOUT_HOLD_MS,
    });
    const evadeLabel = spec.evasion ? `${sc.label} \u22122` : sc.label;
    const msg = chat.add(spec.campaignId, {
      userId: spec.userId, fromName: spec.username, kind: 'roll',
      text: ch?.system === 'swade'
        ? `${resistHeading(tok.name, spec.attackerName, spec.label, spec.evasion)} — ${evadeLabel}: ${br.total} vs TN ${sc.threshold}\n`
          + resistVerdict({ passed, condition: spec.appliesCondition, dealsDamage: hasDamage, evasion: spec.evasion })
        : `${tok.name} — ${sc.label}: ${passed ? 'Success' : 'Failure'} (DC ${sc.threshold})`,
      // The banner names whoever is rolling, in their colour — not the DM who
      // fired the cone, which is who it showed while the dice were in the air.
      callout: {
        who: tok.name, byUserId: ch?.ownerUserId ?? null, tone: 'save',
        what: spec.evasion
          ? `diving clear of ${spec.label?.trim() || 'the blast'} — ${evadeLabel}`
          : `resisting ${spec.label?.trim() || 'the effect'} — ${sc.label}`,
      },
      // The save is the TARGET's roll — their stats, not the caster's.
      characterId: ch?.id ?? null, statsUserId: ch?.ownerUserId ?? null,
      roll: { ...br, outcome: passed ? 'success' as const : 'failure' as const }, recipients: null,
      threadId: spec.leadMessageId,
    });
    io.to(campaignRoom(spec.campaignId)).emit(S2C.CHAT, { msg });
    // Their Benny can buy this back. The damage and conditions land after
    // every target has rolled, so the effects are measured after that.
    if (!passed && ch?.system === 'swade') {
      const what = spec.label?.trim() || 'the effect';
      recordResistRoll(io, spec.campaignId, ch, {
        expr: sc.expr, total: br.total, tn: sc.threshold,
        label: spec.evasion ? `their dive clear of ${what}` : `their resist against ${what}`,
        source: spec.attackerName ? `${spec.attackerName}\u2019s ${what}` : what,
        msgId: msg.id, critFail: swadeRollFailed(ch, br.dice),
        settleMs: (targets.length - i) * SAVE_STEP_DELAY_MS + (hasDamage ? 7000 : 2500),
        conditions: spec.appliesCondition ? [spec.appliesCondition] : [], damage: hasDamage,
      });
    }

    if (i + 1 < targets.length) setTimeout(() => postSave(i + 1), SAVE_STEP_DELAY_MS);
    else if (hasDamage) setTimeout(postDamage, SAVE_STEP_DELAY_MS);
    else {
      // Condition-only save (no damage roll follows): let the last save's
      // die settle, then inflict conditions on the failures and wrap up.
      setTimeout(() => {
        applyConditions();
        finish();
      }, diceSettleDelayMs(1));
    }
  };

  // A group roll needs at least two of them to be a group; one Extra alone
  // just rolls, and the covering-body case is a per-target story.
  if (spec.group && targets.length > 1 && !spec.cover) postGroupSave();
  else postSave(0);
  return true;
}

// ---------- Fear checks and the Fear Table ----------

interface GroupFearSpec extends RequestFearPayload {
  campaignId: string;
  userId: string;
  username: string;
}

/**
 * DM "call for a Fear check": every listed token makes a Spirit roll at the
 * creature's Fear penalty, one at a time, each posting its own chat card and
 * waiting for the dice to settle before the next. A failure costs whatever
 * the source calls for, and the ones the book sends to the Fear Table roll a
 * d20 there — a second card, with the row's own text and its conditions
 * applied.
 *
 * Two rows are deliberately left for the table to finish: the Adrenaline
 * Surge's Joker (initiative is already dealt) and the Heart Attack's Vigor
 * roll, which branches into dying in 2d6 rounds. Both post what the book says
 * and leave the call to the DM rather than guessing.
 */
function runGroupFear(io: Server, spec: GroupFearSpec): boolean {
  const targets: { tok: Token; ch: Character }[] = [];
  for (const tid of spec.tokenIds) {
    const tok = tokens.byId(tid);
    const ch = tok?.characterId ? characters.byId(tok.characterId) : undefined;
    // Fear lands on a mind. A bare token has no Spirit to roll and no sheet to
    // carry what a failure does, so it is skipped rather than faked.
    if (tok && ch && ch.system === 'swade') targets.push({ tok, ch });
  }
  if (targets.length === 0) return false;

  const what = spec.label?.trim() || 'Fear';
  const post = (
    text: string, br: ReturnType<typeof roll> | null, ch: Character,
    outcome?: 'success' | 'failure', callout?: RollCalloutInfo,
  ) => {
    const msg = chat.add(spec.campaignId, {
      userId: spec.userId, fromName: spec.username, kind: br ? 'roll' : 'system', text,
      characterId: ch.id, statsUserId: ch.ownerUserId ?? null,
      roll: br ? { ...br, ...(outcome ? { outcome } : {}) } : null, recipients: null,
      ...(callout ? { callout } : {}),
    });
    io.to(campaignRoom(spec.campaignId)).emit(S2C.CHAT, { msg });
  };

  /** Roll the d20, post the row, and apply what it carries. */
  const rollTable = (ch: Character, criticalFailure: boolean, then: () => void): void => {
    const d20 = roll('1d20');
    const total = fearTableTotal(d20.total, spec.fearPenalty, spec.source, criticalFailure);
    let row = fearTableRow(total);
    const fresh0 = characters.byId(ch.id) ?? ch;
    // "If he already has it, he's Panicked instead."
    if (row.id === 'frightened' && hasHindrance(fresh0.sheet, 'Hesitant')) row = PANICKED_OUTCOME;

    const bonus = total - d20.total;
    const bonusText = bonus > 0 ? ` (${d20.total} +${bonus})` : '';
    post(`${ch.name} — Fear Table ${total}${bonusText}: ${row.label}`, d20, ch);

    setTimeout(() => {
      const fresh = characters.byId(ch.id);
      if (fresh) {
        for (const c of row.conditions ?? []) applyConditionTo(io, spec.campaignId, fresh, c, what);
        if (row.hindrance) addFearHindrance(io, spec.campaignId, row.hindrance, row.id);
      }
      postStatusLine(io, spec.campaignId, `${ch.name}: ${row.label} — ${row.effect}`);
      then();
    }, diceSettleDelayMs(1));
  };

  const step = (i: number): void => {
    if (i >= targets.length) return;
    const next = () => { if (i + 1 < targets.length) setTimeout(() => step(i + 1), SAVE_STEP_DELAY_MS); };
    const { ch } = targets[i]!;
    // Fearless creatures do not roll. Skipping the roll rather than rolling
    // and discarding it matters at the table: the mindless thing walking into
    // the horror is supposed to be conspicuous, and a chat line saying so is
    // how the players learn what they are dealing with.
    if (ch.sheet.fearless === true) {
      postStatusLine(io, spec.campaignId, `${ch.name} is Fearless — no ${what} check.`);
      next();
      return;
    }
    const wildCard = ch.sheet.wildCard !== false;
    // Spirit is an attribute, not a skill — same roll the Shaken recovery makes.
    const expr = traitExpr(ch.sheet, dieSides(String(ch.sheet.spirit ?? 'd4')), fearCheckMod(spec.fearPenalty));
    const br = roll(expr);
    const passed = br.total >= 4;
    const critFail = critFailFor(io, spec.campaignId, ch, br.dice);

    post(
      `${ch.name} — ${what} check (Spirit${fmtMod(fearCheckMod(spec.fearPenalty))}): ${passed ? 'Success' : critFail ? 'Critical Failure' : 'Failure'}`,
      br, ch, passed ? 'success' : 'failure', { what: `${what} check — Spirit`, tone: 'fear' },
    );

    if (passed) { next(); return; }

    const fail = fearCheckFailure(spec.source, critFail, wildCard);
    setTimeout(() => {
      const fresh = characters.byId(ch.id);
      if (fresh) {
        for (const c of fail.conditions) applyConditionTo(io, spec.campaignId, fresh, c, what);
        if (fail.fatigue > 0) {
          const live = characters.byId(ch.id)!;
          persistSheet(io, spec.campaignId, live, { fatigue: Math.min(2, num(live.sheet, 'fatigue', 0) + fail.fatigue) });
        }
      }
      postStatusLine(io, spec.campaignId, `${ch.name} fails the ${what} check — ${fail.summary}`);
      if (fail.rollsTable) rollTable(ch, critFail, next);
      else next();
    }, diceSettleDelayMs(1));
  };

  step(0);
  return true;
}

/** Does the sheet already carry this Hindrance? */
function hasHindrance(sheet: SheetData, name: string): boolean {
  return rows(sheet, 'hindrances').some((r) => str(r, 'name', '').trim().toLowerCase() === name.toLowerCase());
}

/**
 * The Fear Table's Hindrances are handed to the DM as a chat line rather than
 * written onto the sheet. Frightened's Hesitant lasts only "the remainder of
 * the encounter", and a Phobia has to be *about* something — neither is the
 * engine's to decide.
 */
function addFearHindrance(io: Server, campaignId: string, hindrance: string, rowId: string): void {
  const why = rowId === 'frightened'
    ? 'for the remainder of the encounter'
    : 'permanently — name the trauma it attaches to';
  postStatusLine(io, campaignId, `DM: add the ${hindrance} Hindrance ${why}.`);
}

// ---------- Grenades: the parked blast ----------

/**
 * What the people standing in a blast managed to change about it before it
 * went off. An empty object is "nobody did anything" — the blast resolves
 * exactly as it would have without the offer.
 */
interface BlastMod {
  /** Hot Potato: thrown back, so the template re-centres here. */
  aimHex?: Hex;
  /** A fumbled catch adds the raise die, as a hand detonation does. */
  damageExpr?: string;
  /** Covering: who smothered it, and the Toughness they soak up. */
  cover?: { tokenId: string; name: string; toughness: number };
}

interface PendingBlast {
  id: string;
  campaignId: string;
  label: string;
  throwerName: string;
  /** Where a successful throw-back sends it: back at the thrower. */
  throwerHex: Hex;
  /** The blast's damage as it stands, so a fumbled catch can add the raise die. */
  damageExpr: string;
  /** Everyone still entitled to answer, by token id. */
  candidates: Map<string, BlastCandidate>;
  /** Shut the moment anyone acts — the grenade is one physical object, so
   *  the first person to grab it or lie on it settles it for everybody. */
  settled: boolean;
  timer: ReturnType<typeof setTimeout>;
  resume: (mod: BlastMod) => void;
}

/**
 * How long the blast hangs there waiting for an answer. Long enough for a
 * player to read the prompt and decide, short enough that a table doesn't
 * stall on somebody who wandered off — the fuse runs out and it just goes off.
 */
const BLAST_GRACE_MS = 15_000;

const pendingBlasts = new Map<string, PendingBlast>();

/**
 * Close the window and hand back whether THIS caller is the one who gets to
 * resolve it. Everyone who loses the race gets false and must do nothing:
 * the alternative is two people resolving the same grenade, which would
 * apply the damage twice.
 */
function claimBlast(io: Server, pb: PendingBlast): boolean {
  if (pb.settled) return false;
  pb.settled = true;
  clearTimeout(pb.timer);
  pendingBlasts.delete(pb.id);
  io.to(campaignRoom(pb.campaignId)).emit(S2C.BLAST_OFFER_CLOSED, { blastId: pb.id });
  return true;
}

interface BlastOfferSpec {
  io: Server;
  campaignId: string;
  label: string;
  /** Who threw it — named in the prompt, and where a throw-back lands. */
  throwerName: string;
  throwerHex: Hex;
  aoe: NonNullable<ReturnType<typeof combatActions>[number]['aoe']>;
  originHex: Hex;
  aimHex: Hex;
  map: MapDef;
  damageExpr: string;
  resume: (mod: BlastMod) => void;
}

/**
 * Offer Hot Potato / Covering to everyone caught in a freshly landed grenade.
 * Returns false — having done nothing at all — when there is nobody in the
 * blast who can answer (bare tokens with no sheet, an empty template), so the
 * caller resolves immediately instead of stalling on a prompt nobody can see.
 */
function offerBlastChoice(spec: BlastOfferSpec): boolean {
  const { io, campaignId, map } = spec;
  // Exactly the set the blast will land on — same wall test, so nobody is
  // asked whether they want to catch a grenade that cannot reach them.
  const caught = tokensCaughtInAoe(spec.aoe, spec.originHex, spec.aimHex, map.grid, tokens.forMap(map.id), map);

  const state = initiative.get(campaignId);
  const candidates = new Map<string, BlastCandidate>();
  // Who gets asked, grouped by the person who answers: a player for their own
  // character, the DM for everyone else's.
  const byResponder = new Map<string | null, BlastCandidate[]>();
  for (const tid of caught) {
    const tok = tokens.byId(tid);
    if (!tok?.characterId) continue;
    const ch = characters.byId(tok.characterId);
    if (!ch || ch.campaignId !== campaignId) continue;
    // Someone already down is in no position to catch anything or choose to
    // land on it — they are simply in the blast.
    if (conditionsOf(ch.sheet).includes('incapacitated')) continue;
    const onHold = state.entries.some((e) => e.tokenId === tok.id && e.held === true);
    const cand: BlastCandidate = {
      characterId: ch.id, tokenId: tok.id, name: tok.name,
      potatoMod: hotPotatoPenalty(onHold), onHold,
    };
    candidates.set(tok.id, cand);
    const responder = ch.ownerUserId ?? null;
    const list = byResponder.get(responder);
    if (list) list.push(cand);
    else byResponder.set(responder, [cand]);
  }
  if (candidates.size === 0) return false;

  const blastId = newId();
  const canCover = usableAmount(spec.damageExpr);
  const pb: PendingBlast = {
    id: blastId, campaignId, label: spec.label,
    throwerName: spec.throwerName, throwerHex: spec.throwerHex, damageExpr: spec.damageExpr,
    candidates, settled: false, resume: spec.resume,
    timer: setTimeout(() => {
      const live = pendingBlasts.get(blastId);
      // The fuse ran out — nobody moved, and it goes off where it landed.
      if (live && claimBlast(io, live)) live.resume({});
    }, BLAST_GRACE_MS),
  };
  pendingBlasts.set(blastId, pb);

  for (const [responder, list] of byResponder) {
    const payload = {
      blastId, label: spec.label, throwerName: spec.throwerName, graceMs: BLAST_GRACE_MS,
      canCover, candidates: list,
    };
    if (responder) io.to(userRoom(responder)).emit(S2C.BLAST_OFFER, payload);
    else io.to(dmRoom(campaignId)).emit(S2C.BLAST_OFFER, payload);
  }
  return true;
}

/**
 * Commit Effort to activate a psychic power and roll its discipline's 2d6
 * activation check: snake-eyes is a mishap (system strain, backlash damage,
 * or drawing unwanted attention), posted as its own chat line. Effort is
 * spent either way. Shared by targeted power actions (COMBAT_ACTION) and
 * untargeted/utility powers (USE_POWER). Returns null (after emitting the
 * error) if there isn't enough Effort left.
 */
function activatePsychicPower(
  io: Server, campaignId: string, d: { userId: string; username: string },
  socket: Socket, actor: Character, cost: number, disciplineId: string, label: string,
): { actor: Character; undo: UndoEntry } | null {
  const effortMax = Number(systemFor(actor.system).derive(actor.sheet).effortMax) || 0;
  const committed = num(actor.sheet, 'effortCommitted', 0);
  if (committed + cost > effortMax) {
    emitError(socket, `Not enough Effort (${Math.max(0, effortMax - committed)} available, need ${cost}).`);
    return null;
  }
  const actorPatch: SheetData = { effortCommitted: committed + cost };
  const undo: UndoEntry = { t: 'field', characterId: actor.id, key: 'effortCommitted', value: committed };

  const disciplineSkill = rows(actor.sheet, 'skills').find((sk) => str(sk, 'name', '') === disciplineId);
  const skillLvl = disciplineSkill ? num(disciplineSkill, 'level', 0) : 0;
  const skillAttr = disciplineSkill ? str(disciplineSkill, 'attr', 'int') : 'int';
  const checkMod = skillLvl + swnMod(num(actor.sheet, skillAttr, 10));
  const checkRoll = roll(`2d6${fmtMod(checkMod)}`);
  const d6s = checkRoll.dice.filter((x) => x.sides === 6).map((x) => x.value);
  if (isPsychicMishap(d6s)) {
    const mishap = rollMishap();
    if (mishap.systemStrain) actorPatch.systemStrain = num(actor.sheet, 'systemStrain', 0) + mishap.systemStrain;
    const updated = persistSheet(io, campaignId, actor, actorPatch);
    const mishapMsg = chat.add(campaignId, {
      userId: d.userId, fromName: d.username, kind: 'system',
      text: `⚡ Mishap! ${updated.name}'s ${label} check (${checkRoll.total}) snake-eyes — ${mishap.text}.${mishap.torched ? ' 🔥 Torched.' : ''}`,
      roll: checkRoll, recipients: null,
    });
    io.to(campaignRoom(campaignId)).emit(S2C.CHAT, { msg: mishapMsg });
    if (mishap.selfDamage) {
      // The backlash damage is its own roll (1d6, distinct from the 2d6
      // activation check above) -- gets its own card, posted only once the
      // activation check's own dice have had time to settle, same pacing as
      // any other roll-then-roll sequence.
      setTimeout(() => {
        const fresh = characters.byId(updated.id);
        if (!fresh) return;
        const dmgRoll = roll(mishap.selfDamage);
        const dmg = Math.max(0, dmgRoll.total);
        const { character: afterChar, note } = applyHpDelta(io, campaignId, fresh, -dmg, `${label} mishap`);
        const { hp, maxHp } = systemFor(afterChar.system).hp(afterChar.sheet);
        const dmgMsg = chat.add(campaignId, {
          userId: d.userId, fromName: d.username, fromCharacter: actor.name, characterId: actor.id, kind: 'roll',
          text: `${afterChar.name} takes ${dmg} backlash damage (${afterChar.name} ${hp}/${maxHp})${note}`.replace(/\s+/g, ' ').trim(),
          roll: dmgRoll, recipients: null,
        });
        io.to(campaignRoom(campaignId)).emit(S2C.CHAT, { msg: dmgMsg });
        for (const t of tokens.forCharacter(afterChar.id)) floatHp(io, campaignId, t.mapId, t.id, -dmg);
      }, diceSettleDelayMs(checkRoll.dice));
    }
    return { actor: updated, undo };
  }
  return { actor: persistSheet(io, campaignId, actor, actorPatch), undo };
}

// ---------- chases ----------

/**
 * The machine a token is aboard: what it is mounted on, or itself when the
 * token IS the machine. Everything a chase asks about a participant — the
 * skill they manoeuvre with, the Handling under them, what a ram costs them —
 * comes off this one answer.
 */
function vehicleUnder(tok: Token | null | undefined): Character | null {
  if (!tok) return null;
  const mount = tok.mountedOn ? tokens.byId(tok.mountedOn) : null;
  const mountCh = mount?.characterId ? characters.byId(mount.characterId) : undefined;
  if (mountCh && isVehicle(mountCh.sheet)) return mountCh;
  const own = tok.characterId ? characters.byId(tok.characterId) : undefined;
  return own && isVehicle(own.sheet) ? own : null;
}

/**
 * Whoever has the wheel of a vehicle token: the rider the DM named, or the
 * first one aboard when nobody has been named. SOMETHING has to answer for
 * the vehicle's Parry and its control rolls, and "the first one on" is both
 * stable and usually right — the driver gets in first. A named driver who has
 * since fallen off is ignored rather than obeyed.
 */
function driverOf(vehicleTokenId: string, mapId: string): Character | null {
  const vehicle = tokens.byId(vehicleTokenId);
  const riders = tokens.forMap(mapId).filter((t) => t.mountedOn === vehicleTokenId);
  const named = vehicle?.driverTokenId ? riders.find((t) => t.id === vehicle.driverTokenId) : undefined;
  const rider = named ?? riders[0];
  const ch = rider?.characterId ? characters.byId(rider.characterId) : undefined;
  return ch ?? null;
}

/**
 * A vehicle's Parry: 2 + half its driver's maneuvering die. Empty, it is 2 —
 * a parked car is a barn door, which is exactly right.
 */
function vehicleParryOf(vehicleTok: Token, vehicleChar: Character): number {
  const driver = driverOf(vehicleTok.id, vehicleTok.mapId);
  const skill = maneuveringSkillFor(vehicleChar.sheet);
  return vehicleParry(driver ? skillDie(driver.sheet, skill) : 0);
}

/**
 * Everything that rides a maneuvering roll no matter what it is for: the
 * Handling of the machine under them, and the Speed Bonus for having the
 * better one. Change Position, Force, Ram, Hold Steady and Flee all roll the
 * same skill against the same conditions, so they all come through here.
 */
function maneuverMods(
  chase: ChaseState, me: ChaseParticipant, ch: Character | undefined,
): { mod: number; tags: string[] } {
  const tags: string[] = [];
  let mod = 0;
  const tok = me.tokenId ? tokens.byId(me.tokenId) : null;
  const vehicle = vehicleUnder(tok) ?? (ch && isVehicle(ch.sheet) ? ch : null);
  if (vehicle) {
    const h = vehicleHandling(vehicle.sheet);
    if (h !== 0) { mod += h; tags.push(`${h > 0 ? '+' : ''}${h} Handling`); }
  }
  const bonus = speedBonus(me.topSpeed, chase.participants.filter((p) => p !== me).map((p) => p.topSpeed));
  if (bonus > 0) { mod += bonus; tags.push(`+${bonus} Speed`); }
  return { mod, tags };
}

/**
 * The wreck under a participant, if what they are riding has stopped being a
 * vehicle. A wreck does not manoeuvre, and saying so is kinder than letting
 * someone roll Driving for a thing lying on its roof.
 */
function wreckUnder(p: ChaseParticipant): Character | null {
  const tok = p.tokenId ? tokens.byId(p.tokenId) : null;
  const v = vehicleUnder(tok);
  return v && conditionsOf(v.sheet).includes('incapacitated') ? v : null;
}

/** How a participant is travelling, which decides what a disaster looks like. */
function travelOf(p: ChaseParticipant): ChaseTravel {
  const tok = p.tokenId ? tokens.byId(p.tokenId) : null;
  if (vehicleUnder(tok)) return 'vehicle';
  return tok?.mountedOn ? 'mounted' : 'foot';
}

/**
 * A Bump: knocked back cards, and out of the chase entirely if that carries
 * them off the back of the track. The chase does not wait for anybody.
 */
function bumpParticipant(
  io: Server, campaignId: string, chase: ChaseState, p: ChaseParticipant, cards: number, why: string,
): void {
  if (cards <= 0) return;
  const out = bumpResult(p.cardIdx, cards);
  p.cardIdx = out.cardIdx;
  if (out.leftBehind) {
    chase.participants = chase.participants.filter((x) => x !== p);
    postStatusLine(io, campaignId, `🏁 ${p.name} is bumped off the back of the track — ${why}, and the chase leaves them behind.`);
    return;
  }
  postStatusLine(io, campaignId,
    `${p.name} is bumped back ${cards} Chase Card${cards === 1 ? '' : 's'} — ${why}.`);
}

/**
 * A Critical Failure while manoeuvring, routed by what they are travelling in:
 * a vehicle goes Out of Control, a rider fights to stay on, and someone on
 * their own two feet goes down. All three lose ground.
 */
function runChaseCritFailure(
  io: Server, campaignId: string, chase: ChaseState, p: ChaseParticipant, ch: Character | undefined,
): void {
  const travel = travelOf(p);
  const out = chaseCritFailure(travel);
  postStatusLine(io, campaignId, `💀 Critical Failure — ${p.name}: ${out.label}.`);
  bumpParticipant(io, campaignId, chase, p, out.bumpCards, 'a Critical Failure');
  const tok = p.tokenId ? tokens.byId(p.tokenId) : null;
  if (out.outOfControl) {
    const vehicle = vehicleUnder(tok);
    if (vehicle) resolveOutOfControl(io, campaignId, vehicle);
    return;
  }
  if (out.ridingCheck && ch) {
    const br = roll(traitExpr(ch.sheet, skillDie(ch.sheet, 'Riding')));
    const stayed = br.total >= 4;
    postStatusLine(io, campaignId, `${p.name} grabs for the reins — Riding ${br.total} vs 4: ${stayed ? 'stays on.' : 'is thrown!'}`);
    if (!stayed && tok) {
      const mount = tok.mountedOn ? tokens.byId(tok.mountedOn) : null;
      tokens.update(tok.id, { mountedOn: null });
      if (mount?.driverTokenId === tok.id) tokens.update(mount.id, { driverTokenId: null });
      const off = tokens.byId(tok.id)!;
      io.to(dmRoom(campaignId)).emit(S2C.TOKEN_UPSERTED, { token: off });
      applyConditionTo(io, campaignId, characters.byId(ch.id) ?? ch, 'prone', 'thrown from the saddle');
      chase.participants = chase.participants.filter((x) => x !== p);
      postStatusLine(io, campaignId, `${p.name} is out of the chase, on the ground and watching it go.`);
    }
    return;
  }
  if (out.prone && ch) applyConditionTo(io, campaignId, characters.byId(ch.id) ?? ch, 'prone', 'went down at a run');
}

/**
 * A Club in the Action Card hand is a Complication: something has gone wrong
 * — an obstacle, a stall, mud — and how bad it is comes off the CHASE card
 * they happen to be standing on. Flagged as the cards are dealt so the table
 * can see it coming, and rolled for when their turn arrives.
 */
function flagChaseComplications(io: Server, campaignId: string, state: InitiativeState): void {
  const chase = state.chase;
  if (!chase) return;
  for (const p of chase.participants) {
    const entry = state.entries.find((e) => e.id === p.entryId);
    if (!isComplicationCard(entry?.card)) { delete p.complication; continue; }
    const standing = chase.track[p.cardIdx];
    if (!standing) { delete p.complication; continue; }
    p.complication = complicationFor(standing);
    if (!entry?.hidden) {
      postStatusLine(io, campaignId, `♣️ ${p.name} draws a Complication — ${p.complication.label}.`);
    }
  }
}

/**
 * The Complication itself, rolled at the start of the turn it is hanging over.
 * A maneuvering roll at whatever the chase card underneath them is worth:
 * make it and it was nothing, miss it and you lose ground — and on the two
 * black suits, missing it is a Critical Failure outright.
 */
function resolveChaseComplication(io: Server, campaignId: string, state: InitiativeState): void {
  const chase = state.chase;
  if (!chase) return;
  const entry = state.entries[state.turnIdx];
  const p = entry ? chase.participants.find((x) => x.entryId === entry.id) : undefined;
  const comp = p?.complication;
  if (!p || !comp) return;
  delete p.complication;
  const tok = p.tokenId ? tokens.byId(p.tokenId) : null;
  const ch = tok?.characterId ? characters.byId(tok.characterId) : undefined;
  const sheet = ch?.sheet ?? {};
  const mods = maneuverMods(chase, p, ch);
  const br = roll(traitExpr(sheet, skillDie(sheet, p.maneuverSkill), mods.mod + comp.mod));
  const ok = br.total >= 4;
  const tags = [...mods.tags, comp.label];
  const msg = chat.add(campaignId, {
    userId: null, fromName: 'System', fromCharacter: ch?.name ?? p.name, characterId: ch?.id ?? null,
    kind: 'roll',
    text: `♣️ ${p.name} — ${p.maneuverSkill} against a Complication [${tags.join(', ')}]: `
      + (ok ? 'drives through it.' : 'caught by it.'),
    roll: { ...br, outcome: ok ? 'success' as const : 'failure' as const }, recipients: null,
    callout: { what: `${p.maneuverSkill} — Complication`, tone: 'trait' },
  });
  io.to(campaignRoom(campaignId)).emit(S2C.CHAT, { msg });
  if (ok) return;
  // The consequence waits for the dice that dealt it to land.
  setTimeout(() => {
    const live = initiative.get(campaignId);
    const chaseNow = live.chase;
    const pNow = chaseNow?.participants.find((x) => x.entryId === p.entryId);
    if (!chaseNow || !pNow) return;
    bumpParticipant(io, campaignId, chaseNow, pNow, comp.bumpCards, 'a Complication');
    const critical = comp.failureIsCritical
      || (ch ? swadeCritFail(br.dice, ch.sheet.wildCard !== false) : false);
    if (critical) runChaseCritFailure(io, campaignId, chaseNow, pNow, ch ? characters.byId(ch.id) ?? ch : undefined);
    initiative.set(campaignId, live);
    broadcastInitiative(io, campaignId);
  }, diceSettleDelayMs(br.dice));
}

/** The Toughness a collision meets: a hull's plated number, or a body's. */
function collisionToughness(ch: Character | null): number {
  if (!ch) return 4;
  return isVehicle(ch.sheet)
    ? num(ch.sheet, 'vehicleToughness', 8)
    : Number(systemFor(ch.system).derive(ch.sheet).toughness) || num(ch.sheet, 'toughness', 4);
}

/**
 * What a running chase has to say about an attack between two of the people
 * in it. Null when no chase is on, or when either end of the attack is not
 * part of it — a bystander shooting at a passing car is an ordinary shot at
 * an ordinary distance.
 *
 * The gap is the whole point: in a chase the TRACK is the distance, not the
 * map. Two cars a card apart are as far apart as that chase says they are,
 * however close their tokens happen to be sitting on the scenery.
 */
function chaseAttackContext(campaignId: string, srcTokenId: string, tgtTokenId: string): {
  gapCards: number; yards: number; targetEvading: boolean;
} | null {
  const chase = initiative.get(campaignId).chase;
  if (!chase) return null;
  const a = chase.participants.find((p) => p.tokenId === srcTokenId);
  const b = chase.participants.find((p) => p.tokenId === tgtTokenId);
  if (!a || !b) return null;
  return {
    gapCards: Math.abs(a.cardIdx - b.cardIdx),
    yards: chaseRangeYards(a, b, chase.incrementId),
    targetEvading: b.evading === true,
  };
}

/**
 * What the chase costs the SHOOTER, whoever they are shooting at. Kept apart
 * from the pair above because both of these follow the attacker out of the
 * chase: someone hanging off a speeding car is on a poor firing platform even
 * when the thing they are shooting at is standing still on the pavement.
 */
function chaseSelfContext(campaignId: string, srcTokenId: string): { evading: boolean; unstable: boolean } {
  const chase = initiative.get(campaignId).chase;
  const me = chase?.participants.find((p) => p.tokenId === srcTokenId);
  if (!me) return { evading: false, unstable: false };
  // Unstable Platform: shooting from a moving vehicle is a poor idea unless
  // its driver has spent the turn on nothing but keeping it smooth.
  return {
    evading: me.evading === true,
    unstable: !!vehicleUnder(tokens.byId(srcTokenId)) && !me.steadied,
  };
}

export function registerCombatHandlers(io: Server, socket: Socket): void {

/**
 * SWADE cover grades read off the MAP: the target's centre is already known to
 * be clear, so sample four points around their hex and let each blocked edge
 * deepen the penalty (Light −2, Medium −4, Heavy −6).
 *
 * Its own function so the shot preview samples exactly the walls the roll
 * will, rather than a second opinion about the same stonework.
 */
function sampleMapCover(
  map: MapDef, srcPx: { x: number; y: number }, tgtPx: { x: number; y: number },
  sightSegs: ReturnType<typeof sightSegments>, tgt: Token,
): number {
  const nb = hexToPixel({ q: tgt.q + 1, r: tgt.r }, map.grid);
  const rad = 0.4 * Math.hypot(nb.x - tgtPx.x, nb.y - tgtPx.y);
  const blocked = [
    { x: tgtPx.x + rad, y: tgtPx.y }, { x: tgtPx.x - rad, y: tgtPx.y },
    { x: tgtPx.x, y: tgtPx.y + rad }, { x: tgtPx.x, y: tgtPx.y - rad },
  ].filter((pt) => rayBlocked(srcPx, pt, sightSegs)).length;
  return blocked === 0 ? 0 : blocked === 1 ? -2 : blocked === 2 ? -4 : -6;
}

/**
 * Everything the situation adds to a SWADE attack roll, and the itemised list
 * that explains it.
 *
 * Lifted out of the COMBAT_ACTION handler so that the SHOT PREVIEW — the
 * breakdown a player sees while hovering a target, before committing — is the
 * same arithmetic that will actually score the roll. A preview computed
 * separately is a preview that drifts, and a modifier tooltip nobody can trust
 * is worse than no tooltip: it teaches players to ignore the number.
 *
 * Read-only on purpose. The two things the real path does that a preview must
 * not — telling the turn coach an action was spent, and cashing in a banked
 * Support roll — are returned for the caller to do rather than done here.
 */
interface ShotModCtx {
  campaignId: string;
  action: CombatAction;
  p: { adv?: 'adv' | 'dis' | null; calledShot?: { label?: unknown; penalty?: unknown; damageBonus?: unknown } | null };
  actor: Character;
  targetChar: Character | undefined;
  attackerConditions: string[];
  targetConditions: string[];
  src: Token;
  tgt: Token;
  map: MapDef;
  tgtPx: { x: number; y: number };
  reading: { label: string; penalty: number } | null;
  rangeBandMod: number;
  coverPenalty: number;
  coverGrade: CoverGrade;
  coverSource: 'map' | 'sheet' | 'both';
  aimBonusActive: boolean;
  effRof: number;
  chaseCtx: { targetEvading?: boolean } | null;
  chaseSelf: { evading?: boolean; unstable?: boolean };
}

interface ShotMods {
  mod: number;
  tags: string[];
  dmgBonus: number;
  wildAttack: boolean;
  /** A banked Support bonus this roll consumed — the caller clears it. */
  spendSupport: number;
  /** Once-per-turn Edges this roll leaned on — the caller marks them used. */
  edges: string[];
  /** A second weapon's attack given away by an Edge: it costs no action. */
  freeAction: boolean;
  /** Why this shot cannot be taken at all, when it cannot. */
  blocked?: string;
}

function swadeShotModifiers(ctx: ShotModCtx): ShotMods {
  const {
    campaignId, action, p, actor, targetChar, attackerConditions, targetConditions,
    src, tgt, map, tgtPx, reading, rangeBandMod, coverPenalty, coverGrade, coverSource,
    aimBonusActive, effRof, chaseCtx, chaseSelf,
  } = ctx;
  let dmgBonus = 0;
  let wildAttack = false;
  let spendSupport = 0;
  const edges: string[] = [];
      let mod = 0;
      const tags: string[] = [];
      // A healer works against the patient's own condition: their Wound
      // levels come off the Healing roll. It cannot be baked into the
      // expression the sheet builds — that is written before anyone has
      // been picked to treat — so it lands here, where the patient is
      // known. Without it, patching up a dying casualty was as easy as
      // dressing a scratch.
      if (action.healsWounds && targetChar?.system === 'swade') {
        const hurt = Math.min(3, Math.max(0, num(targetChar.sheet, 'wounds', 0)));
        if (hurt > 0) {
          mod -= hurt;
          tags.push(`−${hurt} patient's Wounds`);
        }
      }
      // The adv slot is repurposed: melee 'adv' is a Wild Attack (+2 to
      // hit AND damage, but you're Vulnerable), ranged 'adv' is Aim (+2).
      if (p.adv === 'adv' && !action.ranged) {
        mod += 2; dmgBonus += 2; wildAttack = true; tags.push('+2 Wild Attack');
      } else if (p.adv === 'dis') { mod -= 2; tags.push('−2'); }
      if (rangeBandMod) { mod += rangeBandMod; tags.push(`${rangeBandMod} ${reading?.label ?? 'range'}`); }
      if (coverPenalty) {
        mod += coverPenalty;
        const via = coverSource === 'both' ? '' : coverSource === 'sheet' ? ', on their sheet' : ', from the map';
        tags.push(`${coverPenalty} ${COVER_LABEL[coverGrade]}${via} (armor +${-coverPenalty})`);
      }
      // Illumination: Dim −2, Dark −4 — unless the target stands in light
      // (a map light's or a carried torch's bright radius washes it out;
      // a dim radius still leaves −2).
      //
      // This reads the PENALTY setting, not the sight one: a map can be lit
      // generously for play while still fighting like a cellar, or the other
      // way about. Unset means the two agree, as they always used to.
      const penaltyLevel = map.grid.lightingPenalty ?? map.grid.lighting;
      if (penaltyLevel !== 'light') {
        const nb2 = hexToPixel({ q: tgt.q + 1, r: tgt.r }, map.grid);
        const hexStep = Math.hypot(nb2.x - tgtPx.x, nb2.y - tgtPx.y);
        let lit: 'bright' | 'dim' | 'none' = 'none';
        for (const L of map.lights) {
          const dHex = Math.hypot(L.x - tgtPx.x, L.y - tgtPx.y) / hexStep;
          if (dHex <= L.brightRadius) { lit = 'bright'; break; }
          if (dHex <= L.dimRadius) lit = 'dim';
        }
        if (lit !== 'bright') {
          for (const t of tokens.forMap(src.mapId)) {
            if (!t.light) continue;
            const px = hexToPixel({ q: t.q, r: t.r }, map.grid);
            const dHex = Math.hypot(px.x - tgtPx.x, px.y - tgtPx.y) / hexStep;
            if (dHex <= t.light.bright) { lit = 'bright'; break; }
            if (dHex <= t.light.dim) lit = 'dim';
          }
        }
        const base = penaltyLevel === 'dim' ? -2 : penaltyLevel === 'dark' ? -4 : -6;
        let illum = lit === 'bright' ? 0 : lit === 'dim' ? -2 : base;
        const illumWord = illum === -2 ? 'Dim light' : illum === -4 ? 'Darkness' : 'Pitch darkness';
        // Low Light Vision ignores Dim and Dark outright — but not Pitch
        // Darkness, where there is no light left to make the most of.
        if (illum < 0 && illum > -6 && actor.sheet.lowLightVision === true) {
          tags.push(`${illum} ${illumWord} ignored (Low Light Vision)`);
          illum = 0;
        } else if (illum < 0 && actor.sheet.infravision === true) {
          // Infravision sees heat rather than light, so it halves the
          // penalty — against something that gives off heat. A construct
          // does not, which is exactly the clever trick the book invites
          // players to pull with cold mud and a heat-filtering suit.
          const warm = !targetChar || !(targetChar.system === 'swade' && isAbomination(targetChar.sheet));
          if (warm) {
            const halved = Math.ceil(illum / 2); // −4 → −2, −6 → −3
            tags.push(`${halved} ${illumWord}, halved by Infravision`);
            illum = halved;
          } else {
            tags.push(`${illum} ${illumWord} (Infravision finds no warmth here)`);
          }
        } else if (illum) {
          tags.push(`${illum} ${illumWord}`);
        }
        mod += illum;
      }
      // Aim (earned by spending last turn on the 🎯 Aim action): negate up
      // to 4 points of range/cover penalties, else +2 flat.
      if (aimBonusActive) {
        const offset = Math.min(4, -(rangeBandMod + coverPenalty));
        if (offset > 0) { mod += offset; tags.push(`+${offset} Aim`); }
        else { mod += 2; tags.push('+2 Aim'); }
      }
      // Automatic fire: RoF 2+ takes −2 Recoil; a raise lands extra hits.
      if (effRof >= 2) { mod -= 2; tags.push(`−2 Recoil (RoF ${effRof})`); }
      // Firing in melee: nothing bigger than a pistol when a foe is adjacent.
      if (action.ranged && action.rangeFt > 90) {
        const mySide = actor.ownerUserId ? 'pc' : 'npc';
        const adjacentFoe = tokens.forMap(src.mapId).some((t) => {
          if (t.id === src.id || !t.characterId) return false;
          if (hexDistance({ q: t.q, r: t.r }, { q: src.q, r: src.r }) !== 1) return false;
          const c = characters.byId(t.characterId);
          return !!c && (c.ownerUserId ? 'pc' : 'npc') !== mySide
            && !conditionsOf(c.sheet).includes('incapacitated');
        });
        if (adjacentFoe) {
          return { mod, tags, dmgBonus, wildAttack, spendSupport, edges, freeAction: false, blocked:
            `${action.label} is too big to fire with a foe in reach — pistols only in melee.` };
        }
      }
      // Bigger targets are easier to hit — but SWADE has exactly ONE rule for
      // that, and it is Scale, read off the creature's Size on its sheet a few
      // lines below. A token's footprint is a drawing decision: how many hexes
      // the picture covers, chosen by whoever placed it. Charging for both
      // billed a Huge creature twice for one fact — +4 for the art and +4 for
      // the stat block.
      //
      // So the footprint speaks only for a token with no sheet to read a Size
      // from: a prop, a vehicle marker, a piece of scenery with a bar on it.
      // For anything with a SWADE sheet, Size 0 is a real answer (Normal), not
      // a missing one.
      if (!targetChar || targetChar.system !== 'swade') {
        if (tgt.size === 2) { mod += 2; tags.push('+2 Size'); }
        else if (tgt.size >= 3) { mod += 4; tags.push('+4 Size'); }
      }
      // Joker: the real +2 to trait rolls and damage, not just card text.
      const initState = initiative.get(campaignId);
      const myEntry = initState.active ? initState.entries.find((e) => (e.tokenId ? tokens.byId(e.tokenId)?.characterId : undefined) === actor.id) : undefined;
      if (myEntry?.card?.rank === 15) { mod += 2; dmgBonus += 2; tags.push('+2 Joker'); }
      // Multi-Action: −2 per extra action this turn (−4 max).
      // Two-Fisted / Two-Gun Kid: the second weapon's attack rides along with
      // the first, so it is penalised only for whatever came before THAT.
      const offHand = freeOffHand(campaignId, actor, action);
      const map2 = offHand
        ? Math.min(2, Math.max(0, actionsTakenThisTurn(campaignId, actor.id) - 1)) * -2
        : multiActionPenaltyFor(campaignId, actor.id);
      if (offHand) {
        edges.push(offHand);
        tags.push(`${offHand} (no Multi-Action penalty)`);
        if (!hasEdge(actor.sheet, 'Ambidextrous')) { mod -= 2; tags.push('−2 Off hand'); }
      }
      if (map2) { mod += map2; tags.push(`${map2} Multi-Action`); }
      // The turn coach counts actions off this, so it has to hear about one
      // the moment it is spent rather than at the next move.
      // Running die spent this turn: −2 to everything else.
      if (hasRunThisTurn(campaignId, src.id)) { mod -= 2; tags.push('−2 Ran'); }
      // A Support roll banked for this character: spend it now.
      const support = num(actor.sheet, 'supportBonus', 0);
      if (support > 0) {
        mod += support; tags.push(`+${support} Support`);
        spendSupport = support;
      }
      if (!action.ranged && attackerConditions.includes('prone')) { mod -= 2; tags.push('−2 Prone'); }
      // Gang Up: melee only. Sides split PC (player-owned) vs NPC; a
      // bystander too hurt to threaten anyone doesn't count for either.
      if (!action.ranged && targetChar) {
        const mySide = actor.ownerUserId ? 'pc' : 'npc';
        const others = tokens.forMap(src.mapId).flatMap((t): GangUpCombatant[] => {
          if (t.id === src.id || t.id === tgt.id || !t.characterId) return [];
          const c = characters.byId(t.characterId);
          if (!c) return [];
          const cond = conditionsOf(c.sheet);
          const canFight = !cond.includes('incapacitated') && !cond.includes('stunned') && !cond.includes('bleeding');
          return [{
            hex: { q: t.q, r: t.r },
            side: (c.ownerUserId ? 'pc' : 'npc') === mySide ? 'attacker' : 'defender',
            canFight,
          }];
        });
        const gang = gangUpBonus({ q: src.q, r: src.r }, { q: tgt.q, r: tgt.r }, others);
        if (gang > 0) { mod += gang; tags.push(`+${gang} Gang Up`); }
      }
      // Scale: the smaller creature adds the difference, the larger
      // subtracts it. A fly swatting at a dragon is easy; the dragon
      // swatting back at the fly is not.
      // A Called Shot uses the Scale of the PART instead of the creature's,
      // so the two never both apply — the book is explicit that the modifier
      // depends on "the Scale of the target itself, not the creature it's
      // part of". Stacking them charged the attacker twice for one Scale.
      const creatureScale = sizeAttackMod(num(actor.sheet, 'size', 0), num(targetChar?.sheet ?? {}, 'size', 0));
      const rawScale = p.calledShot ? 0 : creatureScale;
      // Swat: a creature that has learned to deal with things smaller than
      // itself ignores up to 4 points of the Scale penalty — but only with
      // the attacks its own description names, which is why it is a flag on
      // the weapon row rather than on the creature.
      const swatted = action.swat === true && rawScale < 0 ? Math.min(4, -rawScale) : 0;
      const scaleMod = rawScale + swatted;
      if (scaleMod) {
        mod += scaleMod;
        tags.push(sizeAttackTag(num(actor.sheet, 'size', 0), num(targetChar?.sheet ?? {}, 'size', 0))!);
      }
      if (swatted) tags.push(`+${swatted} Swat`);
      // Called Shot: the Scale of the PART being aimed at, which the client
      // worked out from the defender's own Size once a target was picked —
      // a Huge creature's head is a bigger thing to hit than a person's.
      // Re-clamped here so a hand-typed modifier cannot invent one.
      if (p.calledShot) {
        const csPen = clampCalledShotPenalty(Number(p.calledShot.penalty) || 0);
        // A Called Shot pays a to-hit penalty for extra damage to a vital
        // spot. A skeleton has no vitals: the penalty still applies (the eye
        // socket is still a small target) but the bonus does not, which is
        // the book's way of saying stop aiming for its heart.
        const noVitals = !!targetChar && targetChar.system === 'swade' && isAbomination(targetChar.sheet);
        const csDmg = noVitals ? 0 : Math.max(0, Math.min(8, Math.floor(Number(p.calledShot.damageBonus) || 0)));
        const csLabel = String(p.calledShot.label || 'Called Shot').slice(0, 40);
        mod += csPen;
        dmgBonus += csDmg;
        tags.push(calledShotTag(csLabel, csPen)
          + (noVitals && Number(p.calledShot.damageBonus) > 0 ? ' (no vitals — no bonus damage)' : '')
          // Say where the creature's own Scale went. Silently dropping a +4
          // for a Large target reads as a bug to anyone who knows the number
          // should be there.
          + (creatureScale ? ` (in place of ${creatureScale > 0 ? '+' : '−'}${Math.abs(creatureScale)} for the creature's Scale)` : ''));
      }
      if (targetConditions.includes('stunned')) { mod += 4; dmgBonus += 4; tags.push('+4 The Drop'); }
      else if (targetConditions.includes('vulnerable') || targetConditions.includes('bound')) { mod += 2; tags.push('+2 Vulnerable'); }
      if (action.ranged && targetConditions.includes('prone')) { mod -= 2; tags.push('−2 vs Prone'); }
      // Smoke between the two of them, or over one of them. Not a wall: the
      // shot is allowed, it is just much harder — which is the book's answer
      // and the reason this lives here rather than in the vision system.
      const cloud = obscureBetween(map.zones, { q: src.q, r: src.r }, { q: tgt.q, r: tgt.r });
      if (cloud) { mod += cloud.penalty; tags.push(`${cloud.penalty} ${cloud.label}`); }
      // Chase: evasive driving cuts both ways, and a moving vehicle is a
      // poor firing platform unless its driver spent the turn steadying it.
      if (chaseCtx?.targetEvading) { mod += EVADE_MOD; tags.push('−2 target is Evading'); }
      if (chaseSelf.evading) { mod += EVADE_MOD; tags.push('−2 Evading'); }
      if (action.ranged && chaseSelf.unstable) { mod += UNSTABLE_PLATFORM_MOD; tags.push('−2 Unstable Platform'); }
      if (action.sweep?.penalty) { mod += action.sweep.penalty; tags.push(`−${-action.sweep.penalty} Sweep`); }
      // Calculating, last of all: it needs every penalty on the table — the
      // sheet's own Wounds and Distraction included — before it can say how
      // much of them to ignore.
      if (!edgeUsed(campaignId, actor.id, 'Calculating')) {
        const back = calculatingOffset(actor.sheet, actionCardRank(campaignId, actor.id), [...traitModWhy(actor.sheet), ...tags]);
        if (back > 0) { mod += back; tags.push(`+${back} Calculating`); edges.push('Calculating'); }
      }
  return { mod, tags, dmgBonus, wildAttack, spendSupport, edges, freeAction: !!offHand };
}

  /**
   * What would this shot be modified by, if it were taken right now?
   *
   * Asked while the player is hovering a target and has not committed to
   * anything. It runs the SAME modifier function the roll runs — a preview
   * that quotes a different number than the roll applies is a preview that
   * makes people distrust both — and touches nothing: no ammo, no aim spent,
   * no action counted, no Support cashed in.
   */
  socket.on(C2S.ATTACK_PREVIEW, safe(socket, (q: AttackPreviewPayload) => {
    const d = requireCampaign(socket);
    const reply = (out: Omit<AttackPreviewResultPayload, 'sourceTokenId' | 'targetTokenId' | 'actionId'>): void => {
      socket.emit(S2C.ATTACK_PREVIEW, {
        sourceTokenId: q.sourceTokenId, targetTokenId: q.targetTokenId, actionId: q.actionId, ...out,
      } satisfies AttackPreviewResultPayload);
    };
    const actor = characters.byId(q.characterId);
    if (!actor || actor.campaignId !== d.campaignId) return;
    if (d.role !== 'dm' && actor.ownerUserId !== d.userId) return;
    if (actor.system !== 'swade') return;   // only SWADE folds situation into flat modifiers
    const action = combatActions(actor).find((a) => a.id === q.actionId);
    if (!action || !action.attackExpr) return;
    const src = tokens.byId(q.sourceTokenId);
    const tgt = tokens.byId(q.targetTokenId);
    if (!src || !tgt || tgt.mapId !== src.mapId) return;
    const map = maps.byId(src.mapId);
    if (!map || map.campaignId !== d.campaignId) return;

    const feetPerHex = map.grid.feetPerHex > 0 ? map.grid.feetPerHex : 5;
    const rangeHexes = action.rangeFt <= 0 ? 0 : Math.max(1, Math.ceil(action.rangeFt / feetPerHex));
    const chaseCtx = chaseAttackContext(d.campaignId, src.id, tgt.id);
    const chaseSelf = chaseSelfContext(d.campaignId, src.id);
    const dist = chaseCtx
      ? Math.max(0, Math.round((chaseCtx.yards * 3) / feetPerHex))
      : hexDistance({ q: src.q, r: src.r }, { q: tgt.q, r: tgt.r });
    if (chaseCtx && !action.ranged && chaseCtx.gapCards > 0) {
      reply({ mod: 0, tags: [], blocked: `${chaseCtx.gapCards} Chase Card${chaseCtx.gapCards === 1 ? '' : 's'} away` });
      return;
    }
    // A big creature reaches from its bulk, not from the pip at its centre —
    // and is reached from its bulk in turn. The allowance already existed for
    // a big TARGET; a Huge attacker was still measured from the middle of its
    // own footprint, which is why a dinosaur could not bite something standing
    // against its ribs.
    const effectiveRange = rangeHexes + (tgt.size >= 3 ? 1 : 0) + (!action.ranged && src.size >= 3 ? 1 : 0);
    const swadeBands = action.ranged && rangeHexes > 1 && !action.hardRange;
    const effRof = Math.max(1, Math.min(action.rof ?? 1, Math.round(q.rof ?? (action.rof ?? 1))));
    const bandOpts = { aiming: q.adv === 'adv', thrown: action.thrown === true };
    const effDist = Math.max(0, dist - (tgt.size >= 3 ? 1 : 0));
    const reading = swadeBands ? swadeRangeBand(effDist, rangeHexes, bandOpts) : null;
    if (swadeBands && reading && !reading.reachable) {
      reply({ mod: 0, tags: [], blocked: reading.reason ?? 'Out of range' });
      return;
    }
    if (!swadeBands && action.ranged && dist > effectiveRange) {
      reply({ mod: 0, tags: [], blocked: 'Out of range' });
      return;
    }
    if (!action.ranged && dist > effectiveRange) {
      reply({ mod: 0, tags: [], blocked: 'Out of reach' });
      return;
    }

    const srcPx = hexToPixel({ q: src.q, r: src.r }, map.grid);
    const tgtPx = hexToPixel({ q: tgt.q, r: tgt.r }, map.grid);
    const sightSegs = sightSegments(map.walls, map.doors, srcPx);
    if (rayBlocked(srcPx, tgtPx, sightSegs)) {
      reply({ mod: 0, tags: [], blocked: 'No line of sight' });
      return;
    }
    const targetChar = tgt.characterId ? characters.byId(tgt.characterId) : undefined;
    let coverPenalty = sampleMapCover(map, srcPx, tgtPx, sightSegs, tgt);
    let coverGrade = coverGradeFor(coverPenalty);
    let coverSource: 'map' | 'sheet' | 'both' = 'map';
    if (targetChar) {
      const eff = effectiveCover(coverPenalty, targetChar.sheet);
      coverPenalty = eff.penalty;
      coverGrade = eff.grade;
      coverSource = eff.source;
    }
    // Read-only: an aim is CONSUMED by firing, never by considering it.
    const attackerConditions = conditionsOf(actor.sheet);
    const aimBonusActive = attackerConditions.includes('aiming')
      && aimStateFor(d.campaignId, actor.id) === 'ready' && action.ranged;

    const shot = swadeShotModifiers({
      campaignId: d.campaignId, action, p: { adv: q.adv ?? null }, actor, targetChar,
      attackerConditions, targetConditions: targetChar ? conditionsOf(targetChar.sheet) : [],
      src, tgt, map, tgtPx, reading, rangeBandMod: reading?.penalty ?? 0,
      coverPenalty, coverGrade, coverSource, aimBonusActive, effRof, chaseCtx, chaseSelf,
    });
    reply(shot.blocked
      ? { mod: 0, tags: [], blocked: shot.blocked }
      : { mod: shot.mod, tags: shot.tags });
  }, 'ATTACK_PREVIEW'));

  /** One Sweep: the single Fighting roll every target shares, and what it did
   *  to each of them. */
  interface SweepCtx {
    attack: ReturnType<typeof roll>;
    critFail: boolean;
    results: Array<{
      tgt: Token; total: number; tn: number; tnName: string; hit: boolean; raise: boolean; mod: number; tags: string[];
      /** Damage and everything after it, for this target at this total. */
      land: (total: number) => void;
    }>;
    edges: Set<string>;
    wildAttack: boolean;
    spendSupport: boolean;
  }

  /**
   * The Sweep Edge: one Fighting roll against everyone within Reach.
   *
   * Each target goes through the SAME resolution an ordinary attack does —
   * their own Parry, Gang Up, Size and Vulnerable, their own damage roll — with
   * two differences: the dice are shared, and the attack costs one action
   * however many people are standing there.
   */
  function resolveSweep(p: CombatActionPayload): void {
    const d = requireCampaign(socket);
    const actor = characters.byId(p.characterId);
    if (!actor || actor.campaignId !== d.campaignId) throw new Error('Unknown character.');
    if (d.role !== 'dm' && actor.ownerUserId !== d.userId) {
      emitError(socket, 'You can only act with your own character.');
      return;
    }
    const action = combatActions(actor).find((a) => a.id === p.actionId);
    if (!action?.sweep || !action.attackExpr) { emitError(socket, 'That action is no longer available.'); return; }
    // The gates that stop the actor rather than one target's attack. Asked
    // here so a Shaken sweeper is told once, not once per foe.
    const conds = conditionsOf(actor.sheet);
    const stop = ['incapacitated', 'stunned', 'shaken'].find((c) => conds.includes(c));
    if (stop) { emitError(socket, `${actor.name} is ${stop} and can't sweep.`); return; }
    if (recallingThisTurn(d.campaignId, actor.id)) {
      emitError(socket, `${actor.name} spent this turn recalling a weapon — attack again next turn.`);
      return;
    }
    const src = tokens.byId(p.sourceTokenId);
    const map = src ? maps.byId(src.mapId) : undefined;
    if (!src || !map || map.campaignId !== d.campaignId || src.characterId !== actor.id) {
      emitError(socket, 'Place this character on the map first.');
      return;
    }
    const srcPx = hexToPixel({ q: src.q, r: src.r }, map.grid);
    const segs = sightSegments(map.walls, map.doors, srcPx);
    const caught = sweepCaught(src, tokens.forMap(src.mapId), action.rangeFt, map.grid.feetPerHex)
      .filter((t) => !rayBlocked(srcPx, hexToPixel({ q: t.q, r: t.r }, map.grid), segs));
    const blocked = sweepBlocked(caught.length, sweptThisTurn(d.campaignId, actor.id));
    if (blocked) { emitError(socket, blocked); return; }

    const attack = roll(action.attackExpr);
    const ctx: SweepCtx = {
      attack, critFail: critFailFor(io, d.campaignId, actor, attack.dice),
      results: [], edges: new Set(), wildAttack: false, spendSupport: false,
    };
    for (const t of caught) {
      resolveCombatAction({ ...p, targetTokenId: t.id, calledShot: null, rof: undefined }, ctx);
    }
    if (ctx.results.length === 0) return;

    // Paid once, after the last target was measured, so no target's roll is
    // penalised for the swing that is hitting the one beside them.
    spendAction(d.campaignId, actor.id);
    noteEdgeTurn(d.campaignId, actor.id, (t) => {
      t.used.add('Sweep');
      for (const e of ctx.edges) t.used.add(e);
      t.swung.push({ index: action.index, ranged: false });
    });
    emitMoveBudget(io, d.campaignId, src.id);
    if (ctx.spendSupport) persistSheet(io, d.campaignId, characters.byId(actor.id) ?? actor, { supportBonus: 0 });
    if (ctx.wildAttack) applyConditionTo(io, d.campaignId, characters.byId(actor.id) ?? actor, 'vulnerable', 'Wild Attack');

    const anyHit = ctx.results.some((r) => r.hit);
    const weapon = action.label.replace(/^Sweep \((.*)\)$/, '$1');
    const sweepMsg = chat.add(d.campaignId, {
      userId: d.userId, fromName: d.username, fromCharacter: actor.name, characterId: actor.id, kind: 'roll',
      text: `${actor.name} sweeps ${ctx.results.length} targets with`,
      callout: { what: `Sweep — ${weapon}`, tone: 'attack' },
      actionName: weapon,
      outcomeNote: ctx.critFail
        ? 'MISS — a Critical Failure misses everyone'
        : ctx.results.map((r) => `${r.tgt.name}: ${r.hit ? 'HIT' : 'MISS'}${r.raise ? ' (raise!)' : ''} — ${r.total} vs ${r.tnName} ${r.tn}`).join('\n'),
      roll: {
        ...attack,
        modWhy: [...traitModWhy(actor.sheet), ...ctx.results.filter((r) => r.tags.length > 0).map((r) => `${r.tgt.name}: ${r.tags.join(', ')}`)],
        outcome: anyHit ? 'success' as const : 'failure' as const,
      },
      recipients: null,
    });
    io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg: sweepMsg });

    /** Damage for each of these in turn, spaced so the cards do not pile up. */
    const landAll = (hits: Array<{ land: () => void }>, delay: number): void => {
      hits.forEach((h, i) => setTimeout(h.land, delay + i * SWEEP_DAMAGE_GAP_MS));
    };
    // A Benny rerolls the one roll, so it is measured against everyone again:
    // whoever the first swing missed and the better one does not gets hit.
    recordBennyRoll(io, d.campaignId, characters.byId(actor.id) ?? actor, 'trait', action.attackExpr, attack.total,
      `their ${action.label} roll`, ctx.critFail, undefined, (total) => {
        const turned = ctx.results.filter((r) => !r.hit && total + r.mod >= r.tn);
        for (const r of turned) r.hit = true;
        landAll(turned.map((r) => ({ land: () => r.land(total + r.mod) })), 0);
      });
    noteBennyRollMessage(actor.id, 'trait', sweepMsg.id);
    emitBennyState(io, d.campaignId, characters.byId(actor.id) ?? actor);
    landAll(ctx.results.filter((r) => r.hit).map((r) => ({ land: () => r.land(r.total) })), diceSettleDelayMs(attack.dice));
  }

  socket.on(C2S.COMBAT_ACTION, safe(socket, (p: CombatActionPayload) => {
    if (!rollGate(socket)) return;
    if (String(p.actionId).startsWith('sweep:')) resolveSweep(p);
    else resolveCombatAction(p);
  }, 'COMBAT_ACTION'));

  function resolveCombatAction(p: CombatActionPayload, sweep?: SweepCtx): void {
    const d = requireCampaign(socket);
    const actorMaybe = characters.byId(p.characterId);
    if (!actorMaybe || actorMaybe.campaignId !== d.campaignId) throw new Error('Unknown character.');
    if (d.role !== 'dm' && actorMaybe.ownerUserId !== d.userId) {
      emitError(socket, 'You can only act with your own character.');
      return;
    }
    // Declared as a fully non-optional Character (rather than relying on the
    // guard's narrowing) because `resolveDamage` below is a closure that may
    // run inside a later setTimeout — narrowing from a guard doesn't survive
    // into a closure over a reassignable `let`.
    let actor: Character = actorMaybe;
    const action = combatActions(actor).find((a) => a.id === p.actionId);
    if (!action) { emitError(socket, 'That action is no longer available.'); return; }
    if (recallingThisTurn(d.campaignId, actor.id)) {
      emitError(socket, `${actor.name} spent this turn recalling a weapon — attack again next turn.`);
      return;
    }

    // SWADE: the shooter picks how many rounds this attack fires (1..RoF);
    // default is the weapon's full RoF. Drives Recoil, burst hits, and ammo.
    const effRof = actor.system === 'swade'
      ? Math.max(1, Math.min(action.rof ?? 1, Math.round(p.rof ?? (action.rof ?? 1))))
      : 1;

    // Weapons that track ammo (SWN's optional "Ammo left" column) can't fire empty.
    if (action.source === 'attack') {
      const atkRow = rows(actor.sheet, 'attacks')[action.index];
      // A weapon that isn't in hand isn't an option. Re-derived from the live
      // sheet rather than trusted from the payload, and checked here so a
      // macro can't reach past the greyed-out button in the action pane.
      if (actor.system === 'swade' && atkRow && swadeStowed(atkRow)) {
        emitError(socket, `${action.label} isn't in hand — tick Wielded on its card first.`);
        return;
      }
      // SWADE burst fire needs its full round count in the magazine — and
      // only a weapon WITH a magazine counts rounds at all. A tail sweep has
      // no ammunition, and a stray 0 in its Ammo Left box used to read as
      // empty and tell a dinosaur to reload.
      const swadeAmmo = actor.system === 'swade' && atkRow ? swadeAmmoLeft(atkRow) : -1;
      // A spear's stab needs the spear in hand, not a round: once it has been
      // thrown there is nothing left to stab with until it is picked back up.
      if (action.meleeMode === true && swadeAmmo === 0) {
        emitError(socket, `${str(atkRow ?? {}, 'name', 'That weapon')} has been thrown — get it back before stabbing with it.`);
        return;
      }
      if (swadeAmmo >= 0 && action.meleeMode !== true) {
        const need = AMMO_BY_ROF[Math.min(6, effRof)];
        if (swadeAmmo < need) {
          emitError(socket, `${action.label} needs ${need} round${need === 1 ? '' : 's'} at RoF ${effRof} — only ${swadeAmmo} left. Reload or fire slower.`);
          return;
        }
      }
      const otherAmmo = actor.system !== 'swade' && atkRow ? num(atkRow, 'ammo', -1) : -1;
      if (swadeAmmo === 0 || otherAmmo === 0) {
        emitError(socket, `${action.label} is out of ammo.`);
        return;
      }
    }

    const src = tokens.byId(p.sourceTokenId);
    const tgt = tokens.byId(p.targetTokenId);
    if (!src || !tgt) { emitError(socket, 'Pick a target on the map.'); return; }
    if (d.role !== 'dm' && src.characterId !== actor.id) { emitError(socket, 'That is not your token.'); return; }
    if (tgt.mapId !== src.mapId) { emitError(socket, 'Target is on a different map.'); return; }
    const map = maps.byId(src.mapId);
    if (!map || map.campaignId !== d.campaignId) throw new Error('Unknown map.');

    // Range: convert the action's feet to hexes for this map's scale.
    const feetPerHex = map.grid.feetPerHex > 0 ? map.grid.feetPerHex : 5;
    const rangeHexes = action.rangeFt <= 0 ? 0 : Math.max(1, Math.ceil(action.rangeFt / feetPerHex));
    // In a chase the TRACK is the distance. Both ends of the attack have to be
    // in it — a bystander shooting at a passing car is an ordinary shot — and
    // then the yards between their Chase Cards stand in for the map, which is
    // what lets a chase run over any scenery at any scale.
    const chaseCtx = chaseAttackContext(d.campaignId, src.id, tgt.id);
    const chaseSelf = chaseSelfContext(d.campaignId, src.id);
    const dist = chaseCtx
      ? Math.max(0, Math.round((chaseCtx.yards * 3) / feetPerHex))
      : hexDistance({ q: src.q, r: src.r }, { q: tgt.q, r: tgt.r });
    // Melee in a chase reaches exactly one card: your own. Everything else is
    // out of arm's reach however the tokens happen to be parked.
    if (chaseCtx && !action.ranged && chaseCtx.gapCards > 0) {
      emitError(socket, `${tgt.name} is ${chaseCtx.yards} yards up the chase — ${chaseCtx.gapCards} Chase Card${chaseCtx.gapCards === 1 ? '' : 's'} away. Close the gap first.`);
      return;
    }
    // A big creature reaches from its bulk, not from the pip at its centre —
    // and is reached from its bulk in turn. The allowance already existed for
    // a big TARGET; a Huge attacker was still measured from the middle of its
    // own footprint, which is why a dinosaur could not bite something standing
    // against its ribs.
    const effectiveRange = rangeHexes + (tgt.size >= 3 ? 1 : 0) + (!action.ranged && src.size >= 3 ? 1 : 0);
    // SWADE range bands: the listed range is Short; Medium (−2) reaches 2×
    // and Long (−4) reaches 4×. Other systems keep the hard single limit — and
    // so does anything flagged hardRange, whose listed reach IS its maximum.
    const swadeBands = actor.system === 'swade' && action.ranged && rangeHexes > 1 && !action.hardRange;

    // Wound-mending gear is aimed at the people who track Wounds. Checked here
    // and not only in the targeting ring, because the ring is the client's.
    if (action.wildCardOnly) {
      const tgtChar = tgt.characterId ? characters.byId(tgt.characterId) : undefined;
      if (!tgtChar || tgtChar.sheet.wildCard === false) {
        emitError(socket, `${tgt.name} is an Extra — ${action.label} only works on Wild Cards.`);
        return;
      }
    }
    // One shared band model (swadeRange.ts) so the shooter's on-screen ruler
    // and this penalty can never disagree. A big target is a hex easier to
    // reach, so measure against a slightly shortened distance.
    const bandOpts = { aiming: p.adv === 'adv', thrown: action.thrown === true };
    const effDist = Math.max(0, dist - (tgt.size >= 3 ? 1 : 0));
    const reading = swadeBands ? swadeRangeBand(effDist, rangeHexes, bandOpts) : null;
    if (swadeBands && reading && !reading.reachable) {
      emitError(socket, `${tgt.name} is out of range — ${dist} tiles (${dist * feetPerHex} ft). ${reading.reason ?? ''}`.trim());
      return;
    }
    if (!swadeBands && dist > effectiveRange) {
      emitError(socket, `${tgt.name} is out of range (${dist * feetPerHex} ft > ${action.rangeFt} ft).`);
      return;
    }
    const rangeBandMod = reading?.penalty ?? 0;
    // Line of sight: a wall or closed door blocks targeting entirely, the
    // same raycast FOV already uses — never trust the client's own guess.
    const srcPx = hexToPixel({ q: src.q, r: src.r }, map.grid);
    const tgtPx = hexToPixel({ q: tgt.q, r: tgt.r }, map.grid);
    const sightSegs = sightSegments(map.walls, map.doors, srcPx);
    if (rayBlocked(srcPx, tgtPx, sightSegs)) {
      emitError(socket, `${tgt.name} is out of sight (blocked by a wall or door).`);
      return;
    }
    // SWADE cover grades: the center is clear (checked above), so sample four
    // points around the target hex — each blocked edge deepens the penalty
    // (Light −2, Medium −4, Heavy −6).
    let coverPenalty = actor.system === 'swade' ? sampleMapCover(map, srcPx, tgtPx, sightSegs, tgt) : 0;

    const targetChar = tgt.characterId ? characters.byId(tgt.characterId) : undefined;
    // The map and the sheet can BOTH be right about cover, and neither
    // corrects the other: the map sees walls, the sheet knows about the bar
    // he is crouched behind. The target keeps whichever protects them more.
    let coverSource: 'map' | 'sheet' | 'both' = 'map';
    let coverGrade = coverGradeFor(coverPenalty);
    if (actor.system === 'swade' && targetChar) {
      const eff = effectiveCover(coverPenalty, targetChar.sheet);
      coverPenalty = eff.penalty;
      coverGrade = eff.grade;
      coverSource = eff.source;
    }

    // Conditions gate the action and shift advantage.
    const attackerConditions = conditionsOf(actor.sheet);
    if (conditionCombat(attackerConditions).incapacitated) {
      emitError(socket, `${actor.name} is incapacitated and can't act.`);
      return;
    }
    // Stunned (both 5e and SWADE) means no actions until it clears.
    if (attackerConditions.includes('stunned')) {
      emitError(socket, `${actor.name} is stunned and can't act.`);
      return;
    }
    // SWADE Shaken: free actions and movement only — no attacks or powers.
    if (actor.system === 'swade' && attackerConditions.includes('shaken')) {
      emitError(socket, `${actor.name} is Shaken — only free actions until they recover.`);
      return;
    }
    const targetConditions = targetChar ? conditionsOf(targetChar.sheet) : [];
    /**
     * Can this patient be mended at all, and by these hands?
     *
     * A Construct wants Repair, the Undead want magic, and past the Golden
     * Hour the body has already done what it is going to do. Worked out ONCE,
     * here, where the patient is known — because the roll's own card, the
     * mending itself and the line that reports it all have to agree, and they
     * did not: the wound-mending path returned early and never reached the
     * checks, so a Healing roll cheerfully mended a golem an hour late.
     */
    let healBlock: string | null = null;
    if (action.healsWounds && targetChar?.system === 'swade') {
      const arcaneHands = action.source === 'power' || action.source === 'spell';
      const woundedAt = num(targetChar.sheet, 'woundsAtSec', -1);
      healBlock = isConstruct(targetChar.sheet)
        ? 'a Construct is mended with Repair, not Healing'
        : !arcaneHands && isUndead(targetChar.sheet)
          ? 'the Undead are mended by magic, not medicine'
          : !arcaneHands && woundedAt >= 0 && campaigns.clockSeconds(d.campaignId) - woundedAt >= 3600
            ? 'the Golden Hour has passed — only magic or natural healing now'
            : null;
      // And there is no treating someone who is not hurt. Refused rather than
      // rolled, because rolling it would spend the potion on nothing.
      if (num(targetChar.sheet, 'wounds', 0) <= 0) {
        emitError(socket, `${tgt.name} has no Wounds to treat.`);
        return;
      }
    }
    // SWADE bonuses that carry into the damage roll (Wild Attack, Joker, The
    // Drop) accumulate here; wildAttack also marks the attacker Vulnerable.
    let dmgBonus = 0;
    let wildAttack = false;

    // SWADE Aim: a full previous turn spent drawing a bead pays out on the
    // FIRST action of this turn — a ranged attack collects the bonus; doing
    // anything else (or firing in the same turn the aim was taken) loses it.
    let aimBonusActive = false;
    if (actor.system === 'swade' && attackerConditions.includes('aiming')) {
      const st = aimStateFor(d.campaignId, actor.id);
      if (st === 'fresh') {
        breakAim(io, d.campaignId, actor, 'fires early — the aim is wasted.');
      } else if (action.ranged) {
        aimBonusActive = true;
        breakAim(io, d.campaignId, actor, null); // consumed — the +Aim tag tells the story
      } else {
        breakAim(io, d.campaignId, actor, 'acts — the aim is lost (the first action wasn’t a ranged shot).');
      }
      actor = characters.byId(actor.id) ?? actor;
    }

    // SWADE combat maneuvers replace the whole attack/damage pipeline.
    if (action.maneuver && actor.system === 'swade') {
      resolveSwadeManeuver(io, d, socket, action.maneuver, actor, targetChar, src, tgt, map);
      return;
    }

    // Casting a spell spends a slot (leveled) and sets concentration on the
    // caster before resolving the effect.
    const undo: UndoEntry[] = [];
    if (action.source === 'spell') {
      const actorPatch: SheetData = {};
      if (action.slotLevel) {
        // Upcast: spend the lowest available slot AT OR ABOVE the spell's own
        // level, not just an exact-level slot -- a 3rd-level spell can still
        // be cast off a 4th/5th-level slot once 3rd-level slots run dry.
        const castLevel = bestCastLevel(actor.sheet, action.slotLevel);
        if (castLevel === null) {
          emitError(socket, `No level-${action.slotLevel}+ spell slot available.`);
          return;
        }
        actorPatch[`slotsUsed${castLevel}`] = num(actor.sheet, `slotsUsed${castLevel}`, 0) + 1;
        undo.push({ t: 'slot', characterId: actor.id, level: castLevel });
      }
      if (action.concentration && action.spellName) {
        undo.push({ t: 'field', characterId: actor.id, key: 'concentration', value: actor.sheet.concentration ?? '' });
        // Starting new concentration ends the old spell -- including any
        // conditions it was maintaining on its targets.
        actor = clearConcentrationEffects(io, d.campaignId, actor);
        actorPatch.concentration = action.spellName;
      }
      if (Object.keys(actorPatch).length > 0) actor = persistSheet(io, d.campaignId, actor, actorPatch);
    }

    // Activating a SWN psychic power commits Effort up front and rolls the
    // discipline's activation check (see activatePsychicPower). SWADE powers
    // instead spend Power Points, like a spell slot.
    if (action.source === 'power' && action.disciplineId) {
      const result = activatePsychicPower(io, d.campaignId, d, socket, actor, action.effortCost ?? 1, action.disciplineId ?? '', action.label);
      if (!result) return;
      actor = result.actor;
      undo.push(result.undo);
    } else if (action.source === 'power' && actor.system === 'swade') {
      // Roll to activate BEFORE anything else happens. A failure ends the
      // action here, having cost the one Power Point the book charges for it.
      const act = activatePower(io, d.campaignId, d.userId, d.username, socket, actor, action, undo);
      if (!act) return;
      actor = startPowerDuration(io, d.campaignId, act.actor, action, undo);
    } else if (action.source === 'power' && action.ppCost) {
      const pp = num(actor.sheet, 'pp', 0);
      if (pp < action.ppCost) {
        emitError(socket, `Not enough Power Points (${pp} left, ${action.label} costs ${action.ppCost}).`);
        return;
      }
      undo.push({ t: 'field', characterId: actor.id, key: 'pp', value: pp });
      actor = persistSheet(io, d.campaignId, actor, { pp: pp - action.ppCost });
    }

    // To-hit (weapons/spell attacks). Nat 20 always hits, nat 1 always misses;
    // otherwise compare to the target's AC. Every attack roll -- to-hit or
    // save -- posts its own chat card immediately, and (on a hit, or a save
    // that doesn't fully negate) the damage roll follows as a separate card
    // only once that first roll's own dice animation has had time to settle.
    let hit = true;
    let crit = false;
    let raise = false;
    let saveScale = 1;
    let attackBreakdown: ReturnType<typeof roll> | null = null;
    let attackCritFail = false;
    /** The number the attack roll was measured against, and its name — kept
     *  out here so the Benny record can say what a reroll has to beat. */
    let attackTn = 0;
    let attackTnName = 'TN';
    let attackExpr = '';
    /** This target's own situational modifiers, for a Sweep's shared card. */
    let attackTags: string[] = [];
    let attackMod = 0;
    /** How many of a burst's shots landed, and how many landed well. One each
     *  for an ordinary single attack. */
    let burstHits = 1;
    let burstRaises = 0;
    let hitLabel = '';
    // The attack card shows this under the dice instead of in its headline.
    let attackOutcome = '';
    let deferredSave: { total: number; threshold: number; label: string; passed: boolean; expr?: string; crit?: boolean } | null = null;
    if (action.saveId && action.effect === 'damage') {
      // Monster stat-block attacks (breath weapons, etc.) bake in a fixed DC
      // rather than deriving one from the actor's spellcasting stat.
      const casterDc = action.fixedDc || Math.round(Number(systemFor(actor.system).derive(actor.sheet).spellDc)) || 10;
      const sc = targetChar
        ? systemFor(targetChar.system).saveCheck(targetChar.sheet, action.saveId, casterDc)
        : { expr: '1d20', threshold: casterDc, label: `${action.saveId.toUpperCase()} save` };
      if (targetChar) withSaveMod(sc, action.saveMod);
      attackBreakdown = roll(sc.expr);
      const passed = attackBreakdown.total >= sc.threshold && !swadeRollFailed(targetChar, attackBreakdown.dice);
      // SWADE is all or nothing: a successful Evasion or resisted effect takes
      // NO damage. Half-damage saves are a d20 idea and this engine used to
      // apply the default to every SWADE attack that forced a roll.
      const negates = action.onSave === 'negate' || actor.system === 'swade';
      saveScale = passed ? (negates ? 0 : 0.5) : 1;
      // 5e's threshold is always the caster's DC; SWN's is target-number based
      // (ignores the caster's DC entirely) — showing sc.threshold is correct
      // for both instead of hard-coding "vs DC" around the 5e-only casterDc.
      deferredSave = {
        total: attackBreakdown.total, threshold: sc.threshold, label: sc.label, passed,
        expr: sc.expr, crit: swadeRollFailed(targetChar, attackBreakdown.dice),
      };
    } else if (action.attackExpr) {
      // Net advantage folds the roller's choice with attacker/target
      // conditions. On 1d20 systems that becomes advantage/disadvantage
      // dice; on SWADE trait rolls it becomes the book's flat ±2 (Vulnerable
      // grants +2 to hit its bearer, Distracted takes −2 on its own rolls).
      const isD20 = action.attackExpr.toLowerCase().startsWith('1d20');
      /** Everything the situation adds to a SWADE trait roll, kept for the
       *  burst below — which rolls its own dice and has to apply it itself. */
      let swadeMod = 0;
      const netAdv = attackAdvantage(p.adv ?? null, attackerConditions, targetConditions, action.ranged);
      let expr = action.attackExpr;
      let advTag = '';
      if (isD20) {
        expr = applyAdv(expr, netAdv);
        advTag = netAdv === 'adv' ? ' [adv]' : netAdv === 'dis' ? ' [dis]' : '';
      } else if (actor.system === 'swade') {
        // SWADE folds situation into flat modifiers, not adv/dis dice. The
        // attacker's own Distracted −2 is already baked into the trait
        // expression, so only positional and target-side effects apply here.
        const shot = swadeShotModifiers({
          campaignId: d.campaignId, action, p, actor, targetChar, attackerConditions, targetConditions,
          src, tgt, map, tgtPx, reading, rangeBandMod, coverPenalty, coverGrade, coverSource,
          aimBonusActive, effRof, chaseCtx, chaseSelf,
        });
        if (shot.blocked) { emitError(socket, shot.blocked); return; }
        // Past the last thing that can call this shot off, so it costs an
        // action now. Deliberately here and not inside the modifier maths
        // above, which the hover preview shares and must leave no trace.
        // A Sweep pays for itself once, when everyone has been measured.
        if (sweep) {
          for (const e of shot.edges) sweep.edges.add(e);
          if (shot.wildAttack) sweep.wildAttack = true;
          if (shot.spendSupport > 0) sweep.spendSupport = true;
        } else {
          // An off-hand attack given away by an Edge is not an action, but it
          // is still acting: the walk that led here is spent either way.
          if (shot.freeAction) commitMovementForCharacter(d.campaignId, actor.id);
          else spendAction(d.campaignId, actor.id);
          noteEdgeTurn(d.campaignId, actor.id, (t) => {
            for (const e of shot.edges) t.used.add(e);
            if (action.source === 'attack' && !action.healsWounds) t.swung.push({ index: action.index, ranged: action.ranged });
          });
        }
        const mod = shot.mod;
        const tags = shot.tags;
        dmgBonus += shot.dmgBonus;
        if (shot.wildAttack && !sweep) wildAttack = true;
        // The turn coach counts actions off this, so it has to hear about one
        // the moment it is spent rather than at the next move.
        if (!sweep) emitMoveBudget(io, d.campaignId, src.id);
        if (shot.spendSupport > 0 && !sweep) actor = persistSheet(io, d.campaignId, actor, { supportBonus: 0 });
        if (mod) expr = mod > 0 ? `${expr}+${mod}` : `${expr}${mod}`;
        swadeMod = mod;
        if (tags.length) advTag = ` [${tags.join(', ')}]`;
      } else if (netAdv) {
        expr = `${expr}${netAdv === 'adv' ? '+2' : '-2'}`;
        advTag = netAdv === 'adv' ? ' [+2]' : ' [−2]';
      }
      // A burst is one roll per shot. The trait die and whether there is a
      // Wild Die both come from the expression the sheet already built, so
      // nothing here has to guess at the shooter's skill a second time.
      const traitSides = Number(/1d(\d+)!/.exec(action.attackExpr)?.[1] ?? 0);
      const burst = actor.system === 'swade' && effRof >= 2 && traitSides > 0
        ? rollBurst(traitSides, action.attackExpr.startsWith('best('), swadeMod, effRof)
        : null;
      attackBreakdown = sweep ? { ...sweep.attack, total: sweep.attack.total + swadeMod }
        : burst ? burst.breakdown : roll(expr);
      if (sweep) {
        attackCritFail = sweep.critFail;
        attackTags = advTag.replace(/^\s*\[/, '').replace(/\]\s*$/, '').split(', ').filter(Boolean);
        attackMod = swadeMod;
      } else if (actor.system === 'swade') {
        // Decided once, here: the Benny menu must know whether this roll is
        // rerollable at all, and a Critical Failure never is. A burst is
        // judged by proportion instead of by snake eyes — a handful of dice
        // shows a 1 nearly every time (see swadeBurstCritFail).
        attackCritFail = burst
          ? swadeBurstCritFail(burst.naturalFaces)
          : critFailFor(io, d.campaignId, actor, attackBreakdown.dice);
        if (burst && attackCritFail) {
          postStatusLine(io, d.campaignId, `💀 ${actor.name}'s burst goes badly wrong — a Critical Failure.`);
        }
        // Recorded again below, once `ac` and `hit` are known — this early
        // call is what the Benny menu reads to know a reroll is possible at
        // all, and a Critical Failure is what tells it to refuse.
        recordBennyRoll(io, d.campaignId, actor, 'trait', expr, attackBreakdown.total, `their ${action.label} roll`, attackCritFail);
        // Itemize every flat modifier for the chat tooltip: sheet-borne
        // penalties plus the situational tags computed above.
        attackBreakdown.modWhy = [
          ...traitModWhy(actor.sheet),
          ...advTag.replace(/^\s*\[/, '').replace(/\]\s*$/, '').split(', ').filter(Boolean),
        ];
      }
      // A Wild Attack leaves you open whether it lands or not.
      if (wildAttack) {
        applyConditionTo(io, d.campaignId, characters.byId(actor.id) ?? actor, 'vulnerable', 'Wild Attack');
        actor = characters.byId(actor.id) ?? actor;
      }
      const d20s = attackBreakdown.dice.filter((x) => x.sides === 20 && x.kept);
      // Champion Improved Critical lowers the crit threshold (19, or 18 at 15).
      const critAt = critRange(actor.sheet);
      crit = d20s.some((x) => x.value >= critAt && x.value !== 1);
      const nat1 = d20s.some((x) => x.value === 1);
      // Prefer the derived AC (folds in toggles like Dual Wielder's +1) over
      // the raw sheet field, which stays the DM/player's manually-typed base.
      // SWADE: melee attacks (and powers with a fixed TN) work as before —
      // but by the book a RANGED attack beats a flat TN 4 (range/cover/etc.
      // already applied as penalties above), NOT the target's Parry. The one
      // exception is a point-blank shot at a foe within melee reach, which
      // faces Parry like a melee swing. A raise is still beating the number
      // by 4+.
      const swadeRangedTn = actor.system === 'swade' && action.ranged && action.fixedTn == null && dist > 1;
      // A machine has no Fighting of its own, so its Parry is 2 + half the die
      // its driver manoeuvres with. Without this a vehicle had no target
      // number at all and every swing at one landed automatically.
      const vehicleTn = targetChar && targetChar.system === 'swade' && isVehicle(targetChar.sheet)
        ? vehicleParryOf(tgt, targetChar) : null;
      const ac = action.fixedTn
        ?? (swadeRangedTn ? 4
          : vehicleTn
          ?? (targetChar ? Number(systemFor(targetChar.system).derive(targetChar.sheet).ac) || num(targetChar.sheet, 'ac', 0) : 0));
      // Snake eyes ends it, whatever the total says. A Critical Failure is a
      // failed roll by definition — the modifiers that carried a 1 and a 1 up
      // to 5 are exactly what it is immune to — and this used to let a big
      // enough target bonus turn the worst roll in the game into a hit.
      if (burst && ac > 0) {
        // Every shot is its own attack: count the ones that landed, and the
        // ones that landed well.
        burstHits = attackCritFail ? 0 : burst.totals.filter((t) => t >= ac).length;
        burstRaises = attackCritFail ? 0 : burst.totals.filter((t) => t >= ac + 4).length;
      }
      hit = attackCritFail ? false
        : burst && ac > 0 ? burstHits > 0
          : nat1 ? false : crit ? true : ac > 0 ? attackBreakdown.total >= ac : true;
      raise = burst ? burstRaises > 0
        : hit && actor.system === 'swade' && ac > 0 && attackBreakdown.total >= ac + 4;
      // Say WHY it landed or didn't. A bare HIT/MISS makes the engine look
      // arbitrary — especially in SWADE, where a weapon beats Parry but a
      // power beats a flat TN, and the two numbers look nothing alike.
      const targetSystem = targetChar?.system ?? actor.system;
      const acName = action.fixedTn ? 'TN' : swadeRangedTn ? 'TN' : targetSystem === 'swade' ? 'Parry' : 'AC';
      attackTn = ac;
      attackTnName = acName;
      attackExpr = expr;
      const why = attackCritFail ? 'a Critical Failure fails outright, whatever the total'
        : nat1 ? 'natural 1 always misses'
          : crit ? `natural ${critAt}+ always hits`
            : ac > 0 ? `vs ${acName} ${ac}`
              : 'no target number to beat';
      const burstTally = burst
        ? `${burstHits} of ${effRof} shot${effRof === 1 ? '' : 's'} on target`
          + (burstRaises > 0 ? `, ${burstRaises} with a raise` : '')
        : '';
      const landed = action.healsWounds
        ? (healBlock ? `no Wounds mended — ${healBlock}`
          : hit ? (raise ? 'SUCCESS with a RAISE — mends 2 Wounds' : 'SUCCESS — mends 1 Wound') : 'FAILED — no Wounds mended')
        : burst ? `${hit ? 'HIT' : 'MISS'} — ${burstTally}`
          : `${hit ? 'HIT' : 'MISS'}${crit ? ' (crit!)' : ''}${raise ? ' (raise!)' : ''}`;
      attackOutcome = `${landed} — ${why}${raise ? `, beat it by ${attackBreakdown.total - ac}` : ''}`;
      hitLabel = ` — attack ${attackBreakdown.total}${advTag} · ${attackOutcome}`;
    }

    // Consume a used item (decrement the actor's inventory row) and/or ammo
    // on an attack that tracks it. Runs whether the attack hits or misses --
    // a missed shot still spends the arrow -- so a miss (which now skips
    // resolveDamage entirely, see below) calls this directly instead.
    const consumeAmmoAndItem = (): void => {
      if (action.consumesItem && action.source === 'item') {
        const fresh = characters.byId(actor.id) ?? actor;
        const inv = Array.isArray(fresh.sheet.inventory) ? [...(fresh.sheet.inventory as SheetData[])] : [];
        const row = inv[action.index];
        if (row) {
          inv[action.index] = { ...row, qty: Math.max(0, num(row, 'qty', 1) - 1) };
          const sheet = { ...fresh.sheet, inventory: inv };
          characters.update(actor.id, undefined, sheet);
          const updatedActor = characters.byId(actor.id)!;
          io.to(dmRoom(d.campaignId)).emit(S2C.CHARACTER_UPSERTED, { character: updatedActor });
          if (updatedActor.ownerUserId) io.to(userRoom(updatedActor.ownerUserId)).emit(S2C.CHARACTER_UPSERTED, { character: updatedActor });
          undo.push({ t: 'item', characterId: actor.id, index: action.index });
        }
      }

      // A spear stabbed rather than thrown stays in hand: no throw spent.
      if (action.source === 'attack' && action.meleeMode !== true) {
        const fresh = characters.byId(actor.id) ?? actor;
        const atks = Array.isArray(fresh.sheet.attacks) ? [...(fresh.sheet.attacks as SheetData[])] : [];
        const row = atks[action.index];
        const ammo = row ? num(row, 'ammo', -1) : -1;
        if (row && ammo > 0) {
          const before = atks.map((r) => ({ ...r }));
          const spend = actor.system === 'swade' ? AMMO_BY_ROF[Math.min(6, effRof)] : 1;
          atks[action.index] = { ...row, ammo: Math.max(0, ammo - spend) };
          const sheet = { ...fresh.sheet, attacks: atks };
          characters.update(actor.id, undefined, sheet);
          const updatedActor = characters.byId(actor.id)!;
          io.to(dmRoom(d.campaignId)).emit(S2C.CHARACTER_UPSERTED, { character: updatedActor });
          if (updatedActor.ownerUserId) io.to(userRoom(updatedActor.ownerUserId)).emit(S2C.CHARACTER_UPSERTED, { character: updatedActor });
          undo.push({ t: 'field', characterId: actor.id, key: 'attacks', value: before });
        }
      }
    };

    // Status-condition rider: inflicted on the target character (bare tokens
    // have no sheet to carry a condition) once the causal roll has settled.
    // Save-based spells apply it on a FAILED save; to-hit attacks on a hit
    // (optionally gated by the rider's own save, e.g. ghoul claws' DC 10
    // CON); roll-less spells (Invisibility) apply it unconditionally.
    const conditionId = targetChar ? action.appliesCondition : undefined;
    const applyCondition = (): void => {
      if (!conditionId || !targetChar) return;
      const fresh = characters.byId(targetChar.id);
      if (!fresh) return;
      // Immunity stops the Stun as well as the damage: a creature born in
      // fire is not knocked senseless by a fireball either. Only Stun — an
      // immunity says nothing about being tangled in a net that happens to
      // be on fire.
      if (conditionId === 'stunned' && isImmuneTo(fresh, action.damageType)) {
        postStatusLine(io, d.campaignId, `${fresh.name} is immune to ${action.damageType} — no Stun.`);
        return;
      }
      const casterAfter = applyConditionTo(
        io, d.campaignId, fresh, conditionId, action.spellName ?? action.label,
        action.concentration ? (characters.byId(actor.id) ?? actor) : undefined,
      );
      if (casterAfter) actor = casterAfter;
    };
    const scheduleRiderSave = (delayMs: number): void => {
      if (!conditionId || !targetChar || !action.conditionSaveId || !action.conditionDc) return;
      setTimeout(() => {
        const fresh = characters.byId(targetChar.id);
        if (!fresh) return;
        const sc = systemFor(fresh.system).saveCheck(fresh.sheet, action.conditionSaveId!, action.conditionDc!);
        const br = roll(sc.expr);
        const passed = br.total >= sc.threshold && !swadeRollFailed(fresh, br.dice);
        const msg = chat.add(d.campaignId, {
          userId: d.userId, fromName: d.username, fromCharacter: actor.name, kind: 'roll',
          text: fresh.system === 'swade'
            ? `${resistHeading(tgt.name, actor.name, action.label)} — ${sc.label}: ${br.total} vs TN ${sc.threshold}\n`
              + resistVerdict({ passed, condition: conditionId })
            : `${tgt.name} — ${sc.label} vs ${action.label}: ${passed ? 'Success' : 'Failure'} (DC ${sc.threshold})`,
          callout: {
            who: tgt.name, byUserId: fresh.ownerUserId ?? null, tone: 'save',
            what: `resisting ${action.label} — ${sc.label}`,
          },
          // The rider save is the TARGET's roll — their stats, not the caster's.
          characterId: fresh.id, statsUserId: fresh.ownerUserId,
          roll: { ...br, outcome: passed ? 'success' as const : 'failure' as const }, recipients: null,
        });
        io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
        if (!passed && fresh.system === 'swade' && conditionId) {
          recordResistRoll(io, d.campaignId, fresh, {
            expr: sc.expr, total: br.total, tn: sc.threshold, label: `their resist against ${action.label}`,
            source: `${actor.name}\u2019s ${action.label}`, msgId: msg.id, critFail: swadeRollFailed(fresh, br.dice),
            settleMs: diceSettleDelayMs(br.dice) + 1500, conditions: [conditionId],
          });
        }
        if (!passed) setTimeout(applyCondition, diceSettleDelayMs(br.dice));
      }, delayMs);
    };

    // Damage/heal resolution + chat post, run either immediately (plain
    // attacks/heals with no roll of their own) or after the attack/save
    // card's dice have settled.
    const resolveDamage = (): void => {
      // A SWADE heal has no amount to roll — the Healing roll already posted
      // above IS the whole resolution, and its margin decides the Wounds. So
      // apply the mending and stop: rolling the item's vestigial dice here
      // produced a second card showing a number that was then thrown away.
      if (action.healsWounds) {
        const mended = healBlock ? 0 : swadeWoundsHealed(hit, raise);
        consumeAmmoAndItem();
        if (mended > 0 && targetChar) {
          const targetId = targetChar.id;
          undo.push({ t: 'hp', characterId: targetId, delta: mended });
          // resolveDamage is ALREADY called once the Healing roll's dice have
          // settled — waiting a second settle here just left the patient
          // bleeding for another beat.
          const fresh = characters.byId(targetId);
          // The note names what the mend actually did to them — the new Wound
          // count, and whether it brought them back out of Shaken or off the
          // floor. That is the part the table needs and the dice card cannot
          // know, since it is rolled before anyone is patched up.
          const wasDown = !!fresh && conditionsOf(fresh.sheet).includes('incapacitated');
          const healed = fresh ? applySwadeWoundHeal(io, d.campaignId, fresh, mended) : null;
          const upAgain = wasDown && !!healed && !conditionsOf(healed.character.sheet).includes('incapacitated');
          floatHp(io, d.campaignId, src.mapId, tgt.id, mended, 'heal');
          postStatusLine(
            io, d.campaignId,
            `🩹 ${actor.name} treats ${tgt.name}${healed?.note ?? ` — heals ${mended} Wound${mended === 1 ? '' : 's'}`}`
            + (upAgain ? ', and is back on their feet' : ''),
          );
        } else {
          postStatusLine(io, d.campaignId, `🩹 ${actor.name} treats ${tgt.name} — no Wounds mended${healBlock ? `: ${healBlock}` : ''}`);
        }
        return;
      }

      // A crit doubles the dice. Resistance/vulnerability/immunity from the
      // target's sheet then scales the total. A SWADE raise (beating TN 4 by
      // 4+) adds a bonus d6 that aces, per the book.
      // The raise's bonus d6 is rolled separately from the base damage so its
      // dice can be tagged — otherwise it just shows up as a mystery third die
      // in the breakdown with nothing marking it as earned.
      const rollDamage = (): RollBreakdown => {
        // Automatic fire: every round that hit does its own damage, and every
        // one that hit WELL brings its own raise die with it.
        const hits = Math.max(1, burstHits);
        const core = hits > 1 ? Array(hits).fill(`(${action.amountExpr})`).join('+') : action.amountExpr;
        const baseExpr = dmgBonus > 0 ? `${core}+${dmgBonus}` : core;
        if (crit) return roll(critDamageExpr(baseExpr));
        const base = roll(baseExpr);
        if (!raise) return base;
        const raises = Math.max(1, burstRaises);
        return withRaiseDie(base, roll(raises > 1 ? `${raises}d6!` : '1d6!'));
      };
      let amountRoll = rollDamage();
      // Dead Shot / Mighty Blow: holding a Joker, the first attack of the turn
      // to land does double damage. Claimed here, where a hit is a hit, and
      // carried into afterDefenses so a Benny reroll of it is doubled too.
      const jokerEdge = actor.system === 'swade' && hit && action.source === 'attack' && action.effect === 'damage'
        && actionCardRank(d.campaignId, actor.id) === 15 ? jokerDoubleEdge(actor.sheet, action.ranged) : null;
      const doubled = !!jokerEdge && !edgeUsed(d.campaignId, actor.id, jokerEdge);
      if (doubled) noteEdgeTurn(d.campaignId, actor.id, (t) => t.used.add(jokerEdge));
      // Savage Attacker: once per round, reroll a melee hit's damage and keep
      // the higher total (auto-applied — no reason to ever decline it).
      if (hit && action.source === 'attack' && !action.ranged && hasSavageAttacker(actor.sheet)) {
        const used = num(actor.sheet, 'res_savageAttacker', 0);
        if (used < 1) {
          const reroll = rollDamage();
          if (reroll.total > amountRoll.total) amountRoll = reroll;
          undo.push({ t: 'field', characterId: actor.id, key: 'res_savageAttacker', value: used });
          actor = persistSheet(io, d.campaignId, actor, { res_savageAttacker: used + 1 });
        }
      }
      /** The rolled total once cover, save scaling, Heavy Armor and the
       *  target's resistances have had their say. A function so a Benny
       *  reroll of this damage is measured exactly the same way. */
      const afterDefenses = (rolled: number): { magnitude: number; resistTag: string } => {
        let magnitude = Math.max(0, rolled) * (doubled ? 2 : 1);
        let resistTag = '';
        // Cover Armor Bonus: the obstacle that made the shot harder also
        // absorbs part of what gets through (+2 armor per cover grade). SAID
        // on the card: silently it turned a roll that equalled Toughness into
        // "no effect" with nothing on screen to explain it.
        if (actor.system === 'swade' && coverPenalty < 0 && hit) {
          magnitude = Math.max(0, magnitude + coverPenalty);
          resistTag += ` (cover armor ${coverPenalty})`;
        }
        // Save-based spells scale the rolled damage (half / none on a save).
        if (action.effect === 'damage' && saveScale !== 1) magnitude = Math.floor(magnitude * saveScale);
        // Heavy Armor: an ordinary weapon does not scratch a Gargantuan hull —
        // not less damage, none. The fight has to be won with a Heavy Weapon or
        // some other way entirely, and saying so plainly is the point: a player
        // who sees "0 — cutlass can't hurt Heavy Armor" goes looking for the
        // cannon, where a small number just reads as bad luck.
        if (action.effect === 'damage' && hit && targetChar && targetChar.system === 'swade'
          && hasHeavyArmor({ size: num(targetChar.sheet, 'size', 0), flag: targetChar.sheet.heavyArmor })
          && action.heavy !== true) {
          magnitude = 0;
          resistTag = ' (Heavy Armor — needs a Heavy Weapon)';
        }
        if (action.effect === 'damage' && hit && targetChar && magnitude > 0) {
          const defended = applyDamageDefenses(targetChar.system, targetChar.sheet, action.damageType, magnitude);
          if (defended.label) {
            magnitude = defended.amount;
            resistTag = ` (${defended.label})`;
          }
          // A shield's ranged bonus and the weapon's AP are no longer taken off
          // the DAMAGE here: they move the Toughness the damage is measured
          // against (swadeEffectiveToughness, below), so the card can show the
          // arithmetic — "7 vs. Toughness 9 (+2 shield vs ranged, −AP 2 = 7)"
          // — and a roll that equals the number on the sheet reads as the
          // Shaken it is.
        }
        return { magnitude, resistTag: doubled ? ` (${jokerEdge} — Joker, double damage)${resistTag}` : resistTag };
      };
      /** What this blow did to a SWADE target once it landed — filled in by
       *  applyToTarget, read by a Benny reroll of the damage so a better total
       *  can replace the first one's effects instead of stacking on them. */
      const landed: { done: boolean; effects?: ResistEffects } = { done: false };
      const swadeTargetId = action.effect === 'damage' && hit && targetChar?.system === 'swade' ? targetChar.id : null;
      /**
       * A better damage reroll, landed for real. Takes off what the first
       * total did (its Shaken, its Wounds) and applies the new total from
       * there, so the target ends up where the better roll would have put
       * them in the first place. Measuring a difference, not restoring a
       * snapshot, so nothing that happened to them since is undone.
       */
      const landBetterDamage = (rolled: number, tries = 0): void => {
        if (!swadeTargetId) return;
        // The first total hasn't reached the target yet (its dice are still
        // settling). Wait for it rather than landing both.
        if (!landed.done) {
          if (tries < 40) setTimeout(() => landBetterDamage(rolled, tries + 1), 250);
          return;
        }
        const fresh = characters.byId(swadeTargetId);
        if (!fresh) return;
        // This same blow already put them down: a bigger number can't drop
        // them any further, and redoing it would replay the Incapacitation.
        if (landed.effects?.conditions.includes('incapacitated') && conditionsOf(fresh.sheet).includes('incapacitated')) return;
        const { magnitude: m } = afterDefenses(rolled);
        if (landed.effects) reverseResistEffects(io, d.campaignId, fresh, landed.effects);
        const base = characters.byId(swadeTargetId) ?? fresh;
        const before = effectSnap(base);
        if (m > 0) {
          applyHpDelta(io, d.campaignId, base, -m, action.spellName ?? action.label, actor.name, action.damageType,
            { ranged: !!action.ranged, ap: action.ap ?? 0 });
        }
        const after = characters.byId(swadeTargetId) ?? base;
        landed.effects = damageEffects(before, effectSnap(after));
        const verdict = swadeHitText(base, after) ?? 'No effect';
        floatHp(io, d.campaignId, src.mapId, tgt.id, -m, impactKind, action.damageType, verdict);
        postStatusLine(io, d.campaignId, `🪙 ${actor.name}'s rerolled ${action.label} damage on ${tgt.name}: ${verdict.replace(/!$/, '')}.`);
      };
      if (actor.system === 'swade' && hit) {
        // Damage is measured against Toughness, so that is the number the
        // reroll's card should name — "9 vs Toughness 8", not "9 vs the 7 you
        // rolled before", which tells nobody whether it hurt.
        const tough = targetChar?.system === 'swade'
          ? swadeEffectiveToughness(targetChar.sheet, { ranged: !!action.ranged, ap: action.ap ?? 0 }).toughness : 0;
        recordBennyRoll(
          io, d.campaignId, actor, 'damage', action.amountExpr, amountRoll.total, `their ${action.label} damage`,
          false,
          // Doubled damage has to roll half the Toughness to tell.
          tough > 0 ? { tn: doubled ? Math.ceil(tough / 2) : tough, tnName: doubled ? 'half Toughness' : 'Toughness', hit: amountRoll.total * (doubled ? 2 : 1) >= tough } : undefined,
          swadeTargetId ? (total) => landBetterDamage(total) : undefined,
        );
      }
      let { magnitude, resistTag } = afterDefenses(amountRoll.total);
      // Wound-mending never reaches here — it is the whole of its own branch
      // at the top of resolveDamage, where the Healing roll's margin decides
      // the outcome and `healBlock` decides whether it counts. What is left
      // for this path is healing that really does roll an amount: an area
      // power, and every system that heals in points.
      const applied = action.effect === 'heal' ? magnitude : (hit ? magnitude : 0);
      const delta = action.effect === 'heal' ? applied : -applied;
      const impactKind: ImpactKind = action.effect === 'heal' ? 'heal' : action.aoe ? 'aoe' : action.ranged ? 'ranged' : 'melee';

      // Work out the outcome now, for the chat card's text — but don't touch
      // the target's HP yet. That (and the impact animation over their token)
      // is deferred to fire only once this roll's own dice have visibly
      // settled, so the token never reacts before the player sees why.
      // The card is built as rows rather than one run-on sentence (see the
      // text assembly below), so what the target's state was and what it
      // became are collected separately instead of concatenated here.
      /** What the roll was measured against — " (Toughness 5)". */
      let defenseTag = '';
      /** The verdict line, when the system has one distinct from the amount
       *  rolled. SWADE does — a hit is Shaken or Wounds, not points. */
      let verdictRow = '';
      /** Where the target stands afterwards: "INCAPACITATED", "Kira 12/20". */
      let statusRow = '';
      let applyToTarget: (() => void) | null = null;
      /** Venom only travels on a hit that at least Shakes — see resolvePoison. */
      let poisonLands = false;
      if (applied !== 0) {
        if (targetChar) {
          if (targetChar.system === 'swade' && delta < 0) {
            // The wound ladder, not the HP pool: preview the same outcome
            // applyHpDelta will compute when it actually lands.
            // The very same Toughness applyHpDelta will use when the hit
            // lands — one helper, both places. Ties go to the attacker: a
            // damage total EQUAL to this number Shakes.
            const def = swadeEffectiveToughness(targetChar.sheet, { ranged: !!action.ranged, ap: action.ap ?? 0 });
            const toughness = def.toughness || 4;
            const toughnessMath = def.shield || def.pierced
              ? ` (${def.base}${def.shield ? ` +${def.shield} shield vs ranged` : ''}${def.pierced ? ` −AP ${def.pierced}` : ''} = ${toughness})`
              : '';
            const out = swadeDamageOutcome(-delta, toughness, {
              alreadyShaken: conditionsOf(targetChar.sheet).includes('shaken'),
              wildCard: targetChar.sheet.wildCard !== false,
              currentWounds: num(targetChar.sheet, 'wounds', 0),
              maxWounds: swadeWoundCap({
                wildCard: targetChar.sheet.wildCard !== false,
                size: num(targetChar.sheet, 'size', 0),
                override: num(targetChar.sheet, 'maxWoundsOverride', 0),
                resilient: str(targetChar.sheet, 'resilient', ''),
              }),
            });
            defenseTag = ` (Toughness ${toughness})`;
            verdictRow = `${out.verdict} (${-delta} vs. Toughness ${toughness}${toughnessMath})`;
            statusRow = out.stateNote ?? '';
            poisonLands = out.shaken && !!action.poison;
          } else {
            const { patch, note } = computeHpDelta(targetChar, delta);
            const nh = systemFor(targetChar.system).hp({ ...targetChar.sheet, ...patch });
            statusRow = `${tgt.name} ${nh.hp}/${nh.maxHp}${note}`;
          }
          undo.push({ t: 'hp', characterId: targetChar.id, delta });
          const targetId = targetChar.id;
          applyToTarget = () => {
            // Re-read fresh: item/ammo consumption below may have already
            // patched this same sheet (when the actor heals themself).
            const fresh = characters.byId(targetId);
            let hit: string | null = null;
            if (fresh) {
              const before = effectSnap(fresh);
              applyHpDelta(io, d.campaignId, fresh, delta, action.spellName ?? action.label, actor.name, action.damageType,
                { ranged: !!action.ranged, ap: action.ap ?? 0 });
              // In SWADE the number is not the news: 9 damage means nothing
              // until it has met a Toughness. Float the verdict instead.
              if (delta < 0) hit = swadeHitText(fresh, characters.byId(targetId) ?? fresh);
              // What this blow did, for a Benny reroll to replace.
              if (targetId === swadeTargetId) landed.effects = damageEffects(before, effectSnap(characters.byId(targetId) ?? fresh));
            }
            landed.done = true;
            floatHp(io, d.campaignId, src.mapId, tgt.id, delta, impactKind, action.damageType, hit ?? undefined);
          };
        } else if (tgt.bar) {
          const cap = tgt.bar.maxHp > 0 ? tgt.bar.maxHp : tgt.bar.hp + delta;
          const nh = Math.max(0, Math.min(cap, tgt.bar.hp + delta));
          statusRow = `${tgt.name} ${nh}/${tgt.bar.maxHp}`;
          undo.push({ t: 'hp', tokenId: tgt.id, delta });
          applyToTarget = () => {
            // Re-read live and apply the DELTA, never a precomputed absolute:
            // another player's hit can land (and apply) during this roll's own
            // dice-settle delay, and writing a stale absolute HP would silently
            // erase their damage.
            const live = tokens.byId(tgt.id);
            if (!live?.bar) return;
            const liveCap = live.bar.maxHp > 0 ? live.bar.maxHp : live.bar.hp + delta;
            const liveHp = Math.max(0, Math.min(liveCap, live.bar.hp + delta));
            tokens.update(tgt.id, { bar: { hp: liveHp, maxHp: live.bar.maxHp } });
            io.to(dmRoom(d.campaignId)).emit(S2C.TOKEN_UPSERTED, { token: tokens.byId(tgt.id)! });
            syncMapVision(io, d.campaignId, src.mapId);
            floatHp(io, d.campaignId, src.mapId, tgt.id, delta, impactKind, action.damageType);
          };
        }
      }
      // Re-read the character first in case something else already patched
      // its sheet (e.g. the Savage Attacker reroll above).
      consumeAmmoAndItem();

      const healing = action.effect === 'heal' || action.healsWounds;
      // Name the bonus die's source on the headline, so an extra die in the
      // breakdown reads as a reward rather than a bug.
      const rollTag = crit ? ' (crit ×2 dice)' : raise && !action.healsWounds ? ' (raise +1d6)' : '';
      const amountRow = action.effect === 'heal'
        ? `Heals ${applied}`
        : hit ? `${applied} damage${resistTag}` : 'No damage';

      // Four rows rather than one run-on sentence: what was rolled, what it
      // was rolled against, what it did, and where that leaves the target.
      //
      //   Kira's Carbon-Edge Knife damage roll (raise +1d6)
      //   vs. Training Dummy (Toughness 5)
      //   1 Wound (12 vs. Toughness 5)
      //   INCAPACITATED
      //
      // Where the system has no verdict distinct from the number rolled (an
      // HP pool, a bare token bar), the amount IS the verdict and the third
      // row carries it instead.
      const rows = [
        `${actor.name}'s ${action.label} ${healing ? 'healing' : 'damage'} roll${rollTag}`,
        `${healing ? 'on' : 'vs.'} ${tgt.name}${defenseTag}`,
        verdictRow || amountRow,
        // With a SWADE verdict above it the raw amount is already quoted in
        // the "(12 vs. Toughness 5)" parenthetical — except for the tag that
        // explains why it shrank, which would otherwise be lost.
        ...(verdictRow && resistTag ? [resistTag.trim()] : []),
        statusRow,
      ];
      // A to-hit or save roll already posted its own card above (see the
      // dispatch below); this card is the damage half either way, so the rows
      // read the same whether or not one preceded it.
      const text = rows.map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
      const cardRoll = amountRoll;
      const msg = chat.add(d.campaignId, {
        userId: d.userId, fromName: d.username, fromCharacter: actor.name, characterId: actor.id, kind: 'roll', text, roll: cardRoll, recipients: null,
        callout: {
          what: `${action.label}${action.healsWounds ? ' — Healing' : action.effect === 'heal' ? ' — healing' : ' — damage'}`,
          tone: action.healsWounds || action.effect === 'heal' ? 'recover' : 'damage',
        },
      }, undo.length > 0 ? undo : undefined);
      io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
      noteBennyRollMessage(actor.id, 'damage', msg.id);
      if (actor.system === 'swade') emitBennyState(io, d.campaignId, characters.byId(actor.id) ?? actor);

      if (applyToTarget) {
        const settleMs = diceSettleDelayMs(cardRoll.dice);
        // A single-target ranged hit gets a shot flying across the map,
        // launched so its flight lands exactly when the damage does -- melee
        // (no travel to show) and AoE (its own shockwave, no single target
        // to aim at) skip this.
        if (impactKind === 'ranged') {
          // Emitted immediately, straight after the damage card. The client
          // holds it behind that roll's animation and fires it a beat after
          // the last die lands -- only the client knows how long an acing
          // chain actually took, so timing it from a dice count here was
          // always a guess that a chain of aces would outrun.
          emitProjectile(io, d.campaignId, src.mapId, src.id, tgt.id, action.damageType);
        }
        setTimeout(applyToTarget, settleMs);
      } else {
        // Nothing reached the target (Heavy Armor, a resistance that ate it
        // all): there is nothing for a reroll to wait on.
        landed.done = true;
      }

      // Venom, once the bite has landed and told. Scheduled a beat after the
      // damage so the table reads the wound before the poison that came with
      // it, rather than two cards arriving at once.
      if (poisonLands && targetChar && action.poison) {
        const targetId = targetChar.id;
        const poison = action.poison;
        setTimeout(() => {
          const fresh = characters.byId(targetId);
          if (fresh) resolvePoison(io, d.campaignId, fresh, poison, action.label);
        }, diceSettleDelayMs(cardRoll.dice) + SAVE_STEP_DELAY_MS);
      }

      // Condition rider, timed with the damage it rode in on: a hit's rider
      // rolls its own save first (when it has one); a failed spell save's
      // rider applies outright; a roll-less action's applies with its amount.
      if (conditionId) {
        const settleMs = diceSettleDelayMs(cardRoll.dice);
        if (attackBreakdown && hit && action.conditionSaveId && action.conditionDc) scheduleRiderSave(settleMs);
        else if ((attackBreakdown && hit)
          || (deferredSave && !deferredSave.passed)
          || (!attackBreakdown && !deferredSave)) setTimeout(applyCondition, settleMs);
      }
    };

    if (deferredSave) {
      const { total, threshold, label, passed, expr: resistExpr, crit: resistCrit } = deferredSave;
      const noDamage = saveScale === 0;
      // A fully-negated save still spends the ammo/item that was used --
      // and it must be consumed BEFORE the card is posted, since chat.add
      // serializes the undo entries right then (a late consume's refund
      // entry would silently miss the stored undo).
      if (noDamage) consumeAmmoAndItem();
      // Name the number and say what the result costs. "14 vs 15 · FAIL" left
      // two questions open: 15 of what, and what does failing actually do?
      // 5e measures against the caster's DC; SWN and SWADE against a target
      // number of the defender's own, so the label has to follow the system.
      const thName = (targetChar?.system ?? actor.system) === 'dnd5e' ? 'DC' : 'TN';
      const dealsDamage = action.effect === 'damage' && usableAmount(action.amountExpr);
      const consequence = noDamage ? 'negated entirely'
        : passed ? (dealsDamage ? 'half damage' : 'effect avoided')
          : (dealsDamage ? 'full damage' : 'effect applies');
      // SWADE has no to-hit on a resisted attack: the dice on this card are
      // the DEFENDER's, under the attacker's name. "Turret attacks Tester …
      // SAVE (negated entirely)" read as a big attack roll that somehow did
      // nothing. Say whose roll it is, and what they did or did not suffer.
      const isSwade = actor.system === 'swade';
      const saveText = isSwade
        ? `${resistHeading(tgt.name, actor.name, action.label)} — ${label}: ${total} vs ${thName} ${threshold}\n`
          + resistVerdict({ passed, condition: conditionId, dealsDamage })
        : `${actor.name} attacks ${tgt.name}: ${action.label} — ${label} ${total} vs ${thName} ${threshold} · ${passed ? 'SAVE' : 'FAIL'} (${consequence})`;
      const saveMsg = chat.add(d.campaignId, {
        userId: d.userId, fromName: d.username, fromCharacter: actor.name, kind: 'roll', text: saveText,
        // The dice on this card are the TARGET's saving throw — so the banner
        // over the map names them, in their colour, not the attacker.
        callout: {
          who: tgt.name, byUserId: targetChar?.ownerUserId ?? null, tone: 'save',
          what: `resisting ${action.label} — ${label}`,
        },
        characterId: targetChar?.id ?? null, statsUserId: targetChar?.ownerUserId ?? null,
        roll: { ...attackBreakdown!, outcome: passed ? 'success' as const : 'failure' as const }, recipients: null,
      }, noDamage && undo.length > 0 ? undo : undefined);
      io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg: saveMsg });
      // A failed resist is the DEFENDER's to buy back with a Benny. Banked
      // before its effects land, so a reroll knows what it has to undo.
      if (!passed && isSwade && targetChar && resistExpr) {
        recordResistRoll(io, d.campaignId, targetChar, {
          expr: resistExpr, total, tn: threshold, label: `their resist against ${action.label}`,
          source: `${actor.name}\u2019s ${action.label}`, msgId: saveMsg.id, critFail: resistCrit,
          settleMs: SAVE_STEP_DELAY_MS + (dealsDamage ? 7000 : 1500),
          conditions: conditionId ? [conditionId] : [], damage: dealsDamage,
        });
      }
      if (noDamage) return; // save passed & negates: no damage, no condition
      // A condition-only spell (Hold Person: no damage dice at all) has
      // nothing left to roll -- the failed save above IS the whole
      // resolution; apply the condition once its die settles.
      if (conditionId && !usableAmount(action.amountExpr)) {
        if (!passed) setTimeout(applyCondition, SAVE_STEP_DELAY_MS);
        return;
      }
      setTimeout(resolveDamage, SAVE_STEP_DELAY_MS);
      return;
    }
    /** Land this attack at a given total. A reroll that turns a miss into a hit
     *  has to say so: the damage code reads `hit` and `raise`, and used to run
     *  on the original miss's answers — a Benny bought a card reading "No
     *  damage". */
    const landAt = (total: number): void => {
      hit = true;
      raise = actor.system === 'swade' && attackTn > 0 && total >= attackTn + 4;
      resolveDamage();
    };
    if (attackBreakdown && sweep) {
      sweep.results.push({
        tgt, total: attackBreakdown.total, tn: attackTn, tnName: attackTnName, hit, raise,
        mod: attackMod, tags: attackTags, land: landAt,
      });
      return;
    }
    if (attackBreakdown) {
      // A to-hit roll always gets its own card first -- the target only
      // finds out whether (and how much) damage lands once that roll's own
      // dice have visibly settled, same pacing as the save roll above.
      // A miss still spends ammo/an item -- consumed BEFORE the card is
      // posted so the refund lands in its serialized undo (see above); a
      // hit consumes inside resolveDamage's own flow instead, before its
      // damage card.
      if (!hit) consumeAmmoAndItem();
      // What the roll was up against, and — if it missed — the resolution a
      // Benny could still buy. The closure is the attack's OWN resolveDamage,
      // so a reroll that lands gets exactly the resolution the first roll
      // would have had rather than a second implementation of it. The ammo is
      // already spent either way: the shot was fired once.
      if (actor.system === 'swade') {
        recordBennyRoll(
          io, d.campaignId, actor, 'trait', attackExpr, attackBreakdown.total,
          `their ${action.label} roll`, attackCritFail,
          { tn: attackTn, tnName: attackTnName, hit, ...(hit ? {} : { onHit: landAt }) },
        );
      }
      // Headline states who did what to whom; the action rides in its own
      // field so chat can underline it and hang a tooltip off it, and the
      // outcome in another so it can sit under the dice rather than above.
      // "with" wants an instrument after it. Bare hands are not one, so the
      // plain Healing roll says what it is instead of "treats Bob with Treat
      // Wounds".
      const attackText = action.healsWounds
        ? (action.source === 'attack' ? `${actor.name} treats ${tgt.name} —` : `${actor.name} treats ${tgt.name} with`)
        : `${actor.name} attacks ${tgt.name} with`;
      const attackMsg = chat.add(d.campaignId, {
        userId: d.userId, fromName: d.username, fromCharacter: actor.name, characterId: actor.id, kind: 'roll', text: attackText,
        callout: { what: `${action.label} — attack`, tone: 'attack' },
        actionName: action.label, outcomeNote: attackOutcome,
        roll: { ...attackBreakdown, outcome: hit ? 'success' as const : 'failure' as const }, recipients: null,
      }, !hit && undo.length > 0 ? undo : undefined);
      io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg: attackMsg });
      // Tie the banked reroll to this card, so a Benny that overtakes it can
      // cover the dice the table already watched.
      noteBennyRollMessage(actor.id, 'trait', attackMsg.id);
      if (actor.system === 'swade') emitBennyState(io, d.campaignId, characters.byId(actor.id) ?? actor);
      if (!hit) {
        // Innocent Bystander: a missed SWADE shot whose skill die shows a 1
        // hits a random target adjacent to the intended one.
        if (actor.system === 'swade' && action.ranged && usableAmount(action.amountExpr)) {
          const skillDieShown = attackBreakdown.dice.find((x) => !x.wild && !x.raise)?.value;
          if (skillDieShown === 1) {
            const bystanders = tokens.forMap(src.mapId).filter((t) =>
              t.id !== tgt.id && t.id !== src.id && t.characterId
              && hexDistance({ q: t.q, r: t.r }, { q: tgt.q, r: tgt.r }) === 1);
            if (bystanders.length > 0) {
              const pick = bystanders[roll(`1d${bystanders.length}`).total - 1];
              setTimeout(() => {
                const fresh = pick.characterId ? characters.byId(pick.characterId) : undefined;
                if (!fresh) return;
                const dmg = roll(action.amountExpr);
                const amt = Math.max(0, dmg.total);
                const { note } = applyHpDelta(io, d.campaignId, fresh, -amt, 'stray shot', actor.name, action.damageType);
                const strayMsg = chat.add(d.campaignId, {
                  userId: d.userId, fromName: d.username, fromCharacter: actor.name, characterId: actor.id, kind: 'roll',
                  text: `💥 The shot goes wild — it hits ${pick.name} instead! ${amt} damage${note}`,
                  roll: dmg, recipients: null,
                });
                io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg: strayMsg });
                floatHp(io, d.campaignId, src.mapId, pick.id, -amt, 'ranged', action.damageType);
              }, diceSettleDelayMs(attackBreakdown.dice));
            }
          }
        }
        // SWN Shock: a shock weapon still deals its flat shock damage on a
        // MISS against targets whose AC is at or below its threshold — the
        // rule that makes melee dangerous. Lands after the miss card's dice
        // settle, with its own undoable chat line and floating number.
        if (action.shockDamage && action.shockAc && targetChar) {
          const targetAc = Number(systemFor(targetChar.system).derive(targetChar.sheet).ac) || num(targetChar.sheet, 'ac', 0);
          if (targetAc > 0 && targetAc <= action.shockAc) {
            const targetId = targetChar.id;
            setTimeout(() => {
              const fresh = characters.byId(targetId);
              if (!fresh) return;
              const dmg = applyDamageDefenses(fresh.system, fresh.sheet, action.damageType, action.shockDamage!).amount;
              if (dmg <= 0) return;
              applyHpDelta(io, d.campaignId, fresh, -dmg, `${action.label} (shock)`, actor.name, action.damageType);
              const after = characters.byId(targetId)!;
              const { hp, maxHp } = systemFor(after.system).hp(after.sheet);
              const shockMsg = chat.add(d.campaignId, {
                userId: d.userId, fromName: d.username, kind: 'system',
                text: `${action.label} misses, but its shock still lands on ${tgt.name}: ${dmg} damage (${tgt.name} ${hp}/${maxHp})`,
                roll: null, recipients: null,
              }, [{ t: 'hp', characterId: targetId, delta: -dmg }]);
              io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg: shockMsg });
              floatHp(io, d.campaignId, src.mapId, tgt.id, -dmg, 'melee', action.damageType);
            }, diceSettleDelayMs(attackBreakdown.dice));
          }
        }
        return;
      }
      setTimeout(resolveDamage, diceSettleDelayMs(attackBreakdown.dice));
      return;
    }
    // No roll at all AND nothing to roll for: a pure-condition cast like
    // Invisibility. Post the cast line and apply the condition directly --
    // resolveDamage would only produce a meaningless "heals 0" card.
    if (conditionId && !usableAmount(action.amountExpr)) {
      const castMsg = chat.add(d.campaignId, {
        userId: d.userId, fromName: d.username, kind: 'system',
        text: `${actor.name} casts ${action.label} on ${tgt.name}.`, roll: null, recipients: null,
      });
      io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg: castMsg });
      applyCondition();
      return;
    }
    resolveDamage();
  }

  // Lock in an AoE spell's template: recompute (never trust the client) which
  // tokens the shape actually covers on the server's own map data, then run
  // the same sequenced save-and-damage pipeline as the DM's "call for save"
  // tool — one roll per hit target, damage always last.
  socket.on(C2S.CAST_AOE, safe(socket, (pIn: CastAoePayload) => {
    if (!rollGate(socket)) return;
    let p = pIn;
    const d = requireCampaign(socket);
    let actor = characters.byId(p.characterId);
    if (!actor || actor.campaignId !== d.campaignId) throw new Error('Unknown character.');
    if (d.role !== 'dm' && actor.ownerUserId !== d.userId) {
      emitError(socket, 'You can only act with your own character.');
      return;
    }
    const action = combatActions(actor).find((a) => a.id === p.actionId);
    if (!action || !action.aoe) { emitError(socket, 'That is not an area spell.'); return; }

    // A SWADE weapon hosing a template (Suppressive Fire, grenades with a mag)
    // spends ammo like any other attack — suppression burns 3× the RoF table.
    if (actor.system === 'swade' && action.source === 'attack') {
      const atks = rows(actor.sheet, 'attacks').map((r) => ({ ...r }));
      const row = atks[action.index];
      const ammo = row ? num(row, 'ammo', -1) : -1;
      const spend = (action.suppressive ? 3 : 1) * AMMO_BY_ROF[Math.min(6, action.rof ?? 1)];
      if (ammo >= 0 && ammo < spend) {
        emitError(socket, `${action.label} needs ${spend} rounds — only ${Math.max(0, ammo)} left.`);
        return;
      }
      if (row && ammo > 0) {
        atks[action.index] = { ...row, ammo: Math.max(0, ammo - spend) };
        actor = persistSheet(io, d.campaignId, actor, { attacks: atks });
      }
      // Firing the template is an action like any other.
      spendAction(d.campaignId, actor.id);
    }

    const src = tokens.byId(p.sourceTokenId);
    if (!src) { emitError(socket, 'Unknown source token.'); return; }
    if (d.role !== 'dm' && src.characterId !== actor.id) { emitError(socket, 'That is not your token.'); return; }
    const map = maps.byId(src.mapId);
    if (!map || map.campaignId !== d.campaignId) throw new Error('Unknown map.');

    if (!inBounds(p.aimHex, map.grid)) {
      emitError(socket, 'That is off the map.');
      return;
    }
    // Self-origin shapes (cone/line/cube) always anchor on the caster's own
    // current, server-authoritative position -- never the client-reported
    // originHex. Trusting the client's origin let it drift from the caster's
    // real hex (e.g. a stale snapshot from when aiming began, if the caster's
    // token moved before confirming the cast), which broke the "a cone's
    // point of origin doesn't hit its own caster" exclusion in pointInAoe:
    // that check only excludes the exact geometric origin point, so an origin
    // that no longer matches the caster's real hex left their own token
    // sitting inside the template as just another ordinary hit.
    const originHex: Hex = { q: src.q, r: src.r };
    // Range only constrains where a point-target shape (sphere/cylinder) can
    // be centered. Self-origin shapes (cone/line/cube) always anchor on the
    // caster — rangeFt is 0 for those, and `aimHex` is just a direction, so
    // it's never itself distance-limited (the shape's own sizeFt is).
    // A SWADE throw reaches its full band spread (Short / Medium / Long),
    // exactly as the shooter's ruler promises — the old check stopped at the
    // listed Short range, so a grenade could only go a third as far as it
    // should. `throwRead` is reused below for the throwing roll's penalty.
    // A burst with no range is centred on whoever set it off — a tail sweep,
    // a shockwave. There is nowhere to aim it, so the aim is not taken from
    // the client at all.
    if (aoeCentredOnSelf(action)) p = { ...p, aimHex: originHex };
    const feetPerHexA = map.grid.feetPerHex > 0 ? map.grid.feetPerHex : 5;
    const aimDist = hexDistance({ q: src.q, r: src.r }, p.aimHex);
    const shortHexesA = action.rangeFt > 0 ? Math.max(1, Math.ceil(action.rangeFt / feetPerHexA)) : 0;
    const banded = actor.system === 'swade' && action.rangeFt > 0;
    const throwRead = banded
      ? swadeRangeBand(aimDist, shortHexesA, { aiming: p.adv === 'adv', thrown: action.thrown === true })
      : null;
    if (banded && throwRead && !throwRead.reachable) {
      emitError(socket, `That is out of range — ${aimDist} tiles (${aimDist * feetPerHexA} ft). ${throwRead.reason ?? ''}`.trim());
      return;
    }
    if (!banded && action.rangeFt > 0 && aimDist > shortHexesA) {
      emitError(socket, 'That is out of range.');
      return;
    }
    // Line of sight: a point-target shape (sphere/cylinder) can't be centered
    // somewhere the caster can't see, and no shape can reach a token hidden
    // behind a wall/closed door from the caster — filtered below, alongside
    // the geometric hit-test, never trusting the client's own guess.
    const srcPx = hexToPixel({ q: src.q, r: src.r }, map.grid);
    const sightSegs = sightSegments(map.walls, map.doors, srcPx);
    if ((action.aoe.shape === 'sphere' || action.aoe.shape === 'cylinder')
      && rayBlocked(srcPx, hexToPixel(p.aimHex, map.grid), sightSegs)) {
      emitError(socket, 'That point is out of sight (blocked by a wall or door).');
      return;
    }

    // Casting a spell spends a slot (leveled) and sets concentration on the
    // caster before resolving the effect — mirrors C2S.COMBAT_ACTION. SWADE
    // area powers (Burst/Blast) spend Power Points the same way.
    const actorPatch: SheetData = {};
    // What it cost to cast, as undo entries. This path spent the Power Points
    // and the slot but recorded no way back, so a hide-and-undo left the
    // caster paying for a power the log says never happened. They ride on the
    // cast card below, with everything the resolution goes on to do.
    const costUndo: UndoEntry[] = [];
    // The cast card leads. It has to be posted BEFORE the activation roll,
    // not after: it is the announcement the roll belongs to, and a log that
    // shows the roll first reads backwards. It also has to exist before the
    // roll so a FAILED activation is still something the DM can undo.
    let leadMessageId: number | undefined;
    if (action.source === 'power' && actor.system === 'swade') {
      leadMessageId = postCastCard(
        io, d.campaignId, d.userId, d.username, actor, action, action.label, action.ppCost ?? 0,
      );
      // Same gate as a single-target power: the template does not get dropped
      // until the caster has rolled their arcane skill and made TN 4.
      const act = activatePower(io, d.campaignId, d.userId, d.username, socket, actor, action, costUndo, leadMessageId);
      if (!act) {
        // It fizzled, but a Power Point (and possibly Backlash) still landed.
        if (costUndo.length > 0) chat.appendUndo(leadMessageId, costUndo);
        return;
      }
      actor = act.actor;
    } else if (action.source === 'power' && action.ppCost) {
      const pp = num(actor.sheet, 'pp', 0);
      if (pp < action.ppCost) {
        emitError(socket, `Not enough Power Points (${pp} left, ${action.label} costs ${action.ppCost}).`);
        return;
      }
      costUndo.push({ t: 'field', characterId: actor.id, key: 'pp', value: pp });
      actorPatch.pp = pp - action.ppCost;
    }
    let castLevel: number | null = null;
    if (action.slotLevel) {
      // Upcast: spend the lowest available slot at or above the spell's own
      // level (see the matching comment in C2S.COMBAT_ACTION above).
      castLevel = bestCastLevel(actor.sheet, action.slotLevel);
      if (castLevel === null) {
        emitError(socket, `No level-${action.slotLevel}+ spell slot available.`);
        return;
      }
      costUndo.push({ t: 'slot', characterId: actor.id, level: castLevel });
      actorPatch[`slotsUsed${castLevel}`] = num(actor.sheet, `slotsUsed${castLevel}`, 0) + 1;
    }
    if (action.concentration && action.spellName) {
      // Starting new concentration ends the old spell -- including any
      // conditions it was maintaining on its targets.
      actor = clearConcentrationEffects(io, d.campaignId, actor);
      actorPatch.concentration = action.spellName;
    }
    if (Object.keys(actorPatch).length > 0) actor = persistSheet(io, d.campaignId, actor, actorPatch);
    const castLabel = castLevel && action.slotLevel && castLevel > action.slotLevel
      ? `${action.label} (cast at level ${castLevel})` : action.label;

    // SWADE thrown/fired templates can go wide: Athletics (thrown) or
    // Shooting vs 4 — on a failure the template deviates 1d6″ (thrown) or
    // 2d6″ (fired) in a random direction before it lands.
    // COOKING a grenade (a free Smarts roll before the throw): time the fuse
    // so it lands and goes off at once — nobody throws it back, nobody dives
    // clear. Get it wrong badly enough and it goes off in your hand.
    let cooked = false;
    let cookBlewUp = false;
    /** Animation this handler has already queued on everyone's screen. The
     *  client plays roll dice one throw at a time, so anything timed from
     *  "now" would land while these are still waiting their turn. */
    let queuedMs = 0;
    /** Damage the blast will actually roll — a hand detonation adds the raise die. */
    let blastDamage = action.amountExpr;
    // What counts as a grenade — hoisted so cooking it, throwing it back and
    // smothering it all agree. A thrown template flagged either by the action
    // or by the attack row's own notes.
    const isNade = action.thrown === true
      || /thrown/i.test(str(rows(actor.sheet, 'attacks')[action.index] ?? {}, 'notes', ''));
    if (actor.system === 'swade' && p.cook && isNade && action.source === 'attack') {
      const br = roll(traitExpr(actor.sheet, dieSides(str(actor.sheet, 'smarts', 'd6'))));
      // A SWADE Critical Failure: the trait die shows 1, and for a Wild Card
      // the Wild Die does too. One shared rule, so the mechanical outcome here
      // and the snake-eyes flare the client draws can never disagree.
      const critFail = critFailFor(io, d.campaignId, actor, br.dice);
      cooked = !critFail && br.total >= 4;
      let text: string;
      if (critFail) {
        // It detonates in hand. Re-centre the blast on the thrower BEFORE
        // anyone rolls anything, so evasion and saves are judged against
        // where it actually went off.
        p.aimHex = { q: src.q, r: src.r };
        text = `${actor.name} cooks ${action.label} — CRITICAL FAILURE: it goes off in their hand!`;
      } else if (cooked) {
        text = `${actor.name} cooks ${action.label} — Smarts success: the fuse is timed, no throwing it back and no diving clear.`;
      } else {
        text = `${actor.name} cooks ${action.label} — Smarts failure: the timing is off, so it can still be thrown back or evaded.`;
      }
      const msg = chat.add(d.campaignId, {
        userId: d.userId, fromName: d.username, fromCharacter: actor.name, characterId: actor.id, kind: 'roll',
        text, roll: { ...br, outcome: critFail ? 'failure' as const : cooked ? 'success' as const : 'failure' as const },
        recipients: null,
      });
      io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
      queuedMs += diceSettleDelayMs(br.dice);
      if (critFail) {
        // Damage as if thrown with a raise, per the book.
        blastDamage = usableAmount(action.amountExpr) ? `${action.amountExpr}+1d6!` : action.amountExpr;
        cookBlewUp = true;
      }
    }

    // Fires for EVERY thrown/fired template, not just damaging ones: a Stun
    // Grenade deals no damage, and its victims must not be made to roll Vigor
    // for a grenade that was never landed in the first place. A grenade that
    // already went off in the thrower's hand needs no throwing roll.
    //
    // Only a template that is PLACED somewhere can land somewhere else. A
    // swarm, a tail sweep or a shockwave is centred on the attacker, and a
    // cone or line erupts from them: nothing is thrown or fired at a point,
    // so there is no roll to make and nowhere for it to drift.
    const placed = !aoeCentredOnSelf(action) && action.aoe?.shape !== 'cone' && action.aoe?.shape !== 'line';
    if (actor.system === 'swade' && action.source === 'attack' && !action.suppressive && !cookBlewUp && placed) {
      const row = rows(actor.sheet, 'attacks')[action.index];
      const thrown = action.thrown === true || /thrown/i.test(str(row ?? {}, 'notes', ''));
      const skillName = thrown ? 'Athletics' : 'Shooting';
      // The same range penalty the shooter's ruler showed while aiming.
      const rangeMod = throwRead?.penalty ?? 0;
      const br = roll(traitExpr(actor.sheet, skillDie(actor.sheet, skillName), rangeMod));
      const onTarget = br.total >= 4;
      const bandTag = rangeMod ? ` (${rangeMod} ${throwRead?.label ?? 'range'})` : '';
      let text = `${actor.name} lets ${action.label} fly — ${skillName} roll${bandTag}: on target`;
      if (!onTarget) {
        const DIRS = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]];
        const devDist = roll(thrown ? '1d6' : '2d6').total;
        const dir = DIRS[roll('1d6').total - 1];
        const moved = { q: p.aimHex.q + dir[0] * devDist, r: p.aimHex.r + dir[1] * devDist };
        if (inBounds(moved, map.grid)) p.aimHex = moved;
        text = `${actor.name} lets ${action.label} fly — ${skillName} roll${bandTag} fails: the ${thrown ? 'throw' : 'shot'} goes wide, deviating ${devDist}″!`;
      }
      const devMsg = chat.add(d.campaignId, {
        userId: d.userId, fromName: d.username, fromCharacter: actor.name, characterId: actor.id, kind: 'roll',
        text, roll: { ...br, outcome: onTarget ? 'success' as const : 'failure' as const }, recipients: null,
      });
      io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg: devMsg });
      queuedMs += diceSettleDelayMs(br.dice);
    }

    // Everything from "who is standing in it" onward, as a closure. A SWADE
    // grenade parks here for a beat first (see the Hot Potato / Covering
    // offer below) and re-enters this with a possibly different centre,
    // damage, and a coverer — so nothing downstream may be computed before
    // the people in the blast have had their say.
    const aoe = action.aoe;
    const detonate = (mod: BlastMod): void => {
      const centre = mod.aimHex ?? p.aimHex;
      const damageExpr = mod.damageExpr ?? blastDamage;
      // Walls are measured from where the thing GOES OFF, not from the person
      // who threw it — see aoeSourceHex. A grenade rolled around a corner
      // catches the people the thrower cannot see, and one going off in the
      // corridor leaves the sealed room next door alone.
      const hitIds = tokensCaughtInAoe(aoe, originHex, centre, map.grid, tokens.forMap(src.mapId), map);
      if (hitIds.length === 0) { emitError(socket, `${action.label} caught no one in its area.`); return; }

      // SWADE Evasion: a telegraphed template attack (grenade blast, cone of
      // flame) can be dived away from — Agility at −2, success takes nothing.
      // A properly cooked grenade goes off the instant it lands: no diving clear.
      // Evasion is a property the ATTACK claims — "if an attack doesn't say
      // it can be evaded, it can't" — so it is the weapon's own ⚡ box, not a
      // guess made from its shape. An attack that already forces a roll has
      // its evasion built in; a cooked grenade goes off before anyone moves.
      const evadeable = actor.system === 'swade' && action.evadable === true
        && !action.suppressive && !action.saveId && usableAmount(action.amountExpr) && !cooked;
      if (action.saveId || evadeable) {
        // Monster stat-block attacks (breath weapons, etc.) bake in a fixed DC
        // rather than deriving one from the actor's spellcasting stat.
        const casterDc = action.fixedDc || Math.round(Number(systemFor(actor.system).derive(actor.sheet).spellDc)) || 10;
        // A power already posted its card above, before rolling to activate.
        // Anything else (a breath weapon, a thrown template) gets one here —
        // it still needs something for the DM to rewind.
        const lead = leadMessageId ?? postCastCard(
          io, d.campaignId, d.userId, d.username, actor, action, castLabel, action.ppCost ?? 0,
        );
        if (costUndo.length > 0) chat.appendUndo(lead, costUndo);
        runGroupSave(io, {
          campaignId: d.campaignId, userId: d.userId, username: d.username,
          attackerName: actor.name,
          attackerId: actor.id,
          leadMessageId: lead,
          tokenIds: hitIds, saveId: action.saveId ?? 'agility', dc: casterDc,
          ...(evadeable ? { evasion: true } : {}),
          ...(action.saveId && action.saveMod ? { saveMod: action.saveMod } : {}),
          damageExpr, onSave: action.onSave ?? (evadeable ? 'negate' : 'half'),
          damageType: action.damageType, label: castLabel,
          ...(mod.cover ? { cover: mod.cover } : {}),
          ...(action.appliesCondition ? {
            appliesCondition: action.appliesCondition,
            ...(action.concentration ? { concentrationCasterId: actor.id } : {}),
          } : {}),
          aoeVisual: {
            mapId: src.mapId, shape: aoe.shape, sizeFt: aoe.sizeFt, sizeHexes: aoe.sizeHexes, widthFt: aoe.widthFt,
            originHex, aimHex: centre,
          },
        });
        return;
      }

      // A template that deals nothing — a smoke grenade, a flare, a marker —
      // is not a damage roll with a boring result. Rolling `0` and posting a
      // card reading "0" says an attack happened and failed, when what
      // happened is that something landed where it was aimed. Say THAT, and
      // stop: there is nobody to hurt and nothing to apply.
      //
      // What such a thing does after it lands — smoke obscuring the ground it
      // covers, for as long as it hangs there — is not wired yet. The throw,
      // the scatter and the template are; the lingering area is not.
      if (!usableAmount(damageExpr)) {
        // Smoke: the template does not hurt anyone, it hangs there. The cloud
        // covers exactly the ground the blast covered — same centre, same
        // reach — and lasts 2d6 rounds, rolled where the table can see it.
        if (action.obscures && aoe.sizeHexes) {
          const life = roll('2d6');
          const zones = [...(map.zones ?? []), {
            id: newId(), kind: 'smoke' as const, label: action.label,
            hex: centre, radius: aoe.sizeHexes, penalty: -4, roundsLeft: Math.max(1, life.total),
          }];
          maps.setZones(map.id, zones);
          broadcastMapZones(io, d.campaignId, map.id);
          postStatusLine(io, d.campaignId,
            `💨 ${action.label} bursts where ${actor.name} aimed it — the smoke covers the area for ${life.total} rounds.`
            + ' Shooting into or through it is −4.');
          return;
        }
        postStatusLine(io, d.campaignId,
          `💨 ${action.label} lands where ${actor.name} aimed it — it covers the area, and does no damage.`);
        return;
      }

      // No save (rare — every compendium AoE spell has one, but a homebrew
      // action might not): everyone caught in the area takes the same roll.
      const dmg = roll(damageExpr);
      const base = Math.max(0, dmg.total);
      const undo: UndoEntry[] = [];
      // As above: figure out who takes what now, apply once this roll's own
      // dice have settled.
      const applications: Array<() => void> = [];
      for (const tid of hitIds) {
        const tok = tokens.byId(tid);
        if (!tok) continue;
        const ch = tok.characterId ? characters.byId(tok.characterId) : undefined;
        let amt = base;
        if (mod.cover) {
          amt = coverAdjustedDamage(amt, { isCoverer: tok.id === mod.cover.tokenId, coverToughness: mod.cover.toughness });
        }
        if (ch && action.damageType) amt = applyDamageDefenses(ch.system, ch.sheet, action.damageType, amt).amount;
        if (amt <= 0) continue;
        undo.push(ch ? { t: 'hp', characterId: ch.id, delta: -amt } : { t: 'hp', tokenId: tok.id, delta: -amt });
        applications.push(() => {
          if (ch) {
            const fresh = characters.byId(ch.id);
            if (fresh) applyHpDelta(io, d.campaignId, fresh, -amt, action.spellName ?? action.label, actor.name, action.damageType);
          } else {
            const live = tokens.byId(tok.id);
            if (live?.bar) {
              const nh = Math.max(0, live.bar.hp - amt);
              tokens.update(tok.id, { bar: { hp: nh, maxHp: live.bar.maxHp } });
              io.to(dmRoom(d.campaignId)).emit(S2C.TOKEN_UPSERTED, { token: tokens.byId(tok.id)! });
            }
          }
          floatHp(io, d.campaignId, tok.mapId, tok.id, -amt, 'aoe', action.damageType);
        });
      }
      const msg = chat.add(d.campaignId, {
        userId: d.userId, fromName: d.username, fromCharacter: actor.name, characterId: actor.id, kind: 'roll', text: `${actor.name} casts ${castLabel}`, roll: dmg, recipients: null,
      }, undo.length > 0 ? undo : undefined);
      io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
      const noSaveSettleMs = diceSettleDelayMs(dmg.dice);
      setTimeout(() => {
        for (const apply of applications) apply();
        syncMapVision(io, d.campaignId, src.mapId);
      }, noSaveSettleMs);
      const noSaveFlightMs = aoe.shape === 'sphere' || aoe.shape === 'cylinder' ? PROJECTILE_FLIGHT_MS : 0;
      setTimeout(
        () => emitAoeBurst(io, d.campaignId, src.mapId, aoe.shape, aoe.sizeFt, aoe.sizeHexes, aoe.widthFt, originHex, centre, action.damageType),
        Math.max(0, noSaveSettleMs - noSaveFlightMs),
      );
    };

    // A live grenade at your feet is a question, not a fact. Park the blast
    // for a beat and ask everyone standing in it — one of them may snatch it
    // up and throw it back (Hot Potato), or throw themselves onto it
    // (Covering). A cooked grenade goes off the instant it lands, and one
    // that already went off in the thrower's hand is long past asking.
    const offerable = actor.system === 'swade' && action.source === 'attack'
      && isNade && !action.suppressive && !cooked && !cookBlewUp;
    // offerBlastChoice returns false when there was nobody in the blast who
    // could answer for themselves — then it resolves as it always has.
    // The client plays roll animations one after another, so a throw that has
    // already queued a cooking roll and a throwing roll is two throws deep
    // before the blast's own dice get the screen. Timing the blast from NOW
    // put the damage float over the target while the dice that decided it
    // were still waiting their turn — so it waits for them.
    const blast = () => {
      if (!offerable || !offerBlastChoice({
        io, campaignId: d.campaignId, label: castLabel,
        throwerName: actor.name, throwerHex: { q: src.q, r: src.r },
        aoe, originHex, aimHex: p.aimHex, map,
        damageExpr: blastDamage, resume: detonate,
      })) {
        detonate({});
      }
    };
    if (queuedMs > 0) setTimeout(blast, queuedMs); else blast();
  }, 'CAST_AOE'));

  // Activate a psychic power that has no target (utility/self powers, e.g.
  // Attunement or Astral Wandering): commits Effort and rolls the discipline
  // check, same as a targeted power, but never touches anyone's HP.
  socket.on(C2S.USE_POWER, safe(socket, (p: UsePowerPayload) => {
    if (!rollGate(socket)) return;
    const d = requireCampaign(socket);
    let actor = characters.byId(p.characterId);
    if (!actor || actor.campaignId !== d.campaignId) throw new Error('Unknown character.');
    if (d.role !== 'dm' && actor.ownerUserId !== d.userId) {
      emitError(socket, 'You can only act with your own character.');
      return;
    }
    const pw = rows(actor.sheet, 'powers')[p.powerIndex];
    if (!pw) { emitError(socket, 'That power is no longer available.'); return; }
    const discipline = str(pw, 'discipline', '');
    const name = str(pw, 'name', '').trim() || 'a power';
    if (!discipline || !rows(actor.sheet, 'skills').some((sk) => str(sk, 'name', '') === discipline)) {
      emitError(socket, `${actor.name} hasn't trained in ${discipline || 'that discipline'}.`);
      return;
    }
    const level = Math.max(1, num(pw, 'level', 1));
    const cost = Math.max(1, num(pw, 'effort', 0) || level);
    const result = activatePsychicPower(io, d.campaignId, d, socket, actor, cost, discipline, name);
    if (!result) return;
    actor = result.actor;
    const msg = chat.add(d.campaignId, {
      userId: d.userId, fromName: d.username, kind: 'system',
      text: `${actor.name} uses ${name} (−${cost} Effort).`, roll: null, recipients: null,
    }, [result.undo]);
    io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
  }, 'USE_POWER'));

  // SWN: reload a weapon from a matching ammo item in inventory. Consumes
  // one unit of that item and refills the weapon back to its magazine size
  // (swnReloadCheck is the single source of truth for whether this is legal
  // right now — the client uses the same check to enable/disable its button).
  socket.on(C2S.RELOAD_WEAPON, safe(socket, ({ characterId, attackIndex }: ReloadWeaponPayload) => {
    if (!rollGate(socket)) return;
    const d = requireCampaign(socket);
    const actor = characters.byId(characterId);
    if (!actor || actor.campaignId !== d.campaignId) throw new Error('Unknown character.');
    if (d.role !== 'dm' && actor.ownerUserId !== d.userId) {
      emitError(socket, 'You can only act with your own character.');
      return;
    }
    // SWADE reloads are simpler than SWN's: no tracked ammo boxes, just the
    // magazine capacity — but topping up IS an action, so it feeds the
    // Multi-Action penalty for anything else this turn.
    if (actor.system === 'swade') {
      const atks = rows(actor.sheet, 'attacks').map((r) => ({ ...r }));
      const atksBefore = atks.map((r) => ({ ...r }));
      const row = atks[attackIndex];
      const maxAmmo = row ? num(row, 'maxAmmo', 0) : 0;
      const ammo = row ? num(row, 'ammo', 0) : 0;
      if (!row || maxAmmo <= 0) { emitError(socket, 'That weapon has no magazine to reload.'); return; }
      // A returning weapon isn't reloaded, it's called home — and the call is
      // the thrower's whole turn, so it can't be thrown again until the next.
      // That turn's wait is what holds its double damage to a pistol's rate.
      if (row.recall === true) {
        const weapon = str(row, 'name', 'The weapon');
        if (ammo >= maxAmmo) { emitError(socket, `${weapon} is already in hand.`); return; }
        const combat = initiative.get(d.campaignId).active;
        if (combat && actionsTakenThisTurn(d.campaignId, actor.id) > 0) {
          emitError(socket, `Recalling ${weapon} takes the whole turn — it must be the only thing done.`);
          return;
        }
        atks[attackIndex] = { ...row, ammo: maxAmmo };
        const updated = persistSheet(io, d.campaignId, actor, { attacks: atks });
        if (combat) {
          spendAction(d.campaignId, actor.id);
          const set = swadeRecalling.get(d.campaignId) ?? new Set<string>();
          swadeRecalling.set(d.campaignId, set);
          set.add(actor.id);
        }
        const msg = chat.add(d.campaignId, {
          userId: d.userId, fromName: d.username, kind: 'system',
          text: combat
            ? `↩️ ${updated.name} recalls ${weapon} — it streaks back to hand, and the turn is spent. It can be thrown again next turn.`
            : `↩️ ${updated.name} recalls ${weapon} to hand.`,
          roll: null, recipients: null,
        }, [{ t: 'field', characterId: actor.id, key: 'attacks', value: atksBefore }]);
        io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
        return;
      }
      if (ammo >= maxAmmo) { emitError(socket, `${str(row, 'name', 'That weapon')} is already loaded.`); return; }
      // Rounds come out of matching-caliber ammunition in inventory (partial
      // reloads allowed). Caliber-less legacy weapons still reload free.
      const caliber = str(row, 'caliber', '').trim().toLowerCase();
      let loaded = maxAmmo - ammo;
      const inv = rows(actor.sheet, 'inventory').map((r) => ({ ...r }));
      const invBefore = inv.map((r) => ({ ...r }));
      let fromInv = '';
      if (caliber) {
        let available = 0;
        for (const it of inv) if (str(it, 'caliber', '').toLowerCase() === caliber) available += Math.max(0, num(it, 'qty', 0));
        if (available <= 0) {
          emitError(socket, `No ${caliber} rounds in inventory — add ammunition from the compendium.`);
          return;
        }
        loaded = Math.min(loaded, available);
        let take = loaded;
        for (const it of inv) {
          if (take <= 0) break;
          if (str(it, 'caliber', '').toLowerCase() !== caliber) continue;
          const q = Math.max(0, num(it, 'qty', 0));
          const used = Math.min(q, take);
          it.qty = q - used;
          take -= used;
        }
        fromInv = ` — ${loaded} ${caliber} from inventory`;
      }
      atks[attackIndex] = { ...row, ammo: ammo + loaded };
      const updated = persistSheet(io, d.campaignId, actor, { attacks: atks, ...(caliber ? { inventory: inv } : {}) });
      spendAction(d.campaignId, actor.id);
      const msg = chat.add(d.campaignId, {
        userId: d.userId, fromName: d.username, kind: 'system',
        text: `🔄 ${updated.name} reloads ${str(row, 'name', 'their weapon')} (${ammo + loaded}/${maxAmmo}${fromInv} — an action).`,
        roll: null, recipients: null,
      }, [
        { t: 'field', characterId: actor.id, key: 'attacks', value: atksBefore },
        ...(caliber ? [{ t: 'field' as const, characterId: actor.id, key: 'inventory', value: invBefore }] : []),
      ]);
      io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
      return;
    }

    const check = swnReloadCheck(actor.sheet, attackIndex);
    if (!check.ok) { emitError(socket, check.reason!); return; }

    const atks = rows(actor.sheet, 'attacks').map((r) => ({ ...r }));
    const atksBefore = atks.map((r) => ({ ...r }));
    atks[attackIndex] = { ...atks[attackIndex], ammo: check.maxAmmo };

    const inv = rows(actor.sheet, 'inventory').map((r) => ({ ...r }));
    const invBefore = inv.map((r) => ({ ...r }));
    const invRow = inv[check.invIndex!];
    inv[check.invIndex!] = { ...invRow, qty: Math.max(0, num(invRow, 'qty', 1) - 1) };

    const updated = persistSheet(io, d.campaignId, actor, { attacks: atks, inventory: inv });
    const msg = chat.add(d.campaignId, {
      userId: d.userId, fromName: d.username, kind: 'system',
      text: `${updated.name} reloads ${check.weaponName} (−1 ${check.ammoItemName}).`,
      roll: null, recipients: null,
    }, [
      { t: 'field', characterId: actor.id, key: 'attacks', value: atksBefore },
      { t: 'field', characterId: actor.id, key: 'inventory', value: invBefore },
    ]);
    io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
  }, 'RELOAD_WEAPON'));

  // A 5e death saving throw for a character at 0 HP. Server-authoritative:
  // rolls, tallies successes/failures, and resolves stabilize/wake/death.
  socket.on(C2S.DEATH_SAVE, safe(socket, ({ characterId }: DeathSavePayload) => {
    if (!rollGate(socket)) return;
    const d = requireCampaign(socket);
    const character = characters.byId(characterId);
    if (!character || character.campaignId !== d.campaignId) throw new Error('Unknown character.');
    if (d.role !== 'dm' && character.ownerUserId !== d.userId) {
      emitError(socket, 'You can only roll for your own character.');
      return;
    }
    if (systemFor(character.system).hp(character.sheet).hp > 0) {
      emitError(socket, `${character.name} is not down.`);
      return;
    }
    const br = roll('1d20');
    const v = br.total;
    let succ = num(character.sheet, 'deathSuccesses', 0);
    let fail = num(character.sheet, 'deathFailures', 0);
    if (v === 20) {
      // Nat 20: regain 1 HP and wake up — deferred until the d20 has settled
      // on screen, same as any other roll that inflicts damage or healing.
      // applyHpDelta posts its own "is back up!" status line once applied,
      // so this roll's own message just reports the roll itself.
      const msg = chat.add(d.campaignId, {
        userId: d.userId, fromName: d.username, kind: 'roll',
        text: `${character.name} death save: natural 20!`, characterId: character.id, roll: br, recipients: null,
      });
      io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
      setTimeout(() => {
        const fresh = characters.byId(characterId);
        if (!fresh) return;
        applyHpDelta(io, d.campaignId, fresh, 1); // clears unconscious, posts "is back up!"
        persistSheet(io, d.campaignId, characters.byId(characterId)!, { deathSuccesses: 0, deathFailures: 0 });
        for (const t of tokens.forCharacter(characterId)) floatHp(io, d.campaignId, t.mapId, t.id, 1, 'heal');
      }, diceSettleDelayMs(br.dice));
      return;
    }
    if (v === 1) fail += 2;
    else if (v >= 10) succ += 1;
    else fail += 1;
    succ = Math.min(3, succ);
    fail = Math.min(3, fail);

    const patch: SheetData = { deathSuccesses: succ, deathFailures: fail };
    // Terminal outcomes (die/stabilize) are game events in their own right —
    // posted as a separate message below, after the roll's own message,
    // rather than folded into the roll's text.
    let statusText: string | null = null;
    if (fail >= 3) {
      patch.conditions = [...conditionsOf(character.sheet).filter((c) => c !== 'unconscious'), 'dead'];
      statusText = `${character.name} has died.`;
      dropCarriedLoot(io, d.campaignId, characterId);
    } else if (succ >= 3) {
      patch.deathSuccesses = 0;
      patch.deathFailures = 0;
      patch.stable = true;
      statusText = `${character.name} is stable.`;
    }
    const outcome = v >= 10 ? `success (${succ}/3)` : `failure (${fail}/3)`;
    persistSheet(io, d.campaignId, characters.byId(characterId)!, patch);
    const msg = chat.add(d.campaignId, {
      userId: d.userId, fromName: d.username, kind: 'roll',
      text: `${character.name} death save: ${v} — ${outcome}`, characterId: character.id, roll: br, recipients: null,
    });
    io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
    if (statusText) {
      postStatusLine(io, d.campaignId, statusText.replace(/[!.]?$/, '') + ` by ${character.name}'s death save`);
    }
  }, 'DEATH_SAVE'));

  // DM "call for save": each listed token rolls its own save vs the DC, one
  // at a time — each roll posts as its own red/green chat card, and the next
  // target's roll waits for the dice animation to settle everywhere (plus a
  // beat) before firing. The shared damage roll (if any) always comes last,
  // applied per target based on their own pass/fail.
  socket.on(C2S.REQUEST_SAVE, safe(socket, (p: RequestSavePayload) => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') { emitError(socket, 'Only the DM calls for saves.'); return; }
    if (!runGroupSave(io, { campaignId: d.campaignId, userId: d.userId, username: d.username, ...p })) {
      emitError(socket, 'No valid targets for the save.');
    }
  }, 'REQUEST_SAVE'));

  // DM "call for a Fear check": the SWADE Spirit roll, with failures routed
  // through the Fear Table. Same shape as a group save — one roll at a time,
  // each waiting for the previous card's dice to settle.
  socket.on(C2S.REQUEST_FEAR, safe(socket, (p: RequestFearPayload) => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') { emitError(socket, 'Only the DM calls for Fear checks.'); return; }
    if (!runGroupFear(io, { campaignId: d.campaignId, userId: d.userId, username: d.username, ...p })) {
      emitError(socket, 'No valid targets — a Fear check needs a SWADE character sheet.');
    }
  }, 'REQUEST_FEAR'));

  /**
   * SWADE Test: one character rattles another. The attacker's chosen skill is
   * rolled against the attribute that skill is LINKED to — Fighting used as a
   * Test meets Agility, not Parry; Taunt meets Smarts — with both sides
   * carrying their own wounds and conditions, because traitExpr folds those
   * in for whoever is rolling. Ties go to the resister, as opposed rolls do.
   *
   * The dice are public; the ruling is not. On a success the DM alone is
   * offered the judgement seat (Distracted or Vulnerable, Shaken riding a
   * raise), because the book leaves the outcome partly subjective and the
   * table should hear the answer, not the deliberation.
   */
  socket.on(C2S.REQUEST_TEST, safe(socket, (p: RequestTestPayload) => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') { emitError(socket, 'Only the DM calls for a Test.'); return; }
    const atkTok = tokens.byId(String(p.attackerTokenId));
    const defTok = tokens.byId(String(p.targetTokenId));
    const atk = atkTok?.characterId ? characters.byId(atkTok.characterId) : undefined;
    const def = defTok?.characterId ? characters.byId(defTok.characterId) : undefined;
    if (!atk || !def || atk.system !== 'swade' || def.system !== 'swade' || atk.campaignId !== d.campaignId || def.campaignId !== d.campaignId) {
      emitError(socket, 'A Test needs two tokens with SWADE sheets — one to try the trick, one to resist it.');
      return;
    }
    if (atk.id === def.id) { emitError(socket, 'A Test needs a foe, not a mirror.'); return; }

    const rawSkill = String(p.skill ?? '').slice(0, 40);
    const canonical = SKILLS_SWADE.find((k) => k.toLowerCase() === rawSkill.toLowerCase());
    const skillName = canonical ?? rawSkill;
    // Resisted by the linked attribute; a homebrew skill defaults to Agility,
    // the book's answer for physical tricks and the least swingy of the four.
    const attr = (canonical && SKILL_ATTR_SWADE[canonical]) || 'agility';
    const attrLabel = attr.charAt(0).toUpperCase() + attr.slice(1);
    const mod = Math.max(-10, Math.min(10, Math.trunc(Number(p.mod ?? 0)) || 0));
    const campaignId = d.campaignId;

    const post = (text: string, br: ReturnType<typeof roll> | null, ch: Character, callout?: RollCalloutInfo) => {
      const msg = chat.add(campaignId, {
        userId: d.userId, fromName: d.username, kind: br ? 'roll' : 'system', text,
        characterId: ch.id, statsUserId: ch.ownerUserId ?? null,
        roll: br, recipients: null,
        ...(callout ? { callout } : {}),
      });
      io.to(campaignRoom(campaignId)).emit(S2C.CHAT, { msg });
    };

    // The attacker's arm of the opposed roll.
    const aBr = roll(traitExpr(atk.sheet, skillDie(atk.sheet, skillName), mod));
    aBr.modWhy = [
      ...traitModWhy(atk.sheet),
      ...(mod !== 0 ? [`${fmtMod(mod)} GM's situational modifier`] : []),
    ];
    post(
      `${atk.name} — Test: ${skillName}${mod !== 0 ? ` (${fmtMod(mod)})` : ''} vs ${def.name}`,
      aBr, atk, { what: `Test — ${skillName}`, tone: 'trait' },
    );
    const atkCrit = critFailFor(io, campaignId, atk, aBr.dice);

    setTimeout(() => {
      if (atkCrit) {
        postStatusLine(io, campaignId, `${atk.name}'s Test collapses on its own — critical failure.`);
        return;
      }
      // The resister's arm: the linked ATTRIBUTE, never Parry.
      const fresh = characters.byId(def.id) ?? def;
      const dBr = roll(traitExpr(fresh.sheet, dieSides(String((fresh.sheet as Record<string, unknown>)[attr] ?? 'd4'))));
      dBr.modWhy = traitModWhy(fresh.sheet);
      post(`${fresh.name} — resists with ${attrLabel}`, dBr, fresh, { what: `Resisting the Test — ${attrLabel}`, tone: 'save' });

      setTimeout(() => {
        const margin = aBr.total - dBr.total;
        if (margin <= 0) {
          postStatusLine(io, campaignId, `${fresh.name} shrugs off ${atk.name}'s ${skillName} Test (${aBr.total} vs ${dBr.total}).`);
          return;
        }
        const raise = margin >= 4;
        postStatusLine(io, campaignId,
          `${atk.name}'s Test lands${raise ? ' with a raise' : ''} (${aBr.total} vs ${dBr.total}) — the GM weighs what it earns.`);
        const testId = newId();
        pendingTests.set(testId, {
          campaignId, targetCharacterId: fresh.id,
          attackerName: atk.name, targetName: fresh.name, raise,
        });
        io.to(dmRoom(campaignId)).emit(S2C.TEST_PROMPT, {
          testId, attackerName: atk.name, targetName: fresh.name, skill: skillName, margin, raise,
        });
      }, diceSettleDelayMs(dBr.dice));
    }, diceSettleDelayMs(aBr.dice));
  }, 'REQUEST_TEST'));

  /** The DM's ruling on a won Test. Shaken only rides a raise, per the book. */
  socket.on(C2S.TEST_OUTCOME, safe(socket, ({ testId, outcome, shaken }: TestOutcomePayload) => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') { emitError(socket, 'Only the DM judges a Test.'); return; }
    const rec = pendingTests.get(String(testId));
    if (!rec || rec.campaignId !== d.campaignId) return;
    pendingTests.delete(String(testId));
    const target = characters.byId(rec.targetCharacterId);
    if (!target) return;
    const source = `${rec.attackerName}'s Test`;
    const applied: string[] = [];
    if (outcome === 'distracted' || outcome === 'vulnerable') {
      applyConditionTo(io, d.campaignId, target, outcome, source);
      applied.push(outcome);
    }
    if (rec.raise && shaken !== false) {
      const fresh = characters.byId(target.id) ?? target;
      applyConditionTo(io, d.campaignId, fresh, 'shaken', source);
      applied.push('shaken');
    }
    if (applied.length === 0) {
      postStatusLine(io, d.campaignId, `The GM rules ${source} leaves no lasting mark on ${rec.targetName}.`);
    }
  }, 'TEST_OUTCOME'));

  socket.on(C2S.INIT_ADD, safe(socket, (payload: InitAddPayload) => {
    const d = requireCampaign(socket);
    const state = initiative.get(d.campaignId);

    let name = payload.name?.trim() || 'Combatant';
    let value = payload.value ?? 0;
    let character;
    if (payload.tokenId) {
      const token = tokens.byId(payload.tokenId);
      if (!token) throw new Error('Unknown token.');
      name = token.name;
      character = token.characterId ? characters.byId(token.characterId) : undefined;
      if (d.role !== 'dm' && (!character || character.ownerUserId !== d.userId)) {
        emitError(socket, 'You can only add your own character to initiative.');
        return;
      }
    } else if (d.role !== 'dm') {
      emitError(socket, 'Only the DM adds custom entries.');
      return;
    }

    if (payload.roll) {
      const expr = character ? systemFor(character.system).initiativeExpr(character.sheet) : '1d20';
      const breakdown = roll(expr);
      value = breakdown.total;
      const msg = chat.add(d.campaignId, {
        userId: d.userId, fromName: d.username, kind: 'roll',
        text: `${name}: initiative`, roll: breakdown, recipients: null,
      });
      if (!payload.hidden) io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
      else io.to(dmRoom(d.campaignId)).emit(S2C.CHAT, { msg });
    }

    const entry: InitiativeEntry = {
      id: newId(),
      tokenId: payload.tokenId ?? null,
      name,
      value,
      hidden: d.role === 'dm' ? !!payload.hidden : false,
    };
    // A placeholder: no token, never dealt to, and in card mode it takes a
    // fixed card or a slot outside the deck and holds it round after round.
    if (payload.placeholder && !payload.tokenId && d.role === 'dm') {
      entry.placeholder = true;
      if (state.cardMode) {
        const placed = placeholderPlacement(payload);
        if (!placed) { emitError(socket, 'Give the placeholder a card, or a slot before or after the deck.'); return; }
        Object.assign(entry, placed);
      }
    }
    state.entries.push(entry);
    // In card mode the order IS the cards, so the newcomer takes the place
    // its card earns — without the current combatant losing their turn to
    // the shuffle of indexes.
    if (state.cardMode) resortKeepingTurn(state);
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);
  }, 'INIT_ADD'));

  socket.on(C2S.INIT_REMOVE, safe(socket, ({ entryId }: InitRemovePayload) => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') return;
    const state = initiative.get(d.campaignId);
    const idx = state.entries.findIndex((e) => e.id === entryId);
    if (idx < 0) return;
    // The turn belongs to a COMBATANT, not to a slot. Taking someone out from
    // above the current turn shifts every later row up one, so the index has
    // to follow — left alone it landed on whoever came next and their turn
    // was skipped without anyone pressing "next".
    const wasCurrent = idx === state.turnIdx;
    const prevChar = wasCurrent ? combatantChar(state, idx) : undefined;
    state.entries.splice(idx, 1);
    // Removing a group's leader hands the group to its first member, in
    // place: the rows do not move, so the turn arithmetic below holds.
    syncInitiativeGroups(state.entries);
    if (idx < state.turnIdx) {
      state.turnIdx--;
    } else if (wasCurrent && state.turnIdx >= state.entries.length) {
      // The one acting was also the last in the order: the round is over,
      // exactly as if they had ended their turn.
      state.turnIdx = 0;
      if (state.entries.length > 0) {
        state.round++;
        redealRoundCards(io, d.campaignId, state);
      }
    }
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);
    // Removing whoever was up hands the turn to the next combatant, and a
    // handover is a handover: fresh Pace, start-of-turn recovery, the lot.
    if (wasCurrent && state.active && state.entries.length > 0) finishTurnTransition(io, d.campaignId, state, prevChar);
  }, 'INIT_REMOVE'));

  /**
   * The DM makes it ANY combatant's turn — most often a rewind, for a player
   * who hit "end turn" before they were done. Their turn starts over: a fresh
   * Pace budget and the usual start-of-turn checks, the same as if the order
   * had reached them naturally. The round counter is untouched; jumping
   * around inside a round is not a new round.
   */
  socket.on(C2S.INIT_SET_TURN, safe(socket, ({ entryId }: InitSetTurnPayload) => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') return;
    const state = initiative.get(d.campaignId);
    if (!state.active) return;
    const idx = state.entries.findIndex((e) => e.id === entryId);
    if (idx < 0 || idx === state.turnIdx) return;
    const prevChar = combatantChar(state, state.turnIdx);
    const entry = state.entries[idx];
    state.turnIdx = idx;
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);
    finishTurnTransition(io, d.campaignId, state, prevChar);
    const msg = chat.add(d.campaignId, {
      userId: null, fromName: 'System', kind: 'system',
      text: `↩ The DM hands the turn to ${entry.name} (Round ${state.round}).`,
      roll: null, recipients: null,
    });
    io.to(entry.hidden ? dmRoom(d.campaignId) : campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
  }, 'INIT_SET_TURN'));

  socket.on(C2S.INIT_UPDATE, safe(socket, (payload: InitUpdatePayload) => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') return;
    const state = initiative.get(d.campaignId);
    const entry = state.entries.find((e) => e.id === payload.entryId);
    if (!entry) return;
    // Re-roll uses the entry's own token/character (same expr as the original
    // roll) and posts a fresh chat card, same as adding it the first time —
    // an explicit `value` in the same payload still wins below if both are sent.
    if (payload.reroll) {
      const token = entry.tokenId ? tokens.byId(entry.tokenId) : undefined;
      const character = token?.characterId ? characters.byId(token.characterId) : undefined;
      const expr = character ? systemFor(character.system).initiativeExpr(character.sheet) : '1d20';
      const breakdown = roll(expr);
      entry.value = breakdown.total;
      const msg = chat.add(d.campaignId, {
        userId: d.userId, fromName: d.username, kind: 'roll',
        text: `${entry.name}: initiative (re-roll)`, roll: breakdown, recipients: null,
      });
      io.to(entry.hidden ? dmRoom(d.campaignId) : campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
    }
    if (payload.value !== undefined) entry.value = payload.value;
    if (payload.hidden !== undefined) entry.hidden = payload.hidden;
    if (payload.name !== undefined) entry.name = String(payload.name).trim().slice(0, 60) || entry.name;
    // Re-placing a placeholder in the card order: a card or a slot, never
    // both, and the order re-sorts around whoever is acting.
    if (entry.placeholder && state.cardMode && (payload.card !== undefined || payload.slot !== undefined)) {
      const placed = placeholderPlacement(payload);
      if (placed) {
        delete entry.card; delete entry.slot;
        Object.assign(entry, placed);
        resortKeepingTurn(state);
      }
    }
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);
  }, 'INIT_UPDATE'));

  socket.on(C2S.INIT_NEXT, safe(socket, () => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') return;
    const state = initiative.get(d.campaignId);
    if (state.entries.length === 0) return;
    const prevChar = combatantChar(state, state.turnIdx);
    state.turnIdx++;
    if (state.turnIdx >= state.entries.length) {
      state.turnIdx = 0;
      state.round++;
      redealRoundCards(io, d.campaignId, state);
    }
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);
    finishTurnTransition(io, d.campaignId, state, prevChar);
  }, 'INIT_NEXT'));

  /**
   * A player ends their OWN character's turn. Same advance as INIT_NEXT, but
   * authorised against the combatant currently up rather than the DM role —
   * and only for whoever controls them, so nobody can skip someone else's turn.
   */
  socket.on(C2S.INIT_END_TURN, safe(socket, () => {
    const d = requireCampaign(socket);
    const state = initiative.get(d.campaignId);
    if (!state.active || state.entries.length === 0) return;
    const current = state.entries[state.turnIdx];
    if (!current) return;
    if (d.role !== 'dm') {
      const tok = current.tokenId ? tokens.byId(current.tokenId) : undefined;
      const ch = tok?.characterId ? characters.byId(tok.characterId) : undefined;
      if (!ch || ch.ownerUserId !== d.userId) {
        emitError(socket, "It isn't your turn.");
        return;
      }
    }
    const prevChar = combatantChar(state, state.turnIdx);
    state.turnIdx++;
    if (state.turnIdx >= state.entries.length) {
      state.turnIdx = 0;
      state.round++;
      redealRoundCards(io, d.campaignId, state);
    }
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);
    finishTurnTransition(io, d.campaignId, state, prevChar);
    const next = state.entries[state.turnIdx];
    const msg = chat.add(d.campaignId, {
      userId: null, fromName: 'System', kind: 'system',
      // Two lines: who finished, then who is up. One run-on sentence buried
      // the handover, which is the half people actually need to read.
      // .chat-text is pre-wrap, so the newline survives to the log.
      text: `⏭ ${current.name} ends their turn\n⏭ ${next?.name ?? '—'} is up (Round ${state.round}).`,
      roll: null, recipients: null,
    });
    io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
  }, 'INIT_END_TURN'));

  /**
   * SWADE Soak: spend a Benny, roll Vigor, and the success plus each raise
   * removes one of the wounds just taken. Soaking every one of them shakes
   * off the Shaken too, and dropping back to MAX_WOUNDS or fewer stands an
   * incapacitated Wild Card back up. The offer was recorded when the wounds
   * landed; it expires if ignored.
   */
  socket.on(C2S.SOAK_ROLL, safe(socket, ({ characterId, spend }: SoakRollPayload) => {
    if (!rollGate(socket)) return;
    const d = requireCampaign(socket);
    const ch = characters.byId(characterId);
    if (!ch || ch.campaignId !== d.campaignId) return;
    if (d.role !== 'dm' && ch.ownerUserId !== d.userId) return;
    const offer = takeSoakOffer(characterId);
    if (!offer) return;
    if (!spend) return; // declined — the wounds stand
    if (bennyPurse(d.campaignId, ch).total <= 0) return;
    // The new wounds do not penalise the roll to soak them: offset the wound
    // penalty by the wounds in this offer.
    const expr = traitExpr(ch.sheet, dieSides(String(ch.sheet.vigor ?? 'd4')),
      // …and Nerves of Steel already ignores some of them, so only hand back
      // what the roll would really have been charged.
      woundPenalty({ ...ch.sheet, wounds: Math.max(0, num(ch.sheet, 'wounds', 0) - offer.wounds) }) - woundPenalty(ch.sheet)
      + soakBonus(ch.sheet));
    // Soaking spends a Benny outside the Benny menu, so it needs the coin
    // flipped here too — otherwise the one use that most deserves the
    // table's attention would be the one it never sees. The chip is spent and
    // announced now; the Vigor dice wait for the coin to land, so the two
    // animations take their turn instead of talking over each other.
    flipBenny(io, d.campaignId, ch.name, 'to Soak Wounds');
    spendOneBenny(io, d.campaignId, ch);
    postStatusLine(io, d.campaignId, `🪙 ${ch.name} spends a Benny to Soak ${offer.wounds} Wound${offer.wounds === 1 ? '' : 's'}.`);
    setTimeout(() => soakAfterCoin(io, d, ch.id, offer.wounds, expr), BENNY_FLIP_MS);
  }, 'SOAK_ROLL'));

  /** The Vigor roll a Soak buys, made once the coin has finished flipping. */
  function soakAfterCoin(
    io2: Server, d: ReturnType<typeof requireCampaign>, chId: string, offerWounds: number, expr: string,
  ): void {
    const ch = characters.byId(chId);
    if (!ch) return;
    const breakdown = roll(expr);
    const { removed, woundsAfter } = applySoakResult(io2, d.campaignId, ch, offerWounds, breakdown.total, 0);
    // The Soak is a Vigor roll like any other, and the book lets a Benny
    // reroll it. Recorded with the offer so the reroll can take MORE wounds
    // off this same attack rather than just print a better number.
    recordSoakRoll(io2, d.campaignId, characters.byId(ch.id) ?? ch, expr, breakdown.total, offerWounds, removed);
    const text = removed > 0
      ? `${ch.name} Soaks — ${removed} Wound${removed === 1 ? '' : 's'} soaked (now ${woundsAfter})${removed === offerWounds ? ', no longer Shaken' : ''}`
      : `${ch.name} Soaks — the Vigor roll fails, the wounds stand`;
    const msg = chat.add(d.campaignId, {
      userId: d.userId, fromName: d.username, fromCharacter: ch.name, characterId: ch.id, kind: 'roll', text,
      roll: { ...breakdown, outcome: removed > 0 ? 'success' as const : 'failure' as const }, recipients: null,
      callout: { what: 'Soaking Wounds — Vigor', tone: 'benny' },
    });
    io2.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
    noteBennyRollMessage(ch.id, 'trait', msg.id);
    emitBennyState(io2, d.campaignId, characters.byId(ch.id) ?? ch);
  }

  /**
   * Answer the live grenade at your feet. The blast is parked mid-resolution
   * waiting on this, so every path through here MUST end in either a resumed
   * blast or a still-running fuse — a return that does neither leaves the
   * grenade hanging until the grace period bails it out.
   */
  socket.on(C2S.BLAST_RESPONSE, safe(socket, ({ blastId, characterId, choice }: BlastResponsePayload) => {
    if (!rollGate(socket)) return;
    const d = requireCampaign(socket);
    const pb = pendingBlasts.get(blastId);
    // Already settled by someone faster, or the fuse ran out mid-click.
    if (!pb || pb.settled || pb.campaignId !== d.campaignId) return;
    const cand = [...pb.candidates.values()].find((c) => c.characterId === characterId);
    if (!cand) { emitError(socket, 'That character is not standing in the blast.'); return; }
    const ch = characters.byId(characterId);
    if (!ch || ch.campaignId !== d.campaignId) return;
    if (d.role !== 'dm' && ch.ownerUserId !== d.userId) {
      emitError(socket, 'You can only answer for your own character.');
      return;
    }

    if (choice === 'none') {
      // Standing fast is not a claim on the grenade — it only drops this one
      // out of the queue. The blast waits for the others, or for the fuse.
      pb.candidates.delete(cand.tokenId);
      if (pb.candidates.size === 0 && claimBlast(io, pb)) pb.resume({});
      return;
    }

    if (choice === 'cover') {
      if (!claimBlast(io, pb)) return;
      const toughness = Math.round(Number(systemFor(ch.system).derive(ch.sheet).toughness)) || 4;
      // No roll to make — you either lie on it or you don't. runGroupSave
      // posts the line, doubles their damage and shields everyone else.
      pb.resume({ cover: { tokenId: cand.tokenId, name: cand.name, toughness } });
      return;
    }

    // Hot Potato: snatch it up and hurl it back. One attempt for the whole
    // blast — claiming it here is what makes it "one attempt only".
    if (!claimBlast(io, pb)) return;
    const br = roll(traitExpr(ch.sheet, skillDie(ch.sheet, 'Athletics'), cand.potatoMod));
    const critFail = critFailFor(io, d.campaignId, ch, br.dice);
    const caught = !critFail && br.total >= 4;
    const holdTag = cand.onHold ? ' on Hold' : '';

    let mod: BlastMod = {};
    let text: string;
    if (critFail) {
      // Fumbled the catch — it goes off in their hand, exactly as a botched
      // cook does: re-centred on them, at damage as if thrown with a raise.
      const tok = tokens.byId(cand.tokenId);
      if (tok) mod = { aimHex: { q: tok.q, r: tok.r } };
      // Damage as if thrown with a raise, the same as a botched cook.
      mod.damageExpr = usableAmount(pb.damageExpr) ? `${pb.damageExpr}+1d6!` : pb.damageExpr;
      text = `${cand.name} grabs at ${pb.label} (Athletics ${fmtMod(cand.potatoMod)}${holdTag}) — CRITICAL FAILURE: it goes off in their hand!`;
    } else if (caught) {
      mod = { aimHex: pb.throwerHex };
      text = `🤾 ${cand.name} snatches ${pb.label} up and hurls it back (Athletics ${fmtMod(cand.potatoMod)}${holdTag}) — it lands back at ${pb.throwerName}'s feet!`;
    } else {
      text = `${cand.name} fumbles for ${pb.label} (Athletics ${fmtMod(cand.potatoMod)}${holdTag}) and can't get hold of it in time.`;
    }
    const msg = chat.add(d.campaignId, {
      userId: d.userId, fromName: d.username, fromCharacter: ch.name, characterId: ch.id, kind: 'roll',
      text, roll: { ...br, outcome: caught ? 'success' as const : 'failure' as const }, recipients: null,
    });
    io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
    // Let the catch roll land on screen before the thing detonates.
    setTimeout(() => pb.resume(mod), diceSettleDelayMs(br.dice));
  }, 'BLAST_RESPONSE'));

  // A Shaken combatant answers the prompt: make the Spirit roll now.
  socket.on(C2S.SHAKEN_ROLL, safe(socket, ({ characterId }: ShakenRollPayload) => {
    if (!rollGate(socket)) return;
    const d = requireCampaign(socket);
    const ch = characters.byId(characterId);
    if (!ch || ch.campaignId !== d.campaignId || ch.system !== 'swade') return;
    if (d.role !== 'dm' && ch.ownerUserId !== d.userId) return;
    if (!conditionsOf(ch.sheet).includes('shaken')) return;
    resolveShakenRecovery(io, d.campaignId, ch);
  }, 'SHAKEN_ROLL'));

  // A Bleeding Out player answers the prompt: make the Vigor roll now.
  socket.on(C2S.BLEED_ROLL, safe(socket, ({ characterId }: BleedRollPayload) => {
    if (!rollGate(socket)) return;
    const d = requireCampaign(socket);
    const ch = characters.byId(characterId);
    if (!ch || ch.campaignId !== d.campaignId || ch.system !== 'swade') return;
    if (d.role !== 'dm' && ch.ownerUserId !== d.userId) return;
    // Healed (or already stabilized) since the prompt went out? Nothing owed.
    if (!conditionsOf(ch.sheet).includes('bleeding')) return;
    resolveBleedingOut(io, d.campaignId, ch);
  }, 'BLEED_ROLL'));

  // SWADE Aim: the whole turn spent drawing a bead — stationary, nothing
  // else done first. Pays out on the FIRST action of the next turn.
  socket.on(C2S.COMBAT_AIM, safe(socket, ({ characterId, tokenId }: CombatAimPayload) => {
    const d = requireCampaign(socket);
    const ch = characters.byId(characterId);
    if (!ch || ch.campaignId !== d.campaignId || ch.system !== 'swade') return;
    if (d.role !== 'dm' && ch.ownerUserId !== d.userId) return;
    const tok = tokens.byId(tokenId);
    if (!tok || tok.characterId !== ch.id) return;
    if (conditionsOf(ch.sheet).includes('aiming')) { emitError(socket, `${ch.name} is already aiming.`); return; }
    if (conditionCombat(conditionsOf(ch.sheet)).incapacitated || conditionsOf(ch.sheet).includes('shaken')) {
      emitError(socket, `${ch.name} is in no state to aim.`);
      return;
    }
    const combat = initiative.get(d.campaignId).active;
    if (combat) {
      if (movedThisTurn(d.campaignId, tok.id)) {
        emitError(socket, 'Aiming means standing perfectly still — this token has already moved this turn.');
        return;
      }
      if ((swadeActionCounts.get(d.campaignId)?.get(ch.id) ?? 0) > 0) {
        emitError(socket, 'Aiming takes the whole turn — it must be the only thing done.');
        return;
      }
    }
    persistSheet(io, d.campaignId, ch, { conditions: [...conditionsOf(ch.sheet), 'aiming'] });
    setAimState(d.campaignId, ch.id, combat ? 'fresh' : 'ready');
    postStatusLine(io, d.campaignId, combat
      ? `🎯 ${ch.name} takes aim — the rest of the turn is spent drawing a bead.`
      : `🎯 ${ch.name} takes aim.`);
  }, 'COMBAT_AIM'));

  // A Stunned combatant answers the prompt: make the free Vigor roll now.
  socket.on(C2S.STUN_ROLL, safe(socket, ({ characterId }: StunRollPayload) => {
    if (!rollGate(socket)) return;
    const d = requireCampaign(socket);
    const ch = characters.byId(characterId);
    if (!ch || ch.campaignId !== d.campaignId || ch.system !== 'swade') return;
    if (d.role !== 'dm' && ch.ownerUserId !== d.userId) return;
    if (!conditionsOf(ch.sheet).includes('stunned')) return;
    resolveStunRecovery(io, d.campaignId, ch);
  }, 'STUN_ROLL'));

  // A downed Wild Card faces the music: the Incapacitation Vigor roll.
  socket.on(C2S.INCAP_ROLL, safe(socket, ({ characterId }: IncapRollPayload) => {
    if (!rollGate(socket)) return;
    const d = requireCampaign(socket);
    const ch = characters.byId(characterId);
    if (!ch || ch.campaignId !== d.campaignId || ch.system !== 'swade') return;
    if (d.role !== 'dm' && ch.ownerUserId !== d.userId) return;
    // Soaked back up (or healed) since the window opened? Nothing owed.
    if (!conditionsOf(ch.sheet).includes('incapacitated')) return;
    resolveIncapacitation(io, d.campaignId, ch);
  }, 'INCAP_ROLL'));

  // DM skips the Incapacitation roll for one of their own Wild Cards and
  // takes it straight out of the fight.
  socket.on(C2S.INCAP_DEATH, safe(socket, ({ characterId }: IncapDeathPayload) => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') { emitError(socket, 'Only the DM can call a death outright.'); return; }
    const ch = characters.byId(characterId);
    if (!ch || ch.campaignId !== d.campaignId || ch.system !== 'swade') return;
    if (!conditionsOf(ch.sheet).includes('incapacitated')) return;
    const conds = [...new Set([...conditionsOf(ch.sheet).filter((c) => c !== 'bleeding'), 'dead'])];
    persistSheet(io, d.campaignId, ch, { conditions: conds, hp: 0 });
    postStatusLine(io, d.campaignId, `💀 ${ch.name} has died.`);
  }, 'INCAP_DEATH'));

  // DM hands a character a Benny — always a public moment, so it's announced.
  socket.on(C2S.BENNY_AWARD, safe(socket, ({ characterId }: BennyAwardPayload) => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') { emitError(socket, 'Only the DM hands out Bennies.'); return; }
    const ch = characters.byId(characterId);
    if (!ch || ch.campaignId !== d.campaignId || ch.system !== 'swade') return;
    persistSheet(io, d.campaignId, ch, { bennies: num(ch.sheet, 'bennies', 0) + 1 });
    postStatusLine(io, d.campaignId, `🪙 The DM awards ${ch.name} a Benny!`);
  }, 'BENNY_AWARD'));

  /**
   * A new session. Bennies are drawn fresh at the start of one and discarded
   * at the end — they are not a resource that carries over, and a table that
   * never resets them slowly drifts into either poverty or a hoard.
   *
   * Heroes draw three plus their Luck Edges. NPC Wild Cards get the two the
   * book allots them. The GM's own pool refills to one per player character.
   * Fatigue clears too: it is the one condition the rules expect a night's
   * rest to mend, and a new session is at least that.
   */
  socket.on(C2S.SESSION_START, safe(socket, () => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') { emitError(socket, 'Only the DM starts a session.'); return; }
    const campaign = campaigns.byId(d.campaignId)!;
    if (campaign.system !== 'swade') { emitError(socket, 'Bennies are a SWADE thing.'); return; }
    const all = characters.forCampaign(d.campaignId).filter((c) => c.system === 'swade');
    const heroes = all.filter((c) => c.ownerUserId);
    for (const ch of heroes) {
      persistSheet(io, d.campaignId, ch, { bennies: swadeBennyMax(ch.sheet), fatigue: 0 });
    }
    for (const ch of all.filter((c) => !c.ownerUserId && c.sheet.wildCard !== false)) {
      persistSheet(io, d.campaignId, ch, { bennies: 2, fatigue: 0 });
    }
    const pool = campaigns.setGmBennies(d.campaignId, heroes.length);
    io.to(dmRoom(d.campaignId)).emit(S2C.GM_BENNIES, { count: pool });
    postStatusLine(io, d.campaignId,
      `🪙 A new session begins. ${heroes.length} hero${heroes.length === 1 ? '' : 'es'} draw a fresh hand of Bennies;`
      + ` the GM's pool holds ${pool}.`);
  }, 'SESSION_START'));

  // The Benny menu: every automatable use from the SWADE Benny table. Soak
  // rides the existing SOAK_ROLL flow; everything else lands here.
  socket.on(C2S.BENNY_USE, safe(socket, ({ characterId, use, messageId }: BennyUsePayload) => {
    if (!rollGate(socket)) return;
    const d = requireCampaign(socket);
    const ch = characters.byId(characterId);
    if (!ch || ch.campaignId !== d.campaignId || ch.system !== 'swade') return;
    if (d.role !== 'dm' && ch.ownerUserId !== d.userId) {
      emitError(socket, 'That is not your character.');
      return;
    }
    // Their own hand, and — for the DM's own characters — the GM's pool
    // behind it. See bennyPurse: an Extra has only the pool.
    const purse = bennyPurse(d.campaignId, ch);
    if (purse.total <= 0) {
      emitError(socket, purse.pool === 0 && !ch.ownerUserId
        ? `${ch.name} has nothing to spend, and the GM's pool is empty.`
        : `${ch.name} has no Bennies left.`);
      return;
    }
    const spendBenny = (extra: Record<string, unknown> = {}): Character => {
      // Every use funnels through here, so this is the one place the coin has
      // to be flipped from — no way to spend a Benny without the table seeing it.
      flipBenny(io, d.campaignId, ch.name, BENNY_REASON[use] ?? 'to change their fate');
      return spendOneBenny(io, d.campaignId, characters.byId(ch.id) ?? ch, extra)
        ?? (characters.byId(ch.id) ?? ch);
    };
    const postRoll = (text: string, breakdown: ReturnType<typeof roll>, ok: boolean, what = 'a Benny reroll') => {
      const msg = chat.add(d.campaignId, {
        userId: d.userId, fromName: d.username, fromCharacter: ch.name, characterId: ch.id, kind: 'roll', text,
        roll: { ...breakdown, outcome: ok ? 'success' as const : 'failure' as const }, recipients: null,
        callout: { what, tone: 'benny' as const },
      });
      io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
      return msg;
    };

    switch (use) {
      case 'recover-shaken': {
        // Spending a Benny removes Shaken outright — no roll needed.
        if (!conditionsOf(ch.sheet).includes('shaken')) {
          emitError(socket, `${ch.name} isn't Shaken.`);
          return;
        }
        spendBenny({ conditions: conditionsOf(ch.sheet).filter((c) => c !== 'shaken') });
        postStatusLine(io, d.campaignId, `🪙 ${ch.name} spends a Benny and is no longer Shaken.`);
        break;
      }
      case 'reroll-trait':
      case 'reroll-damage': {
        const asked = use === 'reroll-trait' ? 'trait' as const : 'damage' as const;
        // Right-clicked on a card: that card's roll. From the Benny menu: the latest.
        const rec = takeBennyRoll(ch.id, asked, typeof messageId === 'number' ? messageId : undefined);
        if (!rec) {
          emitError(socket, typeof messageId === 'number'
            ? `That roll can't be rerolled any more — rolls stay open for three hours, and not across a server restart.`
            : `${ch.name} has no ${asked} roll from the last three hours to reroll.`);
          emitBennyState(io, d.campaignId, ch);
          return;
        }
        const kind = rec.kind;
        // A Critical Failure ends the attempt and must be accepted — the one
        // thing a Benny cannot buy back. Refused before the chip is spent.
        if (rec.critFail) {
          emitError(socket, 'A Critical Failure cannot be rerolled — not even with a Benny.');
          return;
        }
        spendBenny();
        // Spending the chip and making the roll are two moments, so they get
        // two lines and two animations. The coin is thrown now and says what
        // it bought; the dice wait until it has landed and faded, because two
        // animations playing over each other is two nobody watches.
        postStatusLine(io, d.campaignId, `🪙 ${ch.name} spends a Benny to reroll ${rec.label}.`);
        // A resist reroll has to wait for the failure's effects to finish
        // landing (a damage roll may still be in the air), so it knows exactly
        // what a success should take back off.
        const resistWait = rec.resist ? Math.max(0, rec.resist.settleAt + 250 - Date.now() - BENNY_FLIP_MS) : 0;
        setTimeout(() => {
          const now = characters.byId(ch.id);
          if (!now) return;
          const b = roll(rec.expr);
          const better = b.total > rec.total;
          // A failed RESIST: the Stun, the Shaken, the Wound already landed.
          // A reroll that now beats the number takes exactly those back off;
          // one that still fails is banked again for another Benny.
          if (rec.resist && rec.tn !== undefined) {
            const tn = rec.tn;
            const rerollCrit = critFailFor(io, d.campaignId, now, b.dice);
            const best = Math.max(rec.total, rerollCrit ? 0 : b.total);
            const nowResists = best >= tn;
            const lifted = nowResists && rec.resist.effects
              ? reverseResistEffects(io, d.campaignId, now, rec.resist.effects) : [];
            const rerollMsg = postRoll(
              `${now.name} rerolls the resist against ${rec.resist.source} — ${b.total} vs TN ${tn}`
                + (better ? '' : ` (the original ${rec.total} stands)`) + '\n'
                + (nowResists
                  ? `RESISTED after all — ${lifted.length > 0 ? lifted.join(', ') : 'nothing left to undo'}`
                  : 'still FAILED — the effects stand'),
              b, nowResists, `rerolling the resist — ${rec.label}`,
            );
            if (rec.msgId && rerollMsg) {
              markObsolete(io, d.campaignId, rec.msgId,
                nowResists ? `Overturned by a Benny reroll — ${b.total} vs TN ${tn}.` : `Rerolled with a Benny — still a failure.`);
            }
            if (!nowResists && rerollMsg) {
              // Still failed: the same effects, open to one more Benny.
              recordResistRoll(io, d.campaignId, now, {
                expr: rec.expr, total: best, tn, label: rec.label, source: rec.resist.source,
                msgId: rerollMsg.id, critFail: rerollCrit, settleMs: 0, conditions: [],
                effects: rec.resist.effects,
              });
            }
            return;
          }
          // A Soak reroll is not just a better number on a card: the same
          // attack's Wounds come off for real. Keep whichever roll went
          // further, apply only what the first one did not, and re-record so
          // a second Benny can push it further still.
          if (rec.soak) {
            const best = Math.max(rec.total, b.total);
            const { removed, woundsAfter } = applySoakResult(
              io, d.campaignId, now, rec.soak.offerWounds, best, rec.soak.removed,
            );
            const gained = removed - rec.soak.removed;
            recordSoakRoll(io, d.campaignId, characters.byId(now.id) ?? now, rec.expr, best, rec.soak.offerWounds, removed);
            const soakMsg = postRoll(
              `${now.name} rerolls the Soak — ${b.total} vs the original ${rec.total}: `
              + (gained > 0
                ? `${gained} more Wound${gained === 1 ? '' : 's'} soaked (now ${woundsAfter})`
                : 'no better — the wounds stand'),
              b, gained > 0, 'rerolling the Soak — Vigor',
            );
            noteBennyRollMessage(now.id, 'trait', soakMsg.id);
            emitBennyState(io, d.campaignId, characters.byId(now.id) ?? now);
            return;
          }
          const rerollCrit = kind === 'trait' && critFailFor(io, d.campaignId, now, b.dice);
          // The reroll stands beside the original; whichever is higher counts.
          const best = Math.max(rec.total, b.total);
          // What the roll was always up against — a reroll is the same attempt
          // made again, not a competition with the last one. So the card is
          // red or green by whether it BEAT THE NUMBER, and says which number.
          const nowHits = rec.tn !== undefined ? best >= rec.tn : better;
          const turned = rec.tn !== undefined && rec.hit === false && nowHits;
          recordBennyRoll(
            io, d.campaignId, now, kind, rec.expr, best, rec.label, rerollCrit,
            rec.tn === undefined ? undefined
              : { tn: rec.tn, tnName: rec.tnName ?? 'TN', hit: nowHits, ...(nowHits ? {} : { onHit: rec.onHit }) },
            rec.onBetter,
          );
          // "HIT" is the word for an attack roll. Damage against Toughness is
          // the other question the same shape answers, and calling a 9 against
          // Toughness 8 a "hit" would be answering a question nobody asked.
          const dmgKind = kind === 'damage';
          const verdict = rec.tn === undefined
            ? (better ? 'the reroll counts!' : 'keep the original.')
            : `${best} vs ${rec.tnName ?? 'TN'} ${rec.tn} — `
              + (dmgKind
                ? (nowHits ? 'enough to tell' : 'not enough')
                : (nowHits ? 'HIT' : 'still a miss'))
              + (turned ? ', and it lands!' : better ? '' : ' (the original still stands)');
          const rerollMsg = postRoll(
            `${now.name} rerolls ${rec.label} — ${verdict}`,
            b, rec.tn === undefined ? better : nowHits, `rerolling ${rec.label}`,
          );
          // Two rolls now sit in the log for one attempt, and only one of them
          // counts. Cover the other rather than deleting it: the table watched
          // those dice land, and a log that quietly loses them is a log nobody
          // can follow. Which one loses depends on which was better.
          if (better && rec.msgId) {
            markObsolete(io, d.campaignId, rec.msgId, `Superseded by a Benny reroll — ${b.total} beat this ${rec.total}.`);
          } else if (!better && rerollMsg) {
            markObsolete(io, d.campaignId, rerollMsg.id,
              `The original ${rec.total} still stands — this reroll came up ${b.total}.`);
          }
          // Whichever card counts is the one a FURTHER Benny should overtake.
          noteBennyRollMessage(now.id, kind, (better ? rerollMsg?.id : rec.msgId) ?? rerollMsg?.id ?? 0);
          emitBennyState(io, d.campaignId, characters.byId(now.id) ?? now);
          // A miss turned into a hit finishes the job it started: the damage
          // and everything that follows, run from the attack's own closure so
          // it is the same resolution the first roll would have had.
          if (turned && rec.onHit) {
            const land = rec.onHit;
            setTimeout(() => land(best), diceSettleDelayMs(b.dice));
          }
          // A better DAMAGE total lands too: the first total's Shaken or
          // Wounds come off and the new one is applied in their place. Before
          // this a reroll only posted a card and the target never noticed.
          // A Sweep's one roll does the same for everyone it was measured against.
          if (better && !rerollCrit && rec.onBetter) {
            const land = rec.onBetter;
            setTimeout(() => land(b.total), diceSettleDelayMs(b.dice));
          }
        }, BENNY_FLIP_MS + resistWait);
        break;
      }
      case 'redraw-card': {
        const state = initiative.get(d.campaignId);
        if (!state.active || !state.cardMode) {
          emitError(socket, 'No action cards are in play.');
          return;
        }
        const entry = state.entries.find((e) => {
          const t = e.tokenId ? tokens.byId(e.tokenId) : undefined;
          return t?.characterId === ch.id;
        });
        if (!entry) {
          emitError(socket, `${ch.name} isn't in the initiative order.`);
          return;
        }
        if (!state.deck || state.deck.length === 0) state.deck = shuffleDeck(buildDeck());
        const card = state.deck.shift()!;
        if (card.rank === 15) state.jokerDealt = true;
        const redrawJoker = card.rank === 15;
        state.drawCounter = (state.drawCounter ?? 0) + 1;
        const currentId = state.entries[state.turnIdx]?.id;
        entry.card = card;
        entry.value = card.rank;
        entry.drawSeq = state.drawCounter;
        sortInitiative(state);
        // Re-sorting must not steal the current combatant's turn.
        const keep = state.entries.findIndex((e) => e.id === currentId);
        if (keep >= 0) state.turnIdx = keep;
        flagChaseComplications(io, d.campaignId, state);
        initiative.set(d.campaignId, state);
        spendBenny();
        broadcastInitiative(io, d.campaignId);
        // A Joker bought with a Benny still turns the whole table's luck.
        if (redrawJoker) jokersWild(io, d.campaignId, ch.name, !!ch.ownerUserId);
        const msg = chat.add(d.campaignId, {
          userId: d.userId, fromName: d.username, kind: 'system',
          text: `🂠 ${ch.name} spends a Benny to redraw — draws the ${cardName(card)} ${cardShort(card)}`,
          roll: null, recipients: null,
        });
        const room = entry.hidden ? dmRoom(d.campaignId) : campaignRoom(d.campaignId);
        io.to(room).emit(S2C.CHAT, { msg });
        // Same table theater as any draw: the card flips over on screen.
        io.to(room).emit(S2C.INIT_CARD_DRAWN, { tokenId: entry.tokenId, name: ch.name, card, byUserId: d.userId });
        break;
      }
      case 'regain-pp': {
        const maxPp = num(ch.sheet, 'maxPp', 10);
        const pp = num(ch.sheet, 'pp', 0);
        if (pp >= maxPp) {
          emitError(socket, `${ch.name}'s Power Points are already full.`);
          return;
        }
        const after = Math.min(maxPp, pp + 5);
        spendBenny({ pp: after });
        postStatusLine(io, d.campaignId, `🪙 ${ch.name} spends a Benny to regain 5 Power Points (${pp} → ${after}).`);
        break;
      }
      case 'influence': {
        spendBenny();
        postStatusLine(io, d.campaignId, `🎭 ${ch.name} spends a Benny to influence the story.`);
        break;
      }
    }
  }, 'BENNY_USE'));

  // Hold: skip your turn now, keeping the right to jump back in later.
  socket.on(C2S.INIT_HOLD, safe(socket, () => {
    const d = requireCampaign(socket);
    const state = initiative.get(d.campaignId);
    if (!state.active || state.entries.length === 0) return;
    const current = state.entries[state.turnIdx];
    if (!current) return;
    if (d.role !== 'dm') {
      const tok = current.tokenId ? tokens.byId(current.tokenId) : undefined;
      const ch = tok?.characterId ? characters.byId(tok.characterId) : undefined;
      if (!ch || ch.ownerUserId !== d.userId) { emitError(socket, "It isn't your turn."); return; }
    }
    current.held = true;
    const prevChar = combatantChar(state, state.turnIdx);
    const prevIdx = state.turnIdx;
    state.turnIdx = (state.turnIdx + 1) % state.entries.length;
    if (state.turnIdx === 0 && prevIdx === state.entries.length - 1) {
      state.round++;
      redealRoundCards(io, d.campaignId, state);
    }
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);
    finishTurnTransition(io, d.campaignId, state, prevChar);
    const msg = chat.add(d.campaignId, {
      userId: null, fromName: 'System', kind: 'system',
      text: `⏸ ${current.name} holds their action.`, roll: null, recipients: null,
    });
    io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
  }, 'INIT_HOLD'));

  // A held combatant interrupts: they become the current turn right now.
  socket.on(C2S.INIT_ACT_NOW, safe(socket, ({ entryId }: { entryId: string }) => {
    const d = requireCampaign(socket);
    const state = initiative.get(d.campaignId);
    if (!state.active) return;
    const idx = state.entries.findIndex((e) => e.id === entryId && e.held);
    if (idx < 0) return;
    const entry = state.entries[idx];
    if (d.role !== 'dm') {
      const tok = entry.tokenId ? tokens.byId(entry.tokenId) : undefined;
      const ch = tok?.characterId ? characters.byId(tok.characterId) : undefined;
      if (!ch || ch.ownerUserId !== d.userId) { emitError(socket, 'You can only act for your own character.'); return; }
    }
    entry.held = false;
    state.entries.splice(idx, 1);
    const insertAt = idx < state.turnIdx ? state.turnIdx - 1 : state.turnIdx;
    state.entries.splice(insertAt, 0, entry);
    state.turnIdx = insertAt;
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);
    const msg = chat.add(d.campaignId, {
      userId: null, fromName: 'System', kind: 'system',
      text: `▶ ${entry.name} stops holding and acts now!`, roll: null, recipients: null,
    });
    io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
    // Their turn begins: run the usual start-of-turn recovery checks.
    const tok = entry.tokenId ? tokens.byId(entry.tokenId) : undefined;
    const ch = tok?.characterId ? characters.byId(tok.characterId) : undefined;
    if (ch?.system === 'swade') startOfTurnRecovery(io, d.campaignId, ch);
  }, 'INIT_ACT_NOW'));

  socket.on(C2S.INIT_PREV, safe(socket, () => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') return;
    const state = initiative.get(d.campaignId);
    if (state.entries.length === 0) return;
    const prevChar = combatantChar(state, state.turnIdx);
    state.turnIdx--;
    if (state.turnIdx < 0) {
      state.turnIdx = state.entries.length - 1;
      state.round = Math.max(1, state.round - 1);
    }
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);
    // Stepping back is a handover too. Without this the combatant given
    // their turn back kept last turn's spent Pace on the server and a stale
    // budget on their screen — a rewind that offered no ground to walk on.
    if (state.active) finishTurnTransition(io, d.campaignId, state, prevChar);
  }, 'INIT_PREV'));

  // The DM's drag and drop on the tracker: move a row to a gap, or drop it
  // onto another to group them on that row's card. The turn stays with
  // whoever has it — the pointer follows the person, not the row number.
  socket.on(C2S.INIT_MOVE, safe(socket, ({ entryId, targetId, where }: InitMovePayload) => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') { emitError(socket, 'Only the DM rearranges initiative.'); return; }
    if (where !== 'before' && where !== 'after' && where !== 'onto') return;
    const state = initiative.get(d.campaignId);
    const next = moveInitiativeEntry(state.entries, String(entryId), String(targetId), where);
    if (!next) return;
    const currentId = state.entries[state.turnIdx]?.id;
    state.entries = next;
    const idx = currentId ? state.entries.findIndex((e) => e.id === currentId) : -1;
    state.turnIdx = idx >= 0 ? idx : Math.min(state.turnIdx, Math.max(0, state.entries.length - 1));
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);
  }, 'INIT_MOVE'));

  socket.on(C2S.INIT_UNGROUP, safe(socket, ({ entryId }: InitUngroupPayload) => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') return;
    const state = initiative.get(d.campaignId);
    const next = ungroupInitiativeEntry(state.entries, String(entryId));
    if (!next) return;
    const currentId = state.entries[state.turnIdx]?.id;
    state.entries = next;
    const idx = currentId ? state.entries.findIndex((e) => e.id === currentId) : -1;
    if (idx >= 0) state.turnIdx = idx;
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);
  }, 'INIT_UNGROUP'));

  socket.on(C2S.INIT_SORT, safe(socket, () => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') return;
    const state = initiative.get(d.campaignId);
    // The DM's sort lets the cards (or rolls) decide again: hand placements
    // are forgotten, groups are kept.
    for (const e of state.entries) delete e.manualOrder;
    sortInitiative(state);
    state.turnIdx = 0;
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);
  }, 'INIT_SORT'));

  /**
   * The GM moves the world's clock forward.
   *
   * One intent for every scale, because every time-based rule in SWADE is the
   * same question asked at a different magnitude: how much has passed, and
   * what has that cost or mended. Each effect below decides for itself
   * whether this passage is enough to matter to it.
   *
   * Rounds are refused while combat is running: the initiative tracker is
   * already advancing them, and two things ticking durations means every
   * power runs out twice as fast.
   */
  socket.on(C2S.ADVANCE_TIME, safe(socket, ({ step }: AdvanceTimePayload) => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') { emitError(socket, 'Only the DM moves the clock.'); return; }
    const spec = TIME_STEPS.find((t) => t.id === step);
    if (!spec) return;
    if (spec.id === 'round' && initiative.get(d.campaignId).active) {
      emitError(socket, 'Combat is running — the initiative tracker advances rounds.');
      return;
    }
    const before = campaigns.clockSeconds(d.campaignId);
    const after = campaigns.setClockSeconds(d.campaignId, before + spec.seconds);
    io.to(campaignRoom(d.campaignId)).emit(S2C.CLOCK, { seconds: after });
    const notes = applyTimePassage(io, d.campaignId, spec.seconds, after);
    const card: SheetCard = {
      name: `⏱ ${spec.label} passes`,
      theme: 'card-info',
      chips: [{ text: clockLabel(after), tone: 'qty' }],
      notes: notes.length ? notes : ['Nothing on anyone’s sheet was waiting on the clock.'],
    };
    const msg = chat.add(d.campaignId, {
      userId: null, fromName: 'System', kind: 'system',
      text: `⏱ ${spec.label} passes — ${clockLabel(after)}${notes.length ? `. ${notes.join(' ')}` : '.'}`,
      card, roll: null, recipients: null,
    });
    io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
  }, 'ADVANCE_TIME'));

  socket.on(C2S.VEHICLE_OOC_ROLL, safe(socket, ({ characterId, roll: shouldRoll }: VehicleOocRollPayload) => {
    if (!rollGate(socket)) return;
    const d = requireCampaign(socket);
    if (d.role !== 'dm') return;
    if (!takeOocOffer(characterId)) return;
    const ch = characters.byId(characterId);
    if (!ch || ch.campaignId !== d.campaignId) return;
    if (!shouldRoll) {
      postStatusLine(io, d.campaignId, `🌀 ${ch.name}'s driver wrestles it back under control.`);
      return;
    }
    resolveOutOfControl(io, d.campaignId, ch);
  }, 'VEHICLE_OOC_ROLL'));

  socket.on(C2S.HEALING_ROLL, safe(socket, ({ roll: shouldRoll }: HealingRollPayload) => {
    if (!rollGate(socket)) return;
    const d = requireCampaign(socket);
    if (d.role !== 'dm') return;
    runNaturalHealing(io, d.campaignId, !!shouldRoll);
  }, 'HEALING_ROLL'));

  socket.on(C2S.REPAIR_ROLL, safe(socket, ({ roll: shouldRoll }: RepairRollPayload) => {
    if (!rollGate(socket)) return;
    const d = requireCampaign(socket);
    if (d.role !== 'dm') return;
    runRepairs(io, d.campaignId, !!shouldRoll);
  }, 'REPAIR_ROLL'));

  socket.on(C2S.AFTERMATH_ROLL, safe(socket, ({ roll: shouldRoll }: AftermathRollPayload) => {
    if (!rollGate(socket)) return;
    const d = requireCampaign(socket);
    if (d.role !== 'dm') return;
    aftermathForExtras(io, d.campaignId, !!shouldRoll);
  }, 'AFTERMATH_ROLL'));

  /**
   * Start a chase.
   *
   * The track is a row of Chase Cards from a SECOND deck — it is scenery for
   * distance, not initiative, and drawing it from the action deck would foul
   * both. Everyone starts on the rearmost card; who is really ahead is the
   * GM's to arrange with a few Change Positions before the first round.
   *
   * A chase does not replace the fight. It deals Action Cards and runs on
   * this same tracker, which is exactly why a chase can contain attacks,
   * powers and Tests — the track only answers "how far apart is everyone".
   */
  socket.on(C2S.CHASE_START, safe(socket, ({ tokenIds, incrementId, trackLength }: ChaseStartPayload) => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') { emitError(socket, 'Only the DM starts a chase.'); return; }
    const state = initiative.get(d.campaignId);
    const wasFighting = state.active;
    const length = Math.max(3, Math.min(20, trackLength ?? CHASE_TRACK_DEFAULT));
    const track = shuffleDeck(buildDeck()).slice(0, length);

    const participants: ChaseParticipant[] = [];
    for (const tokenId of tokenIds) {
      const tok = tokens.byId(tokenId);
      if (!tok) continue;
      const ch = tok.characterId ? characters.byId(tok.characterId) : undefined;
      // Everyone in the chase needs a slot in the turn order; add anyone the
      // DM picked who is not already in it.
      let entry = state.entries.find((e) => e.tokenId === tokenId);
      if (!entry) {
        entry = {
          id: newId(), tokenId, name: tok.name, value: 0, hidden: tok.layer === 'gm',
          ownerUserId: ch?.ownerUserId ?? null, color: tok.color ?? null,
        };
        state.entries.push(entry);
      }
      // What they are travelling IN decides both the skill and the Top Speed:
      // the vehicle they are aboard if any, otherwise their own legs.
      const mount = tok.mountedOn ? tokens.byId(tok.mountedOn) : null;
      const mountCh = mount?.characterId ? characters.byId(mount.characterId) : undefined;
      const vehicleSheet = mountCh && isVehicle(mountCh.sheet) ? mountCh.sheet
        : ch && isVehicle(ch.sheet) ? ch.sheet : null;
      participants.push({
        entryId: entry.id, tokenId, name: tok.name, cardIdx: 0,
        maneuverSkill: vehicleSheet ? maneuveringSkillFor(vehicleSheet) : mount ? 'Riding' : 'Athletics',
        topSpeed: vehicleSheet ? num(vehicleSheet, 'topSpeed', 0) : 0,
        color: tok.color ?? null,
      });
    }
    if (participants.length === 0) { emitError(socket, 'Pick at least one token for the chase.'); return; }

    // A chase runs on Action Cards like any other fight. Anyone it just added
    // to the tracker has none yet, and an entry with no card sits at a bare
    // "0" that says nothing about why it is where it is — so they draw one
    // now, and the order becomes the order the cards say it is.
    const dealing = state.entries.filter((e) => !e.card && !e.held);
    if (dealing.length > 0) {
      state.cardMode = true;
      if (!state.deck || state.deck.length === 0) state.deck = shuffleDeck(buildDeck());
      for (const entry of dealing) {
        const { card } = drawActionCard(state, sheetForToken(entry.tokenId));
        if (card.rank === 15) state.jokerDealt = true;
        state.drawCounter = (state.drawCounter ?? 0) + 1;
        entry.card = card;
        entry.value = card.rank;
        entry.drawSeq = state.drawCounter;
      }
      sortInitiative(state);
      state.turnIdx = 0;
    }

    state.chase = { incrementId, track, participants };
    state.active = true;
    // Remember whether this chase IS the fight. If it is, calling it off puts
    // the tracker away too — a track torn down and a turn order still ticking
    // over is a fight nobody started.
    state.chaseOwnsCombat = !wasFighting;
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);
    postStatusLine(io, d.campaignId,
      `🏁 A chase begins — ${participants.length} in it, ${length} Chase Cards laid out, ${chaseIncrement(incrementId)} yards a card.`);
    for (const entry of dealing) {
      if (entry.hidden || !entry.card) continue;
      postStatusLine(io, d.campaignId, `🂠 ${entry.name} draws the ${cardName(entry.card)} ${cardShort(entry.card)}.`);
    }
    for (const entry of dealing) {
      if (entry.card?.rank === 15) {
        jokersWild(io, d.campaignId, entry.name, entry.tokenId ? isPlayerSideToken(entry.tokenId) : false, !!entry.hidden);
      }
    }
  }, 'CHASE_START'));

  socket.on(C2S.CHASE_END, safe(socket, () => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') return;
    const state = initiative.get(d.campaignId);
    if (!state.chase) return;
    const ownedCombat = state.chaseOwnsCombat === true;
    delete state.chase;
    delete state.chaseOwnsCombat;
    postStatusLine(io, d.campaignId, '🏁 The chase is over.');
    // The chase was the whole fight: clearing the track clears the tracker
    // with it, aftermath offer and all, exactly as ending combat would.
    if (ownedCombat) {
      initiative.set(d.campaignId, { entries: [], turnIdx: 0, round: 1, active: false });
      resetSwadeTurnMoves(d.campaignId);
      clearTurnLedger(d.campaignId);
      broadcastInitiative(io, d.campaignId);
      offerAftermath(io, d.campaignId);
      return;
    }
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);
  }, 'CHASE_END'));

  // ---------- Dramatic Tasks ----------
  //
  // The task rides the tracker (see swadeDramaticTask.ts): it starts on the
  // current round and reads its own round off the tracker's, so it needs no
  // hook in any of the places a round advances or rewinds.

  /** The line every token change posts: what moved, and where it stands. */
  const taskLine = (campaignId: string, round: number, task: DramaticTaskState, lead: string) => {
    const tail = taskStatus(task, round) === 'complete'
      ? ` ✅ ${task.name} is done — ${task.tokens}/${task.tokensNeeded} Task Tokens.`
      : ` (${task.tokens}/${task.tokensNeeded}, round ${Math.min(taskRound(task, round), task.maxRounds)} of ${task.maxRounds})`;
    postStatusLine(io, campaignId, `⏳ ${lead}${tail}`);
  };

  socket.on(C2S.DTASK_START, safe(socket, ({ name, tokensNeeded, maxRounds }: DramaticTaskStartPayload) => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') { emitError(socket, 'Only the DM starts a Dramatic Task.'); return; }
    const state = initiative.get(d.campaignId);
    if (!state.active) {
      emitError(socket, 'Start the fight first: a Dramatic Task is dealt Action Cards each round, so it runs on the initiative tracker.');
      return;
    }
    const task = newDramaticTask(String(name ?? ''), Number(tokensNeeded), Number(maxRounds), state.round);
    state.dramaticTask = task;
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);
    postStatusLine(io, d.campaignId,
      `⏳ Dramatic Task: ${task.name} — ${task.tokensNeeded} Task Tokens in ${task.maxRounds} round${task.maxRounds === 1 ? '' : 's'}. A success earns a token and each raise another; anyone dealt a Club has a Complication (−2, and failing it is a disaster).`);
  }, 'DTASK_START'));

  socket.on(C2S.DTASK_ADJUST, safe(socket, ({ delta, why }: DramaticTaskAdjustPayload) => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') return;
    const state = initiative.get(d.campaignId);
    const task = state.dramaticTask;
    const n = Math.round(Number(delta));
    if (!task || !Number.isFinite(n) || n === 0) return;
    const reason = String(why ?? '').trim().slice(0, 80);
    adjustTaskTokens(task, Math.max(-30, Math.min(30, n)), 'GM', reason || 'by hand', state.round);
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);
    const moved = task.log[task.log.length - 1]?.delta ?? 0;
    if (moved === 0) return;
    taskLine(d.campaignId, state.round, task,
      `${moved > 0 ? '+' : ''}${moved} Task Token${Math.abs(moved) === 1 ? '' : 's'}${reason ? ` — ${reason}` : ''}.`);
  }, 'DTASK_ADJUST'));

  socket.on(C2S.DTASK_COUNT_ROLL, safe(socket, ({ messageId }: DramaticTaskCountRollPayload) => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') return;
    const state = initiative.get(d.campaignId);
    const task = state.dramaticTask;
    if (!task) { emitError(socket, 'No Dramatic Task is running.'); return; }
    const id = Number(messageId);
    if (!Number.isInteger(id) || chat.campaignOf(id) !== d.campaignId) return;
    if (task.countedMsgIds.includes(id)) { emitError(socket, 'That roll already counted toward the task.'); return; }
    const msg = chat.byId(id);
    if (!msg?.roll || !Number.isFinite(msg.roll.total)) { emitError(socket, 'Only a roll can count toward the task.'); return; }

    // A Club in this roller's hand this round is a Complication. Found by
    // the character the roll belongs to, through their token on the tracker.
    const entry = msg.characterId
      ? state.entries.find((e) => e.tokenId && tokens.byId(e.tokenId)?.characterId === msg.characterId)
      : undefined;
    const complication = isTaskComplication(entry?.card);
    const r = tokensForRoll(msg.roll.total, complication);
    const who = msg.fromCharacter ?? msg.fromName;
    const what = msg.actionName || msg.text || 'roll';

    task.countedMsgIds.push(id);
    if (task.countedMsgIds.length > 200) task.countedMsgIds.splice(0, task.countedMsgIds.length - 200);
    adjustTaskTokens(task, r.tokens, who,
      `${what}: ${r.adjusted}${complication ? ' (Complication −2)' : ''} — ${r.success ? (r.raises > 0 ? `success, ${r.raises} raise${r.raises === 1 ? '' : 's'}` : 'success') : 'failure'}`,
      state.round);
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);

    const club = complication ? ' after the Club’s −2' : '';
    const score = r.complicationFailed
      ? `♣ ${who} fails a Complication (${r.adjusted} after −2) — disaster: by the book the task fails, or the GM names a setback.`
      : r.tokens > 0
        ? `${who}: ${r.adjusted}${club} — ${r.raises > 0 ? `a success and ${r.raises} raise${r.raises === 1 ? '' : 's'}` : 'a success'}, +${r.tokens} Task Token${r.tokens === 1 ? '' : 's'}.`
        : `${who}: ${r.adjusted}${club} — no tokens.`;
    taskLine(d.campaignId, state.round, task, score);
  }, 'DTASK_COUNT_ROLL'));

  socket.on(C2S.DTASK_END, safe(socket, () => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') return;
    const state = initiative.get(d.campaignId);
    const task = state.dramaticTask;
    if (!task) return;
    const status = taskStatus(task, state.round);
    delete state.dramaticTask;
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);
    postStatusLine(io, d.campaignId, status === 'complete'
      ? `⏳ ${task.name} — succeeded with ${task.tokens}/${task.tokensNeeded} Task Tokens.`
      : `⏳ ${task.name} — ended at ${task.tokens}/${task.tokensNeeded} Task Tokens${status === 'outOfTime' ? ', out of time' : ''}.`);
  }, 'DTASK_END'));

  /**
   * Change Position, or drop back.
   *
   * The roll is the participant's own maneuvering skill — Driving at the
   * wheel, Boating at the tiller, Athletics on foot — plus the vehicle's
   * Handling, plus the Speed Bonus for having the better machine, plus 2 if
   * they spend their ACTION on it rather than taking it free. Success moves
   * one card, a raise two.
   *
   * Dropping back needs no roll and is the reason a chase has a rear:
   * anyone may fall away deliberately, and then may not manoeuvre again.
   */
  socket.on(C2S.CHASE_MOVE, safe(socket, ({ entryId, mode, direction }: ChaseMovePayload) => {
    const d = requireCampaign(socket);
    const state = initiative.get(d.campaignId);
    const chase = state.chase;
    if (!chase) { emitError(socket, 'No chase is running.'); return; }
    const me = chase.participants.find((p) => p.entryId === entryId);
    if (!me) return;
    const tok = me.tokenId ? tokens.byId(me.tokenId) : null;
    const ch = tok?.characterId ? characters.byId(tok.characterId) : undefined;
    if (d.role !== 'dm' && !(ch && ch.ownerUserId === d.userId)) {
      emitError(socket, 'That is not yours to drive.');
      return;
    }
    if (me.movedThisTurn) { emitError(socket, `${me.name} has already changed position this turn.`); return; }
    const wreck = wreckUnder(me);
    if (wreck) { emitError(socket, `${wreck.name} is a wreck — it is not going anywhere.`); return; }

    if (mode === 'dropBack') {
      me.cardIdx = clampToTrack(me.cardIdx - 1, chase.track.length);
      me.movedThisTurn = true;
      initiative.set(d.campaignId, state);
      broadcastInitiative(io, d.campaignId);
      postStatusLine(io, d.campaignId, `${me.name} drops back a Chase Card — no roll, and no more manoeuvring this turn.`);
      return;
    }

    // Handling under them and the Speed Bonus for the better machine ride
    // every maneuvering roll; spending the ACTION on it adds the book's +2.
    const { mod: baseMod, tags } = maneuverMods(chase, me, ch);
    let mod = baseMod;
    if (mode === 'action') { mod += 2; tags.push('+2 as an action'); }

    const sheet = ch?.sheet ?? {};
    const br = roll(traitExpr(sheet, skillDie(sheet, me.maneuverSkill), mod));
    const out = changePosition(br.total);
    const step = direction === 'forward' ? 1 : -1;
    if (out.success) me.cardIdx = clampToTrack(me.cardIdx + step * out.cards, chase.track.length);
    me.movedThisTurn = true;
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);

    const where = direction === 'forward' ? 'ahead' : 'back';
    const text = `${me.name} — ${me.maneuverSkill} to Change Position${tags.length ? ` [${tags.join(', ')}]` : ''}: `
      + (out.success
        ? `${out.cards} card${out.cards === 1 ? '' : 's'} ${where}${out.raise ? ' (raise!)' : ''}`
        : 'no ground gained');
    const msg = chat.add(d.campaignId, {
      userId: d.userId, fromName: d.username, fromCharacter: ch?.name ?? me.name,
      characterId: ch?.id ?? null, kind: 'roll', text,
      roll: { ...br, outcome: out.success ? 'success' as const : 'failure' as const }, recipients: null,
      callout: { what: `${me.maneuverSkill} — Change Position`, tone: 'trait' },
    });
    io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
    // Manoeuvring badly wrong is its own disaster, and what kind depends on
    // what you are travelling in.
    if (!out.success && ch && critFailFor(io, d.campaignId, ch, br.dice)) {
      setTimeout(() => {
        const live = initiative.get(d.campaignId);
        const pNow = live.chase?.participants.find((x) => x.entryId === me.entryId);
        if (!live.chase || !pNow) return;
        runChaseCritFailure(io, d.campaignId, live.chase, pNow, characters.byId(ch.id) ?? ch);
        initiative.set(d.campaignId, live);
        broadcastInitiative(io, d.campaignId);
      }, diceSettleDelayMs(br.dice));
    }
  }, 'CHASE_MOVE'));

  /**
   * A chase maneuver: everything you can spend the turn's ACTION on while the
   * track is out. Change Position is free and lives above; these cost the
   * action, one per turn, which is why they are gated on `actedThisTurn`
   * rather than on the free maneuver's own flag.
   *
   * Reach is checked here and not on the button: the client draws what it
   * thinks is possible, but the track is the server's.
   */
  socket.on(C2S.CHASE_ACTION, safe(socket, ({ entryId, action, targetEntryId }: ChaseActionPayload) => {
    if (!rollGate(socket)) return;
    const d = requireCampaign(socket);
    const state = initiative.get(d.campaignId);
    const chase = state.chase;
    if (!chase) { emitError(socket, 'No chase is running.'); return; }
    const me = chase.participants.find((p) => p.entryId === entryId);
    const spec = chaseAction(action);
    if (!me || !spec) return;
    const myTok = me.tokenId ? tokens.byId(me.tokenId) : null;
    const myChar = myTok?.characterId ? characters.byId(myTok.characterId) : undefined;
    if (d.role !== 'dm' && !(myChar && myChar.ownerUserId === d.userId)) {
      emitError(socket, 'That is not yours to drive.');
      return;
    }
    if (me.actedThisTurn) { emitError(socket, `${me.name} has already spent this turn's action.`); return; }
    // Boarding and leaping clear are exactly what you do FROM a wreck; the
    // rest of the list needs a machine that still works.
    const myWreck = wreckUnder(me);
    if (myWreck && action !== 'board' && action !== 'evade') {
      emitError(socket, `${myWreck.name} is a wreck — it is not going anywhere.`);
      return;
    }

    const target = targetEntryId ? chase.participants.find((p) => p.entryId === targetEntryId) ?? null : null;
    if (spec.reach !== null) {
      if (!target || target === me) { emitError(socket, `${spec.label} needs someone to do it to.`); return; }
      const gap = Math.abs(target.cardIdx - me.cardIdx);
      if (gap > spec.reach) {
        emitError(socket, `${target.name} is ${gap} Chase Card${gap === 1 ? '' : 's'} away — ${spec.label} reaches `
          + (spec.reach === 0 ? 'only your own card.' : 'one card.'));
        return;
      }
    }
    const targetTok = target?.tokenId ? tokens.byId(target.tokenId) : null;
    const targetChar = targetTok?.characterId ? characters.byId(targetTok.characterId) : undefined;
    const myVehicle = vehicleUnder(myTok);
    const targetVehicle = vehicleUnder(targetTok);

    const sheet = myChar?.sheet ?? {};
    const base = maneuverMods(chase, me, myChar);
    /** This participant's maneuvering roll, with whatever this action adds. */
    const rollMine = (extraMod = 0, extraTags: string[] = []) => ({
      br: roll(traitExpr(sheet, skillDie(sheet, me.maneuverSkill), base.mod + extraMod)),
      tags: [...base.tags, ...extraTags],
    });
    /** …and the other side's, for the opposed ones. */
    const rollTheirs = () => {
      const tsheet = targetChar?.sheet ?? {};
      const tb = target ? maneuverMods(chase, target, targetChar) : { mod: 0, tags: [] as string[] };
      const skill = target?.maneuverSkill ?? 'Athletics';
      return { br: roll(traitExpr(tsheet, skillDie(tsheet, skill), tb.mod)), tags: tb.tags };
    };
    const commit = () => { initiative.set(d.campaignId, state); broadcastInitiative(io, d.campaignId); };
    /**
     * One roll card. `ok` may be null for a roll whose verdict is not in yet —
     * an opposed roll is only half the story until the other half is thrown,
     * and a card that came up green before its opponent had rolled was
     * announcing a result nobody had seen.
     */
    const postRollCard = (
      who: Character | undefined, name: string, what: string, text: string,
      br: ReturnType<typeof roll>, ok: boolean | null,
    ) => {
      const msg = chat.add(d.campaignId, {
        userId: d.userId, fromName: d.username, fromCharacter: who?.name ?? name,
        characterId: who?.id ?? null, kind: 'roll', text,
        roll: { ...br, ...(ok === null ? {} : { outcome: ok ? 'success' as const : 'failure' as const }) },
        recipients: null,
        callout: { what, tone: 'trait' },
      });
      io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
    };
    /**
     * Keeping hold of what you are travelling in, after being forced or rammed.
     *
     * This is the VEHICLE rule and nothing more: a machine shoved hard enough
     * goes Out of Control unless its driver holds it. So a driver rolls, a
     * rider fights the reins, and somebody on their own two feet rolls
     * nothing — two runners shouldering each other owe no control roll to
     * anything, and asking for one was inventing a rule.
     *
     * Posted as a line rather than an animated card: one action should not
     * queue five throws on everybody's screen, and the throw that mattered was
     * the one that put them in this position.
     */
    const controlCheck = (p: ChaseParticipant, ch: Character | undefined, vehicle: Character | null, mod: number) => {
      const travel = travelOf(p);
      if (travel === 'foot') return;
      const skill = travel === 'mounted' ? 'Riding' : p.maneuverSkill;
      const psheet = ch?.sheet ?? {};
      const mods = maneuverMods(chase, p, ch);
      const br = roll(traitExpr(psheet, skillDie(psheet, skill), mods.mod + mod));
      const held = br.total >= 4;
      const what = vehicle ? vehicle.name : 'their mount';
      postStatusLine(io, d.campaignId,
        `${p.name} fights to keep hold of ${what} — ${skill} ${br.total} vs 4${mod ? ` (${mod})` : ''}: `
        + (held ? 'held it.' : travel === 'vehicle' ? 'lost it — Out of Control!' : 'the mount shies under them.'));
      if (held) return;
      if (travel === 'vehicle' && vehicle) resolveOutOfControl(io, d.campaignId, vehicle);
      else if (ch) applyConditionTo(io, d.campaignId, ch, 'distracted', 'fighting a bolting mount');
    };
    /**
     * A maneuvering roll of this actor's that went badly wrong. Routed by what
     * they are travelling in, and only ever after its own dice have landed.
     */
    const critCheck = (br: ReturnType<typeof roll>) => {
      if (!myChar || !critFailFor(io, d.campaignId, myChar, br.dice)) return;
      setTimeout(() => {
        const live = initiative.get(d.campaignId);
        const pNow = live.chase?.participants.find((x) => x.entryId === me.entryId);
        if (!live.chase || !pNow) return;
        runChaseCritFailure(io, d.campaignId, live.chase, pNow, characters.byId(myChar.id) ?? myChar);
        initiative.set(d.campaignId, live);
        broadcastInitiative(io, d.campaignId);
      }, diceSettleDelayMs(br.dice));
    };

    if (action === 'evade') {
      me.evading = true;
      me.actedThisTurn = true;
      commit();
      postStatusLine(io, d.campaignId,
        `〰️ ${me.name} drives evasively — −2 to attacks against them until their next turn, and −2 to their own.`);
      return;
    }

    if (action === 'holdSteady') {
      if (!myVehicle) { emitError(socket, `${me.name} is not driving anything to hold steady.`); return; }
      const { br, tags } = rollMine();
      const ok = br.total >= 4;
      if (ok) me.steadied = true;
      me.actedThisTurn = true;
      commit();
      postRollCard(myChar, me.name, `${me.maneuverSkill} — Hold Steady`,
        `${me.name} — ${me.maneuverSkill} to hold ${myVehicle.name} steady${tags.length ? ` [${tags.join(', ')}]` : ''}: `
        + (ok ? 'smooth as glass — nobody aboard suffers Unstable Platform this round.' : 'the ride stays rough (−2 to shoot from it).'),
        br, ok);
      if (!ok) critCheck(br);
      return;
    }

    if (action === 'flee') {
      const others = chase.participants.filter((p) => p !== me);
      if (others.length === 0) { emitError(socket, 'There is nobody left to flee from.'); return; }
      const gap = Math.min(...others.map((p) => Math.abs(p.cardIdx - me.cardIdx)));
      if (!canFlee(gap)) {
        emitError(socket, `Too close to break off — ${gap} Chase Card${gap === 1 ? '' : 's'} clear, and fleeing needs four.`);
        return;
      }
      const pen = fleePenalty(gap);
      const { br, tags } = rollMine(pen, [pen ? `${pen} Flee at ${gap} cards` : 'clean away — no penalty']);
      const ok = br.total >= 4;
      me.actedThisTurn = true;
      if (ok) chase.participants = chase.participants.filter((p) => p !== me);
      commit();
      postRollCard(myChar, me.name, `${me.maneuverSkill} — Flee`,
        `${me.name} — ${me.maneuverSkill} to break off${tags.length ? ` [${tags.join(', ')}]` : ''}: `
        + (ok ? 'gone — out of the chase.' : 'still in it.'),
        br, ok);
      if (!ok) critCheck(br);
      if (ok && chase.participants.length < 2) {
        delete state.chase;
        initiative.set(d.campaignId, state);
        broadcastInitiative(io, d.campaignId);
        postStatusLine(io, d.campaignId, '🏁 Nobody left to chase — the track comes down.');
      }
      return;
    }

    // Everything past here is opposed, and the reach check above has already
    // guaranteed a target.
    if (!target) return;

    if (action === 'force') {
      const mine = rollMine();
      const theirs = rollTheirs();
      const out = opposedManeuver(mine.br.total, theirs.br.total);
      me.actedThisTurn = true;
      // Both rolls go up before either verdict does — an opposed roll is not
      // decided until the second die lands.
      postRollCard(myChar, me.name, `${me.maneuverSkill} — Force`,
        `${me.name} crowds ${target.name}${mine.tags.length ? ` [${mine.tags.join(', ')}]` : ''}`,
        mine.br, null);
      postRollCard(targetChar, target.name, `${target.maneuverSkill} — holding the line`,
        `${target.name} refuses to give way${theirs.tags.length ? ` [${theirs.tags.join(', ')}]` : ''}`,
        theirs.br, null);
      commit();
      // The verdict — and the ground it costs — waits for the second roll's
      // dice to land. Reading "9 beats 3" while the 3 is still in the air is
      // being told the ending first.
      setTimeout(() => {
        postStatusLine(io, d.campaignId, out.success
          ? `↔️ ${me.name} ${mine.br.total} beats ${target.name} ${theirs.br.total}`
            + `${out.raise ? ' with a raise' : ''} — ${target.name} is forced back a Chase Card.`
          : `↔️ ${me.name} ${mine.br.total} against ${target.name} ${theirs.br.total} — held off.`);
        if (!out.success) return;
        const live = initiative.get(d.campaignId);
        const tNow = live.chase?.participants.find((x) => x.entryId === target.entryId);
        if (live.chase && tNow) {
          tNow.cardIdx = clampToTrack(tNow.cardIdx - 1, live.chase.track.length);
          initiative.set(d.campaignId, live);
          broadcastInitiative(io, d.campaignId);
          controlCheck(tNow, characters.byId(targetChar?.id ?? '') ?? targetChar, targetVehicle, out.raise ? -2 : 0);
        }
      }, diceSettleDelayMs(theirs.br.dice));
      if (!out.success) critCheck(mine.br);
      return;
    }

    if (action === 'ram') {
      const mine = rollMine();
      const theirs = rollTheirs();
      const out = opposedManeuver(mine.br.total, theirs.br.total);
      me.actedThisTurn = true;
      commit();
      // Neither card names a winner: the second roll decides it, and the line
      // below says so once both have landed. A card that came up green before
      // its opponent had thrown was telling the table the ending first.
      postRollCard(myChar, me.name, `${me.maneuverSkill} — Ram`,
        `${me.name} rams ${target.name}${mine.tags.length ? ` [${mine.tags.join(', ')}]` : ''}`,
        mine.br, null);
      postRollCard(targetChar, target.name, `${target.maneuverSkill} — swinging clear`,
        `${target.name} tries to swing clear${theirs.tags.length ? ` [${theirs.tags.join(', ')}]` : ''}`,
        theirs.br, null);
      if (!out.success) {
        // Same patience as the impact below: the miss is announced once the
        // dice that decided it have stopped.
        setTimeout(() => postStatusLine(io, d.campaignId,
          `💥 ${me.name} ${mine.br.total} against ${target.name} ${theirs.br.total} — swerved clear, no impact.`),
        diceSettleDelayMs(theirs.br.dice));
        critCheck(mine.br);
        return;
      }
      const rammer = myVehicle ?? myChar ?? null;
      const victim = targetVehicle ?? targetChar ?? null;
      const rammerTough = collisionToughness(rammer);
      const victimTough = collisionToughness(victim);
      const dmg = ramDamage(
        { toughness: rammerTough, size: num(rammer?.sheet ?? {}, 'size', 0) },
        { toughness: victimTough, size: num(victim?.sheet ?? {}, 'size', 0) },
      );
      // The arithmetic, in full. A collision does damage equal to how solid
      // the thing that hit you was, shifted by the Scale between you — and
      // that is a rule nobody can check against a bare "18 damage".
      const gapText = (n: number) => `${n >= 0 ? '+' : '−'} ${Math.abs(n)} Scale`;
      const ramCard: SheetCard = {
        name: `💥 ${me.name} rams ${target.name}`,
        theme: 'card-bad',
        chips: [
          {
            text: `${dmg.toTarget} to ${target.name}`, tone: 'penalty',
            title: `${me.name}'s Toughness ${rammerTough} ${gapText(dmg.scaleGap)} = ${dmg.toTarget}`,
          },
          {
            text: `${dmg.toRammer} back to ${me.name}`, tone: 'penalty',
            title: `${target.name}'s Toughness ${victimTough} ${gapText(-dmg.scaleGap)} = ${dmg.toRammer}`,
          },
          ...(dmg.tag ? [{ text: dmg.tag, tone: 'qty' }] : []),
        ],
        notes: [
          `${target.name} takes ${rammerTough} (${me.name}'s Toughness) ${gapText(dmg.scaleGap)} = ${dmg.toTarget}`,
          `${me.name} takes ${victimTough} (${target.name}'s Toughness) ${gapText(-dmg.scaleGap)} = ${dmg.toRammer}`,
          'Each of you takes the other one — how solid the thing that hit you was, shifted by the difference in Scale. A ram is never free.',
          'Both figures are raw damage: Toughness, armour and Soak still stand between it and a Wound.',
        ],
      };
      // The impact lands only once the dice that decided it have finished —
      // a token must never take damage before the table has seen why.
      setTimeout(() => {
        const ramMsg = chat.add(d.campaignId, {
          userId: d.userId, fromName: d.username, fromCharacter: myChar?.name ?? me.name,
          characterId: myChar?.id ?? null, kind: 'system',
          text: `💥 ${me.name} ${mine.br.total} beats ${target.name} ${theirs.br.total} — impact!`,
          card: ramCard, roll: null, recipients: null,
        });
        io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg: ramMsg });
        const v = victim ? characters.byId(victim.id) ?? victim : null;
        const r = rammer ? characters.byId(rammer.id) ?? rammer : null;
        if (v && dmg.toTarget > 0) applyHpDelta(io, d.campaignId, v, -dmg.toTarget, 'a ram', me.name);
        if (r && dmg.toRammer > 0) applyHpDelta(io, d.campaignId, r, -dmg.toRammer, 'a ram', target.name);
        controlCheck(target, characters.byId(targetChar?.id ?? '') ?? targetChar, targetVehicle, 0);
        controlCheck(me, characters.byId(myChar?.id ?? '') ?? myChar, myVehicle, 0);
      }, diceSettleDelayMs(theirs.br.dice));
      return;
    }

    if (action === 'board') {
      // You board the MACHINE, not the person: whatever they are riding, or
      // them if they are the vehicle.
      const boardTok = targetTok?.mountedOn ? tokens.byId(targetTok.mountedOn) : targetTok;
      if (!myTok) return;
      if (!boardTok || !boardTok.mountable) {
        emitError(socket, `${target.name} is not riding anything you could board.`);
        return;
      }
      if (boardTok.id === myTok.mountedOn) { emitError(socket, `${me.name} is already aboard ${boardTok.name}.`); return; }
      const br = roll(traitExpr(sheet, skillDie(sheet, 'Athletics'), BOARD_MOD));
      const critFail = myChar ? critFailFor(io, d.campaignId, myChar, br.dice) : false;
      let out = boardOutcome(br.total, critFail);
      const riders = tokens.forMap(myTok.mapId).filter((t) => t.mountedOn === boardTok.id && t.id !== myTok.id);
      const seats = Math.max(1, boardTok.maxRiders ?? 1);
      // Made the leap, but there is nowhere to land.
      if (out === 'aboard' && riders.length >= seats) {
        out = 'held';
        postStatusLine(io, d.campaignId, `${boardTok.name} is full — ${seats} aboard already, and nowhere to land.`);
      }
      me.actedThisTurn = true;
      postRollCard(myChar, me.name, 'Athletics — Board',
        `${me.name} leaps for ${boardTok.name} [−2 Board]: `
        + (out === 'aboard' ? 'aboard!' : out === 'held' ? 'thinks better of it and stays put.' : 'misses, and hits the road.'),
        br, out === 'aboard');
      if (out === 'aboard') {
        tokens.update(myTok.id, { mountedOn: boardTok.id });
        tokens.move(myTok.id, boardTok.q, boardTok.r);
        const up = tokens.byId(myTok.id)!;
        io.to(dmRoom(d.campaignId)).emit(S2C.TOKEN_UPSERTED, { token: up });
        for (const s2 of socketsSeeingToken(io, d.campaignId, up)) {
          s2.emit(S2C.TOKEN_MOVED, { tokenId: up.id, q: up.q, r: up.r });
        }
        // Aboard their machine, they travel with it from now on.
        me.cardIdx = target.cardIdx;
        syncMapVision(io, d.campaignId, myTok.mapId);
      } else if (out === 'fallen') {
        const fall = roll(FALL_FROM_VEHICLE_DAMAGE);
        chase.participants = chase.participants.filter((p) => p !== me);
        setTimeout(() => {
          postStatusLine(io, d.campaignId,
            `${me.name} hits the road at speed — ${FALL_FROM_VEHICLE_DAMAGE}: ${fall.total} damage.`);
          const who = myChar ? characters.byId(myChar.id) ?? myChar : null;
          if (who) {
            applyHpDelta(io, d.campaignId, who, -fall.total, 'a fall from a moving vehicle');
            applyConditionTo(io, d.campaignId, characters.byId(who.id) ?? who, 'prone', 'thrown from a vehicle');
          }
        }, diceSettleDelayMs(br.dice));
      }
      commit();
      return;
    }
  }, 'CHASE_ACTION'));

  socket.on(C2S.INIT_CLEAR, safe(socket, () => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') return;
    const ending = initiative.get(d.campaignId);
    initiative.set(d.campaignId, { entries: [], turnIdx: 0, round: 1, active: false });
    resetSwadeTurnMoves(d.campaignId);
    clearTurnLedger(d.campaignId);
    broadcastInitiative(io, d.campaignId);
    if (ending.active) offerAftermath(io, d.campaignId);
  }, 'INIT_CLEAR'));

  socket.on(C2S.INIT_ROLL_MAP, safe(socket, ({ mapId, includeGm }: InitRollMapPayload) => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') { emitError(socket, 'Only the DM rolls group initiative.'); return; }
    const map = maps.byId(mapId);
    if (!map || map.campaignId !== d.campaignId) throw new Error('Unknown map.');
    const state = initiative.get(d.campaignId);
    const existing = new Set(state.entries.map((e) => e.tokenId));
    let added = 0;
    for (const t of tokens.forMap(mapId)) {
      if (existing.has(t.id)) continue;
      if (t.layer === 'gm' && !includeGm) continue;
      const character = t.characterId ? characters.byId(t.characterId) : undefined;
      const expr = character ? systemFor(character.system).initiativeExpr(character.sheet) : '1d20';
      state.entries.push({
        id: newId(), tokenId: t.id, name: t.name,
        value: roll(expr).total, hidden: t.layer === 'gm',
      });
      added++;
    }
    sortInitiative(state);
    state.turnIdx = 0;
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);
    const msg = chat.add(d.campaignId, {
      userId: null, fromName: 'System', kind: 'system',
      text: `Rolled initiative for ${added} token${added === 1 ? '' : 's'}.`, roll: null, recipients: null,
    });
    io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
  }, 'INIT_ROLL_MAP'));

  socket.on(C2S.INIT_SET_ACTIVE, safe(socket, ({ active }: { active: boolean }) => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') return;
    const state = initiative.get(d.campaignId);
    const wasActive = state.active;
    state.active = !!active;
    if (active) {
      const msg = chat.add(d.campaignId, {
        userId: null, fromName: 'System', kind: 'system',
        text: `Combat begins! Round ${state.round}.`, roll: null, recipients: null,
      });
      io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
    }
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);
    if (wasActive && !state.active) offerAftermath(io, d.campaignId);
  }, 'INIT_SET_ACTIVE'));

  // ----- roll-your-own initiative (5e / SWN) -----

  // The DM calls for initiative: instead of the server silently rolling for
  // everyone, each combatant is put on the hook for their own roll. Players
  // get a prompt for their characters; the DM covers NPCs. Mirrors the SWADE
  // action-deck flow so both systems feel the same at the table.
  socket.on(C2S.INIT_ROLL_CALL, safe(socket, ({ mapId, includeGm }: InitRollCallPayload) => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') { emitError(socket, 'Only the DM calls for initiative.'); return; }
    const map = maps.byId(mapId);
    if (!map || map.campaignId !== d.campaignId) throw new Error('Unknown map.');

    const pendingRolls: PendingInitiative[] = [];
    for (const t of tokens.forMap(mapId)) {
      if (t.layer === 'gm' && !includeGm) continue;
      const character = t.characterId ? characters.byId(t.characterId) : undefined;
      pendingRolls.push({
        tokenId: t.id, name: t.name,
        ownerUserId: character?.ownerUserId ?? null,
        hidden: t.layer === 'gm',
      });
    }
    if (pendingRolls.length === 0) { emitError(socket, 'No tokens on this map to roll for.'); return; }

    // A fresh call clears the previous order — same as dealing a new deck.
    // Calling for initiative IS starting combat — the DM should not have to
    // flip a separate switch once everyone has rolled.
    const state: InitiativeState = {
      entries: [], turnIdx: 0, round: 1, active: true, pendingRolls,
    };
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);
    const msg = chat.add(d.campaignId, {
      userId: null, fromName: 'System', kind: 'system',
      text: `🎲 The DM calls for initiative — ${pendingRolls.filter((p) => !p.hidden).length} combatant(s) roll!`,
      roll: null, recipients: null,
    });
    io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
  }, 'INIT_ROLL_CALL'));

  // One combatant rolls their own initiative. Players roll for the characters
  // they own; the DM can roll for anyone (NPCs, or an absent player's token).
  // Each roll posts its own chat card, so the table sees every result land.
  socket.on(C2S.INIT_ROLL_MINE, safe(socket, ({ tokenId }: InitRollMinePayload) => {
    if (!rollGate(socket)) return;
    const d = requireCampaign(socket);
    const state = initiative.get(d.campaignId);
    const idx = (state.pendingRolls ?? []).findIndex((p) => p.tokenId === tokenId);
    if (idx < 0) { emitError(socket, 'That combatant has already rolled (or was never called on).'); return; }
    const pending = state.pendingRolls![idx];
    if (d.role !== 'dm' && pending.ownerUserId !== d.userId) {
      emitError(socket, 'You can only roll for your own character.');
      return;
    }

    const token = tokens.byId(pending.tokenId);
    const character = token?.characterId ? characters.byId(token.characterId) : undefined;
    const expr = character ? systemFor(character.system).initiativeExpr(character.sheet) : '1d20';
    const breakdown = roll(expr);

    state.pendingRolls!.splice(idx, 1);
    state.entries.push({
      id: newId(), tokenId: pending.tokenId, name: pending.name,
      value: breakdown.total, hidden: pending.hidden,
    });
    // Keep the order live as results come in: highest first, next up on top.
    sortInitiative(state);
    state.turnIdx = 0;
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);

    const msg = chat.add(d.campaignId, {
      userId: d.userId, fromName: d.username, kind: 'roll',
      text: `${pending.name}: initiative`, roll: breakdown, recipients: null,
    });
    io.to(pending.hidden ? dmRoom(d.campaignId) : campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
  }, 'INIT_ROLL_MINE'));

  // ----- SWADE action-deck initiative -----

  // DM calls for cards: shuffle a fresh 54-card deck (jokers included) and
  // put every token on the map on the owes-a-draw list. Player-owned tokens
  // are drawn by their player (a deck button pops on their screen); unowned
  // (NPC) tokens are drawn by the DM.
  socket.on(C2S.INIT_CARD_CALL, safe(socket, ({ mapId, includeGm, tokenIds, battleName }: InitCardCallPayload) => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') { emitError(socket, 'Only the DM deals action cards.'); return; }
    const campaign = campaigns.byId(d.campaignId)!;
    if (campaign.system !== 'swade') { emitError(socket, 'Action-deck initiative is a Savage Worlds thing.'); return; }
    const map = maps.byId(mapId);
    if (!map || map.campaignId !== d.campaignId) throw new Error('Unknown map.');

    // An explicit roster wins outright: the DM ticked these boxes, so a
    // gm-layer token they kept ticked belongs in the fight.
    const chosen = Array.isArray(tokenIds) && tokenIds.length > 0 ? new Set(tokenIds) : null;
    const pendingDraws: PendingCardDraw[] = [];
    for (const t of tokens.forMap(mapId)) {
      if (chosen ? !chosen.has(t.id) : (t.layer === 'gm' && !includeGm)) continue;
      const character = t.characterId ? characters.byId(t.characterId) : undefined;
      pendingDraws.push({
        tokenId: t.id, name: t.name,
        ownerUserId: character?.ownerUserId ?? null,
        hidden: t.layer === 'gm',
      });
    }
    if (pendingDraws.length === 0) { emitError(socket, 'No tokens on this map to deal to.'); return; }

    // The fight's name, if the DM gave it one. Trimmed and capped so a
    // pasted paragraph cannot become a chat banner.
    const title = typeof battleName === 'string' ? battleName.trim().slice(0, 60) : '';

    // Dealing the deck IS starting combat; see INIT_ROLL_CALL.
    const state: InitiativeState = {
      entries: [], turnIdx: 0, round: 1, active: true,
      cardMode: true, deck: shuffleDeck(buildDeck()), pendingDraws, drawCounter: 0,
    };
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);
    const msg = chat.add(d.campaignId, {
      userId: null, fromName: 'System', kind: 'system',
      text: title
        ? `⚔️ ${title} begins! — ${pendingDraws.filter((p) => !p.hidden).length} combatant(s) draw for initiative.`
        : `🂠 The DM deals action cards — ${pendingDraws.filter((p) => !p.hidden).length} combatant(s) draw for initiative!`,
      roll: null, recipients: null,
    });
    io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
  }, 'INIT_CARD_CALL'));

  /**
   * Someone wanders into a fight already in progress.
   *
   * The reinforcement draws one card and takes the place that card earns —
   * and nobody else redraws. That is the whole point: a wandering monster
   * arriving on round four must not cost the six people already fighting
   * their carefully-earned order.
   *
   * If the card lands them ABOVE the combatant currently acting, their slot
   * this round has already gone past, so they wait for the redeal — which
   * happens on its own, because the turn pointer only ever walks forward.
   */
  socket.on(C2S.INIT_DEAL_IN, safe(socket, ({ tokenId }: InitDealInPayload) => {
    const d = requireCampaign(socket);
    if (d.role !== 'dm') { emitError(socket, 'Only the DM deals someone into a fight in progress.'); return; }
    const state = initiative.get(d.campaignId);
    if (!state.active || !state.cardMode) { emitError(socket, 'No action-deck combat is running.'); return; }
    if ((state.pendingDraws ?? []).length > 0) {
      emitError(socket, 'The opening deal is still going — they can draw with everyone else.');
      return;
    }
    const token = tokens.byId(tokenId);
    if (!token || maps.byId(token.mapId)?.campaignId !== d.campaignId) { emitError(socket, 'Unknown token.'); return; }
    if (state.entries.some((e) => e.tokenId === tokenId)) {
      emitError(socket, `${token.name} is already in the initiative order.`);
      return;
    }

    const { card, discarded, plan } = drawActionCard(state, sheetForToken(tokenId));
    if (card.rank === 15) state.jokerDealt = true;
    state.drawCounter = (state.drawCounter ?? 0) + 1;
    const hidden = token.layer === 'gm';
    const entry = {
      id: newId(), tokenId, name: token.name,
      value: card.rank, hidden,
      card, drawSeq: state.drawCounter,
    };
    // Whoever is mid-turn keeps their turn: the pointer follows the person,
    // not the row number, because inserting above them would otherwise hand
    // the turn to whoever slid down into their slot.
    const currentId = state.entries[state.turnIdx]?.id;
    state.entries.push(entry);
    sortInitiative(state);
    const keep = state.entries.findIndex((e) => e.id === currentId);
    if (keep >= 0) state.turnIdx = keep;
    const joinedAt = state.entries.findIndex((e) => e.id === entry.id);
    const actsThisRound = joinedAt > state.turnIdx;
    flagChaseComplications(io, d.campaignId, state);
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);

    const room = hidden ? dmRoom(d.campaignId) : campaignRoom(d.campaignId);
    const msg = chat.add(d.campaignId, {
      userId: d.userId, fromName: d.username, kind: 'system',
      text: `🂠 ${token.name} joins the fight and draws the ${cardName(card)} ${cardShort(card)}`
        + (plan.reasons.length ? ` [${plan.reasons.join('; ')}]` : '')
        + (discarded.length ? ` — discarded ${discarded.map((c) => cardShort(c)).join(' ')}` : '')
        + (actsThisRound
          ? ` — they act this round (Round ${state.round}).`
          : ` — that slot has already passed, so they wait for Round ${state.round + 1}.`),
      roll: null, recipients: null,
    });
    io.to(room).emit(S2C.CHAT, { msg });
    io.to(room).emit(S2C.INIT_CARD_DRAWN, { tokenId, name: token.name, card, byUserId: d.userId, back: cardBackForToken(tokenId) });
    if (card.rank === 15) jokersWild(io, d.campaignId, token.name, isPlayerSideToken(tokenId), hidden);
  }, 'INIT_DEAL_IN'));

  // One combatant draws the top card. Players draw for their own tokens; the
  // DM can draw for anyone (NPCs, or an AFK player's token).
  socket.on(C2S.INIT_CARD_DRAW, safe(socket, ({ tokenId }: InitCardDrawPayload) => {
    if (!rollGate(socket)) return;
    const d = requireCampaign(socket);
    const state = initiative.get(d.campaignId);
    if (!state.cardMode) { emitError(socket, 'No card draw is in progress.'); return; }
    const idx = (state.pendingDraws ?? []).findIndex((p) => p.tokenId === tokenId);
    if (idx < 0) { emitError(socket, 'That combatant has already drawn (or was never dealt in).'); return; }
    const pending = state.pendingDraws![idx];
    if (d.role !== 'dm' && pending.ownerUserId !== d.userId) {
      emitError(socket, 'You can only draw for your own character.');
      return;
    }

    // The 54-card deck outlasts any normal encounter, but never dead-end:
    // reshuffle a fresh deck if it somehow runs dry.
    if (!state.deck || state.deck.length === 0) {
      state.deck = shuffleDeck(buildDeck());
      const msg = chat.add(d.campaignId, {
        userId: null, fromName: 'System', kind: 'system',
        text: '🂠 The action deck is reshuffled.', roll: null, recipients: null,
      });
      io.to(campaignRoom(d.campaignId)).emit(S2C.CHAT, { msg });
    }
    const { card, discarded, plan } = drawActionCard(state, sheetForToken(pending.tokenId));
    if (card.rank === 15) state.jokerDealt = true;
    const drewJoker = card.rank === 15;
    state.drawCounter = (state.drawCounter ?? 0) + 1;
    state.pendingDraws!.splice(idx, 1);
    state.entries.push({
      id: newId(), tokenId: pending.tokenId, name: pending.name,
      value: card.rank, hidden: pending.hidden,
      card, drawSeq: state.drawCounter,
    });
    // Stack-rank as the cards come in: highest card on top, rank ties broken
    // by who drew first (lower drawSeq). Whoever is up next is always row 0.
    sortInitiative(state);
    state.turnIdx = 0;
    flagChaseComplications(io, d.campaignId, state);
    initiative.set(d.campaignId, state);
    broadcastInitiative(io, d.campaignId);

    const room = pending.hidden ? dmRoom(d.campaignId) : campaignRoom(d.campaignId);
    const msg = chat.add(d.campaignId, {
      userId: d.userId, fromName: d.username, kind: 'system',
      text: `🂠 ${pending.name} draws the ${cardName(card)} ${cardShort(card)}`
        + (plan.reasons.length ? ` [${plan.reasons.join('; ')}]` : '')
        + (discarded.length ? ` — discarded ${discarded.map((c) => cardShort(c)).join(' ')}` : ''),
      roll: null, recipients: null,
    });
    io.to(room).emit(S2C.CHAT, { msg });
    io.to(room).emit(S2C.INIT_CARD_DRAWN, { tokenId: pending.tokenId, name: pending.name, card, byUserId: d.userId, back: cardBackForToken(pending.tokenId) });
    if (drewJoker) jokersWild(io, d.campaignId, pending.name, isPlayerSideToken(pending.tokenId), pending.hidden);
  }, 'INIT_CARD_DRAW'));
}
