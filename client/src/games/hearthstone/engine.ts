// ─── Session bridge ──────────────────────────────────────────────────────────
// The client's only door to the engine — and it opens onto a SEAT, not the
// truth. Everything here flows through the match-session protocol
// (@cardinal/engine/session): redacted views, scrubbed deltas, submit/probe. The same
// code works unchanged when the LocalMatchSession is swapped for a worker or
// socket host. The opponent is a host-side bot; this client can't tell.

import { LocalMatchSession } from '@cardinal/engine/session/index.js';
import type { SeatHandle, SeatUpdate } from '@cardinal/engine/session/index.js';
import { defaultHearthstoneBot as greedyHearthstoneBot } from '@cardinal/bots';
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import type { GameAction, GameState, PlayerViewOf } from '@cardinal/engine/engine/types.js';
import {
  hearthstoneDsl,
  buildHearthstoneState,
  calculateAttack as rulesAttack,
  calculateHealth as rulesHealth,
  heroAttackPower as rulesHeroAttack,
  hasDivineShield as rulesHasShield,
  type HSCounters,
  type HSFields,
  type HSCardDef,
  type HSEntityDef,
  type HSCardInstance,
} from '@cardinal/engine/dsls/hearthstone/index.js';
import { MAGE_DECK, PALADIN_DECK } from '@cardinal/engine/dsls/hearthstone/decks.js';
import type { MatchConfig } from '../../runtime/adapter';
import { applyScenario } from '../../runtime/debugTools';

/**
 * The client's entire world is a per-player VIEW — hidden zones are
 * count-preserving stubs and the entropy source never crosses the boundary.
 */
export type HState = PlayerViewOf<HSCounters, HSFields, HSCardDef, HSEntityDef>;
export type { GameAction, HSCardInstance, HSCardDef };
export { hearthstoneDsl };

/** The Table's window on the match: the latest consumed view and the host's
 *  matching legal-action list (affordances derive from actions, never rules). */
export interface StateSource {
  readonly state: HState;
  readonly actions: GameAction[];
}

export const HUMAN = 'player_1';
export const AI = 'player_2';

/** One settled step from the seat's event stream (protocol SeatUpdate). */
export type StepUpdate = Pick<
  SeatUpdate<HSCounters, HSFields, HSCardDef, HSEntityDef>,
  'cause' | 'delta' | 'view' | 'actions'
>;

// The engine's stat helpers are typed against full GameState but only read
// members the view projects (fields/counters/effects). The cast is contained
// to these wrappers — client code never handles a true GameState.
type Truth = GameState<HSCounters, HSFields, HSCardDef, HSEntityDef>;
const asRules = (view: HState): Truth => view as unknown as Truth;

export const calculateAttack = (s: HState, m: HSCardInstance): number => rulesAttack(asRules(s), m);
export const calculateHealth = (s: HState, m: HSCardInstance): number => rulesHealth(asRules(s), m);
export const heroAttackPower = (s: HState, pid: string): number => rulesHeroAttack(asRules(s), pid);
export const hasDivineShield = (s: HState, id: string): boolean => rulesHasShield(asRules(s), id);

/**
 * The client's handle on a match: one seat of a LocalMatchSession hosting a
 * greedy bot in the other chair. Updates queue here; the controller consumes
 * them one at a time so animation stays paced even when the host resolves a
 * whole bot turn in one burst (exactly how a remote server would behave).
 */
export class SessionClient {
  /** The last CONSUMED view — what the table currently shows. */
  state: HState;
  /** The host's legal-action list for `state` (same update; kept in lockstep). */
  actions: GameAction[];
  /** Called whenever new updates land in the queue. */
  onUpdates?: () => void;
  /** Called when the host rejects a submit (probe usually prevents this). */
  onError?: (message: string) => void;
  /** Telemetry tap: every step AT RECEIPT (even if animation never consumes it). */
  onStep?: (step: StepUpdate) => void;

  private seatHandle: SeatHandle<HSCounters, HSFields, HSCardDef, HSEntityDef>;
  private queue: StepUpdate[] = [];
  // Host handle kept ONLY for the debug hooks below — normal play goes
  // through the seat. A remote host would expose these as admin endpoints.
  private session: LocalMatchSession<HSCounters, HSFields, HSCardDef, HSEntityDef>;

  constructor(seed: string, config?: MatchConfig) {
    let raw = buildHearthstoneState({
      seed,
      decks: {
        [HUMAN]: config?.playerDeck?.cards ?? [...MAGE_DECK],
        [AI]: config?.aiDeck?.cards ?? [...PALADIN_DECK],
      },
      heroPowers: {
        [HUMAN]: config?.playerDeck?.heroPower ?? 'fireblast',
        [AI]: config?.aiDeck?.heroPower ?? 'reinforce',
      },
      // this host accepts player-supplied decks → enforce the DSL's rules
      validateDecks: true,
    });
    // Debug scenario: overwrite the raw state before the host settles it —
    // the local-play superpower a remote host won't have.
    if (config?.scenario) raw = applyScenario(hearthstoneDsl, raw, config.scenario);
    const session = new LocalMatchSession({
      dsl: hearthstoneDsl,
      initialState: raw,
      bots: { [AI]: greedyHearthstoneBot },
    });
    this.session = session;
    this.seatHandle = session.seat(HUMAN);
    this.state = this.seatHandle.view();
    this.actions = this.seatHandle.actions();
    this.seatHandle.onEvent(e => {
      if (e.kind === 'error') {
        this.onError?.(e.message);
      } else {
        const step = { cause: e.cause, delta: e.delta, view: e.view, actions: e.actions };
        this.onStep?.(step); // telemetry tap: fires at RECEIPT, before pacing
        this.queue.push(step);
        this.onUpdates?.();
      }
    });
  }

  /** Legality oracle (dry-run on the host; a remote host would answer too). */
  probe(action: GameAction): string | null {
    return this.seatHandle.probe(action);
  }

  /** Fire an intent; results arrive on the update queue (or onError). */
  submit(action: GameAction): void {
    this.seatHandle.submit(action);
  }

  /** Take the next queued step and make its view (and action list) current. */
  consume(): StepUpdate | null {
    const next = this.queue.shift() ?? null;
    if (next) {
      this.state = next.view;
      this.actions = next.actions;
    }
    return next;
  }

  get hasQueued(): boolean {
    return this.queue.length > 0;
  }

  get gameOver(): boolean {
    return this.state.counters.game_over;
  }

  get winner(): string {
    return this.state.counters.winner;
  }

  // ─── debug hooks (host-side; see LocalMatchSession) ────────────────────────

  /** Undo the last submitted action (+ the bot's responses to it). */
  undo(): boolean {
    return this.session.debugUndo();
  }

  get undoDepth(): number {
    return this.session.undoDepth;
  }

  /** Full unredacted truth — inspection only (this is the debug superpower). */
  truth(): unknown {
    return this.session.debugTruth();
  }

  /** Directly mutate full truth; no rules processing runs. Undoable. */
  mutate(edit: (draft: unknown) => void): void {
    this.session.debugMutate(edit);
  }

  pendingChoiceFor(playerId: string): HSCardInstance | null {
    return (
      this.state.fields.pending_choices.find(
        c => (c.counters as unknown as Record<string, unknown>)?.chooser === playerId
      ) ?? null
    );
  }
}

// ─── Read helpers the UI leans on (all view-typed) ───────────────────────────

export function opponentOf(state: HState, playerId: string): string {
  return state.players.find(p => p !== playerId)!;
}

export function minionCurrentHealth(state: HState, m: HSCardInstance): number {
  return calculateHealth(state, m) - (m.counters?.damageTaken ?? 0);
}

export function cardDef(entityId: string): HSCardDef | undefined {
  return hearthstoneDsl.cards?.[entityId];
}

/** Merged card behavior (card def over its cardType prototype). */
export function behaviorOf(instance: HSCardInstance): HSCardDef {
  return getCardBehavior(hearthstoneDsl, instance) as HSCardDef;
}

// ─── Affordances: queries over the host's legal-action list ──────────────────
// The client no longer re-derives ANY game rule to know what it may do — the
// host's availableActions is the single authority, and these are just lookups.

const payloadOf = (a: GameAction): Record<string, unknown> => a.payload ?? {};

/** Is this hand card playable at all right now (any legal PLAY_CARD form)? */
export function isPlayable(actions: GameAction[], cardInstanceId: string): boolean {
  return actions.some(a => a.type === 'PLAY_CARD' && payloadOf(a).cardId === cardInstanceId);
}

/** Legal targets for playing this card (empty for untargeted plays). */
export function playTargets(actions: GameAction[], cardInstanceId: string): string[] {
  const out: string[] = [];
  for (const a of actions) {
    if (a.type !== 'PLAY_CARD' || payloadOf(a).cardId !== cardInstanceId) continue;
    const t = payloadOf(a).targetId;
    if (typeof t === 'string' && !out.includes(t)) out.push(t);
  }
  return out;
}

/** May this character (minion instance or `hero_<pid>`) attack right now? */
export function canAttack(actions: GameAction[], attackerId: string): boolean {
  return actions.some(a => a.type === 'DECLARE_ATTACK' && payloadOf(a).attackerId === attackerId);
}

/** Legal defenders for this attacker (the taunt rule is the host's business). */
export function attackTargets(actions: GameAction[], attackerId: string): string[] {
  const out: string[] = [];
  for (const a of actions) {
    if (a.type !== 'DECLARE_ATTACK' || payloadOf(a).attackerId !== attackerId) continue;
    const d = payloadOf(a).defenderId;
    if (typeof d === 'string' && !out.includes(d)) out.push(d);
  }
  return out;
}

/** Is the hero power usable at all right now? */
export function heroPowerReady(actions: GameAction[]): boolean {
  return actions.some(a => a.type === 'USE_HERO_POWER');
}

/** Legal hero-power targets (empty for untargeted powers like Reinforce). */
export function heroPowerTargets(actions: GameAction[]): string[] {
  const out: string[] = [];
  for (const a of actions) {
    if (a.type !== 'USE_HERO_POWER') continue;
    const t = payloadOf(a).targetId;
    if (typeof t === 'string' && !out.includes(t)) out.push(t);
  }
  return out;
}

/** Does an untargeted USE_HERO_POWER form exist (fire on click, no aiming)? */
export function heroPowerUntargeted(actions: GameAction[]): boolean {
  return actions.some(a => a.type === 'USE_HERO_POWER' && payloadOf(a).targetId === undefined);
}

export function canEndTurn(actions: GameAction[]): boolean {
  return actions.some(a => a.type === 'HEARTHSTONE_END_TURN');
}

/** Locate a character instance (minion or hero) by id in either battlefield. */
export function findCharacter(state: HState, id: string): HSCardInstance | undefined {
  for (const pid of state.players) {
    if (id === `hero_${pid}`) return state.fields.hero[pid]?.[0] as unknown as HSCardInstance;
    const m = (state.fields.battlefield[pid] || []).find(x => x.id === id);
    if (m) return m;
  }
  return undefined;
}

/** Find any visible instance by id across a view's zones (reveals, plays). */
export function findInView(state: HState, id: string): HSCardInstance | undefined {
  const fields = state.fields as unknown as Record<string, Record<string, HSCardInstance[]> | HSCardInstance[]>;
  for (const container of Object.values(fields)) {
    const partitions = Array.isArray(container) ? [container] : Object.values(container ?? {});
    for (const arr of partitions) {
      const hit = arr.find(c => c.id === id);
      if (hit) return hit;
    }
  }
  return undefined;
}

