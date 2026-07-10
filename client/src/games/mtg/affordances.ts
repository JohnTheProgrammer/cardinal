// ─── Affordance introspection hook (test-only) ───────────────────────────────
// The GLUE proof. The engine tier proves rules; the seat fuzzer proves offers
// are dispatchable at the redacted boundary; shape/claims/widget guards prove
// every offer TYPE is claimed-or-fallen-back. This module closes the last gap:
// it EXPOSES, per current render, the affordance model the client already
// computes to draw — so a test can assert the "affordance-completeness law":
//
//   every offer in SeatUpdate.actions is reachable through some rendered
//   affordance, and every rendered affordance produces a host-accepted action.
//
// It never RE-DERIVES rules: it reads the acting seat's `availableActions`
// (fully-composed offers the host already resolved), buckets each by the
// gesture that CLAIMS its type (claims.ts) — exactly the offer filters in
// engine.ts — and reports, for each, what visual affordance renders (glowing
// hand card, permanent menu, mana source, choice-overlay widget of a given
// shape kind, combat staging, a priority button, or the generic fallback) and
// a DRIVE action (the same composed action the gesture's confirm submits).
//
// The one derived fact is REACHABILITY: a CLAIMED offer whose subject entity is
// NOT in a zone the client renders has no sprite to attach its gesture to and
// is unreachable but for the fallback — which SKIPS claimed types. That is the
// CAST_PREPARED_SPELL violation class (a claimed offer keyed to a permanent that
// isn't on the battlefield). The hook flags those as `violations`.
//
// Gated behind ?testmode=1 / ?introspect=1 by the controller; pixi-free so it
// stays cheap to call in a tight per-card sweep.

import {
  P1, P2, mtgDsl, cardDefOf, findVisibleInstance, chooserOf, isCombatChoice,
  choiceAnswersFor, attackerChoiceId, blockerChoiceId, attackerCandidates, blockPairs,
  fallbackSubjectId, fallbackLabel,
  type GameAction, type MState, type MtgCardInstance, type MtgCardDef,
} from './engine';
import { MTG_GESTURE_CLAIMS, claimedTypes, type GestureClaim } from './claims';
import { isDeckableMtgCard } from '@cardinal/engine/dsls/mtg/index.js';

/** How a given offer surfaces on screen. Closed vocabulary (drivers key off it). */
export type AffordanceKind =
  | 'button'         // a fixed on-screen button (pass priority, channel mana)
  | 'hand-card'      // a glowing card in hand / a browsable zone (play / cast / alt / ninjutsu)
  | 'permanent-menu' // the battlefield permanent tap menu (ability / turn-face-up / prepared cast)
  | 'mana-source'    // a glowing land / mana rock (tap for mana)
  | 'choice-widget'  // the choice overlay's shape widget (13 shape kinds)
  | 'combat-stage'   // battlefield attacker/blocker staging (declare_* choices)
  | 'fallback';      // the generic fallback panel/badge (unclaimed offer)

export interface AffordanceEntry {
  index: number;
  /** The gesture (claims.ts) that consumes this offer, or 'fallback'. */
  gesture: string;
  kind: AffordanceKind;
  /** The offer action type (or 'SUBMIT_CHOICE' collapsed for a choice/combat). */
  actionType: string;
  /** The entity the affordance badges/glows ('' = player-level). */
  subjectId: string;
  subjectName: string;
  label: string;
  /** How many raw offers this single affordance covers (a cast card has many). */
  offerCount: number;
  /** Is the affordance actually renderable? A claimed offer whose subject is not
   *  in a rendered zone is UNREACHABLE (the violation). */
  reachable: boolean;
  reason?: string;
  /** The fully-composed action the affordance's confirm submits — probe or
   *  submit it to drive the gesture to a host verdict. Absent only for a
   *  compose-style choice the host does not enumerate (the widget builds it). */
  driveAction?: GameAction;
  /** choice-widget only: the declared interaction-shape kind + enumerated count. */
  shapeKind?: string;
  answerCount?: number;
}

export interface AffordanceModel {
  perspective: string;
  phase: string;
  priority: string;
  /** Total raw offers on the acting seat's action list. */
  offersTotal: number;
  /** True when the seat must act (a live offer or an own pending choice). */
  mustAct: boolean;
  gameOver: boolean;
  entries: AffordanceEntry[];
  /** entries that are NOT reachable — the affordance-completeness violations. */
  violations: AffordanceEntry[];
  /** census of affordance kinds present (kind → count). */
  kindCensus: Record<string, number>;
}

const payloadOf = (a: GameAction): Record<string, unknown> => a.payload ?? {};

/** action type → the gesture name that claims it (claims.ts), or 'fallback'. */
function buildTypeGesture(claims: GestureClaim[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const c of claims) for (const t of c.types) m.set(t, c.gesture);
  return m;
}

function kindForType(type: string, subjectId: string, isCombat: boolean): AffordanceKind {
  switch (type) {
    case 'EXCHANGE_PRIORITY': return 'button';
    case 'CHANNEL_MANA': return 'button';
    case 'PLAY_LAND': case 'CAST_SPELL':
    case 'CYCLE_CARD': case 'CHANNEL_CARD': case 'PLOT_CARD': case 'FORETELL_CARD':
    case 'NINJUTSU': return 'hand-card';
    case 'ACTIVATE_ABILITY': case 'TURN_FACE_UP': case 'CAST_PREPARED_SPELL': return 'permanent-menu';
    case 'ACTIVATE_MANA_ABILITY': return 'mana-source';
    case 'SUBMIT_CHOICE': return isCombat ? 'combat-stage' : 'choice-widget';
    default: return subjectId ? 'fallback' : 'button';
  }
}

/** Which zone (if any) an id sits in, from the acting seat's redacted view.
 *  Only zones the client renders/browses count as "affordance-bearing". */
function zoneOf(state: MState, perspective: string, id: string): string | null {
  const has = (arr: MtgCardInstance[] | undefined): boolean => !!arr?.some(c => c?.id === id && c.entityId !== '');
  if (has(state.fields.hand?.[perspective])) return 'hand';
  for (const pid of [P1, P2]) {
    if (has(state.fields.battlefield?.[pid])) return 'battlefield';
    if (has((state.fields as { command?: Record<string, MtgCardInstance[]> }).command?.[pid])) return 'command';
    if (has(state.fields.graveyard?.[pid])) return 'graveyard';
    if (has(state.fields.exile?.[pid])) return 'exile';
  }
  // stack is a flat field in MTG (fields.stack: MtgCardInstance[])
  if (has(state.fields.stack as MtgCardInstance[] | undefined)) return 'stack';
  return null;
}

const CAST_ZONES = new Set(['hand', 'graveyard', 'exile', 'command']);
const PERM_ZONES = new Set(['battlefield', 'command']);

/** Build the affordance model for the current render. Pure over (view, offers,
 *  claims): the exact inputs the table.sync path consumes to draw. */
export function computeAffordances(
  state: MState,
  actions: GameAction[],
  perspective: string,
  claims: GestureClaim[] = MTG_GESTURE_CLAIMS,
): AffordanceModel {
  const typeGesture = buildTypeGesture(claims);
  const claimed = claimedTypes(claims);
  const choices = (state.fields.pending_choices ?? []) as MtgCardInstance[];
  const choiceById = new Map(choices.map(c => [c.id, c]));

  // Group offers into visible affordances. Key collapses the many raw offers a
  // single affordance covers (a card's casts, a land's taps, a choice's answers).
  const groups = new Map<string, { rep: GameAction; type: string; subjectId: string; count: number; choiceId?: string }>();
  const order: string[] = [];
  const addTo = (key: string, rep: GameAction, type: string, subjectId: string, choiceId?: string): void => {
    const g = groups.get(key);
    if (g) { g.count++; return; }
    groups.set(key, { rep, type, subjectId, count: 1, ...(choiceId ? { choiceId } : {}) });
    order.push(key);
  };

  for (const a of actions) {
    const type = a.type;
    if (type === 'SUBMIT_CHOICE') {
      const choiceId = String(payloadOf(a).choiceId ?? '');
      const ch = choiceById.get(choiceId);
      const combat = ch ? isCombatChoice(ch) : false;
      addTo(`choice:${choiceId}`, a, type, choiceId, choiceId);
      void combat;
      continue;
    }
    if (type === 'EXCHANGE_PRIORITY') { addTo('pass', a, type, ''); continue; }
    if (type === 'CHANNEL_MANA') { addTo('channel', a, type, ''); continue; }
    const subjectId = fallbackSubjectId(a);
    const gesture = claimed.has(type) ? (typeGesture.get(type) ?? 'fallback') : 'fallback';
    addTo(`${gesture}|${type === 'CAST_SPELL' || type === 'PLAY_LAND' ? 'play' : type === 'ACTIVATE_MANA_ABILITY' ? 'mana' : gesture}|${subjectId}`,
      a, type, subjectId);
  }

  const entries: AffordanceEntry[] = [];
  order.forEach((key, index) => {
    const g = groups.get(key)!;
    const type = g.type;
    const isCombat = !!(g.choiceId && choiceById.get(g.choiceId) && isCombatChoice(choiceById.get(g.choiceId)!));
    const gesture = type === 'SUBMIT_CHOICE'
      ? (isCombat ? 'combat-staging' : 'choice')
      : type === 'EXCHANGE_PRIORITY' ? 'pass-priority'
      : type === 'CHANNEL_MANA' ? 'mana-source'
      : claimed.has(type) ? (typeGesture.get(type) ?? 'fallback') : 'fallback';
    const kind = claimed.has(type) || type === 'SUBMIT_CHOICE' || type === 'EXCHANGE_PRIORITY' || type === 'CHANNEL_MANA'
      ? kindForType(type, g.subjectId, isCombat)
      : 'fallback';

    const subject = g.subjectId ? findVisibleInstance(state, g.subjectId) : null;
    const subjectName = subject ? (cardDefOf(subject.entityId)?.name ?? subject.name ?? g.subjectId) : '';

    // ── reachability + drive action + labels, per kind ──
    let reachable = true;
    let reason: string | undefined;
    let driveAction: GameAction | undefined = g.rep;
    let label = '';
    let shapeKind: string | undefined;
    let answerCount: number | undefined;

    if (kind === 'button') {
      label = type === 'EXCHANGE_PRIORITY' ? 'Pass / Resolve' : 'Channel mana';
    } else if (kind === 'hand-card') {
      const zone = zoneOf(state, perspective, g.subjectId);
      reachable = zone !== null && CAST_ZONES.has(zone);
      if (!reachable) reason = `${type} subject '${g.subjectId}' is not in a rendered/browsable play zone (in: ${zone ?? 'nowhere visible'})`;
      label = `${verbFor(type)} — ${subjectName || g.subjectId}`;
    } else if (kind === 'permanent-menu' || kind === 'mana-source') {
      const zone = zoneOf(state, perspective, g.subjectId);
      reachable = zone !== null && PERM_ZONES.has(zone);
      if (!reachable) reason = `${type} subject '${g.subjectId}' is not a rendered battlefield/command permanent (in: ${zone ?? 'nowhere visible'})`;
      label = `${verbFor(type)} — ${subjectName || g.subjectId}`;
    } else if (kind === 'choice-widget') {
      const ch = choiceById.get(g.choiceId!);
      const def = ch ? cardDefOf(ch.entityId) as (MtgCardDef & { answerShape?: { kind?: string } }) | undefined : undefined;
      shapeKind = def?.answerShape?.kind ?? 'enumerable';
      const enumerated = choiceAnswersFor(actions, g.choiceId!);
      answerCount = enumerated.length;
      // The overlay guarantees a floor (renderGeneric / Continue) for any pending
      // choice — always reachable. Drive with the first enumerated answer when
      // the host enumerates one; a compose-style template builds its own.
      driveAction = actions.find(a => a.type === 'SUBMIT_CHOICE' && String(payloadOf(a).choiceId) === g.choiceId);
      label = `${ch?.name ?? ch?.entityId ?? 'choice'} [${shapeKind}]`;
    } else if (kind === 'combat-stage') {
      const ch = choiceById.get(g.choiceId!);
      const chooser = ch ? chooserOf(ch) : perspective;
      // Compose a minimal legal declaration: one attacker / one block, else decline.
      if (g.choiceId === attackerChoiceId(actions)) {
        const cand = attackerCandidates(actions);
        driveAction = mkChoice(g.choiceId!, chooser, { attackerIds: cand.length ? [cand[0]] : [] });
        label = `Declare attackers (${cand.length} candidate${cand.length === 1 ? '' : 's'})`;
      } else if (g.choiceId === blockerChoiceId(actions)) {
        const pairs = blockPairs(actions);
        driveAction = mkChoice(g.choiceId!, chooser, { blocks: pairs.length ? [pairs[0]] : [] });
        label = `Declare blockers (${pairs.length} legal pair${pairs.length === 1 ? '' : 's'})`;
      } else {
        driveAction = g.rep;
        label = `Combat: ${ch?.entityId ?? g.choiceId}`;
      }
    } else { // fallback
      const visible = subject !== null;
      // player-level offers and the first 6 subjects get a fallback-panel button
      // unconditionally; a carded overflow needs its sprite (a badge) to be seen.
      const panelRank = fallbackRank(actions, claims, g.subjectId);
      reachable = g.subjectId === '' || visible || panelRank < 6;
      if (!reachable) reason = `unclaimed offer '${type}' subject '${g.subjectId}' has no fallback affordance (not visible, panel rank ${panelRank})`;
      label = fallbackLabel(state, g.rep);
    }

    entries.push({
      index, gesture, kind, actionType: type,
      subjectId: g.subjectId, subjectName, label,
      offerCount: g.count, reachable,
      ...(reason ? { reason } : {}),
      ...(driveAction ? { driveAction } : {}),
      ...(shapeKind ? { shapeKind } : {}),
      ...(answerCount !== undefined ? { answerCount } : {}),
    });
  });

  const kindCensus: Record<string, number> = {};
  for (const e of entries) kindCensus[e.kind] = (kindCensus[e.kind] ?? 0) + 1;
  const violations = entries.filter(e => !e.reachable);
  const ownChoice = choices.some(c => chooserOf(c) === perspective);

  return {
    perspective,
    phase: state.turnState.phaseId ?? '',
    priority: (state.counters.priority as string | undefined) ?? '',
    offersTotal: actions.length,
    mustAct: ownChoice || actions.length > 0,
    gameOver: !!state.counters.game_over,
    entries, violations, kindCensus,
  };
}

function mkChoice(choiceId: string, playerId: string, answer: Record<string, unknown>): GameAction {
  return { type: 'SUBMIT_CHOICE', playerId, payload: { choiceId, answer } } as GameAction;
}

const VERB: Record<string, string> = {
  PLAY_LAND: 'Play land', CAST_SPELL: 'Cast', CYCLE_CARD: 'Cycle', CHANNEL_CARD: 'Channel',
  PLOT_CARD: 'Plot', FORETELL_CARD: 'Foretell', NINJUTSU: 'Ninjutsu',
  ACTIVATE_ABILITY: 'Activate', TURN_FACE_UP: 'Turn face up', CAST_PREPARED_SPELL: 'Cast prepared',
  ACTIVATE_MANA_ABILITY: 'Tap for mana',
};
const verbFor = (type: string): string => VERB[type] ?? type.replace(/_/g, ' ').toLowerCase();

/** The fallback panel orders player-level subjects first, then carded; a subject
 *  past the 6-row cap is only reachable through its on-sprite badge. Compute a
 *  subject's rank the same way syncFallback does. */
function fallbackRank(actions: GameAction[], claims: GestureClaim[], subjectId: string): number {
  const claimed = claimedTypes(claims);
  const subjects: string[] = [];
  for (const a of actions) {
    if (claimed.has(a.type)) continue;
    if (a.type === 'EXCHANGE_PRIORITY') continue;
    const s = fallbackSubjectId(a);
    if (!subjects.includes(s)) subjects.push(s);
  }
  subjects.sort((x, y) => (x === '' ? -1 : y === '' ? 1 : 0));
  return subjects.indexOf(subjectId);
}

// ─── sweep helpers (browser-side; the .mjs orchestrator calls these) ──────────

export interface CardMeta { id: string; name: string; types: string[]; manaCost?: string; supertypes?: string[] }

/** Every deckable MTG card (tokens/emblems/lifted ability+choice templates
 *  excluded) — the per-card sweep universe, computed from the engine registry. */
export function deckableCardMetas(): CardMeta[] {
  const out: CardMeta[] = [];
  for (const def of Object.values(mtgDsl.cards ?? {})) {
    if (!isDeckableMtgCard(def)) continue;
    out.push({
      id: def.id, name: def.name, types: def.types,
      ...(def.manaCost !== undefined ? { manaCost: def.manaCost } : {}),
      ...(def.supertypes !== undefined ? { supertypes: def.supertypes } : {}),
    });
  }
  return out;
}

const BASIC_IDS = ['plains', 'island', 'swamp', 'mountain', 'forest'];

/** Two side-effect-free target creatures for the rig (battlefield-staged cards
 *  skip ETB registration, so any creature is inert board presence — but prefer
 *  vanilla to keep the def small). Excludes `exclude`. */
function targetCreatures(exclude: string): string[] {
  const cards = mtgDsl.cards ?? {};
  const vanilla: string[] = [];
  for (const def of Object.values(cards)) {
    if (def.id === exclude || !isDeckableMtgCard(def)) continue;
    if (!def.types.includes('creature')) continue;
    const d = def as MtgCardDef & { triggers?: unknown; abilities?: unknown; choices?: unknown };
    if (d.triggers || d.abilities || d.choices) continue;
    vanilla.push(def.id);
    if (vanilla.length >= 2) break;
  }
  return vanilla;
}

/** A generic rig for one card: the card in hand, an untapped basic-land pile
 *  (any color, ~5 of each), and a couple of vanilla creatures on each side plus
 *  both players at 20 life, so the widest set of primary offers (cast / land /
 *  target-requiring) become dispatchable. Returns a debug Scenario. */
export function rigScenario(cardId: string): unknown {
  const cards = mtgDsl.cards ?? {};
  const basics = BASIC_IDS.filter(b => cards[b]);
  const lands: Record<string, unknown>[] = [];
  for (const b of basics) for (let i = 0; i < 5; i++) lands.push({ id: `rig_${b}_${i}`, entityId: b, counters: { tapped: false } });
  const creatures = targetCreatures(cardId);
  const mine = creatures.map((c, i) => ({ id: `rig_myc_${i}`, entityId: c }));
  const theirs = creatures.map((c, i) => ({ id: `rig_opc_${i}`, entityId: c }));
  return {
    fields: {
      hand: { [P1]: [cardId] },
      battlefield: { [P1]: [...lands, ...mine], [P2]: theirs },
    },
    counters: { health: { [P1]: 20, [P2]: 20 } },
  };
}
