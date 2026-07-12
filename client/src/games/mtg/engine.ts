// ─── MTG session bridge: a HOTSEAT over two seats ────────────────────────────
// MTG's priority system means either player may act at almost any moment, so
// the test client controls BOTH seats: the rendered perspective follows
// whoever must act (pending chooser, else priority holder). Each seat still
// only ever receives its own redacted view — switching perspective is
// switching seats, not peeking. All affordances come from the acting seat's
// availableActions list.

import { LocalMatchSession } from '@cardinal/engine/session/index.js';
import type { SeatHandle, SeatUpdate } from '@cardinal/engine/session/index.js';
import { defaultMtgBot as greedyMtgBot } from '@cardinal/bots';
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import type { GameAction, GameState, PlayerViewOf } from '@cardinal/engine/engine/types.js';
import type { MatchConfig } from '../../runtime/adapter';
import { applyScenario } from '../../runtime/debugTools';
import {
  mtgDsl, buildMtgState, BLUE_TEMPO, RED_AGGRO, primaryType,
  calculatePower as rulesPower,
  calculateToughness as rulesToughness,
  hasKeyword as rulesHasKeyword,
  couldCastAfterTapping as rulesCouldCast,
  isCreatureNow as rulesIsCreatureNow,
  effectsOn as rulesEffectsOn,
  type EffectOnCard,
  type MtgCounters, type MtgFields, type MtgCardDef, type MtgEntityDef, type MtgCardInstance,
} from '@cardinal/engine/dsls/mtg/index.js';

export type MState = PlayerViewOf<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>;
export type { GameAction, MtgCardInstance, MtgCardDef };
export { mtgDsl, primaryType };

export const P1 = 'player_1';
export const P2 = 'player_2';

type Truth = GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>;
const asRules = (view: MState): Truth => view as unknown as Truth;

export const calculatePower = (s: MState, c: MtgCardInstance): number => rulesPower(asRules(s), c);
export const calculateToughness = (s: MState, c: MtgCardInstance): number => rulesToughness(asRules(s), c);
export const hasKeyword = (s: MState, c: MtgCardInstance, k: string): boolean => rulesHasKeyword(asRules(s), c, k);
/** Could this player cast something if they tapped out? (auto-pass stop heuristic) */
export const couldCastAfterTapping = (s: MState, pid: string): boolean => rulesCouldCast(asRules(s), pid);
/** LIVE creature-ness through the CR 613 layer fold (animated lands, elks). */
export const isCreatureNow = (s: MState, c: MtgCardInstance): boolean => rulesIsCreatureNow(asRules(s), c);
/** Continuous effects (auras, equipment, anthems, type/keyword changers) applying
 *  to a permanent, with sources — the itemised layers for the inspector (#7/#12). */
export const effectsOn = (s: MState, c: MtgCardInstance): EffectOnCard[] => rulesEffectsOn(asRules(s), c);
export type { EffectOnCard };

/** Resolve the art/def key for lifted ability & choice templates
 *  ('manifold_mouse_combat_mode' → 'manifold_mouse'): strip trailing segments
 *  until a real (non-ability/choice) card template matches. */
export function baseCardKey(entityId: string): string {
  const direct = mtgDsl.cards?.[entityId];
  if (direct && direct.types.includes('ability') === false && direct.types.includes('choice') === false) return entityId;
  const parts = entityId.split('_');
  for (let cut = parts.length - 1; cut >= 1; cut--) {
    const prefix = parts.slice(0, cut).join('_');
    const def = mtgDsl.cards?.[prefix];
    if (def && def.types.includes('ability') === false && def.types.includes('choice') === false) return prefix;
  }
  return entityId;
}

export function cardDefOf(entityId: string): MtgCardDef | undefined {
  return mtgDsl.cards?.[entityId];
}

/** The art lookup key for a template: an explicit `art` share/override on the
 *  def wins (tokens borrow their creator's art — Monster Role shows Monstrous
 *  Rage), else lifted ability/choice ids collapse to their source card. */
export function artKeyFor(entityId: string): string {
  const key = baseCardKey(entityId);
  return mtgDsl.cards?.[key]?.art ?? key;
}

export function behaviorOf(instance: MtgCardInstance): MtgCardDef {
  return getCardBehavior(mtgDsl, instance) as MtgCardDef;
}

/** How a minted pseudo-entity presents itself on ANY surface. */
export interface PseudoPresentation {
  /** Art override (the SOURCE card's art key) when this is a minted pseudo-entity
   *  we can trace to a visible source; undefined ⇒ keep the entity's own face. */
  artKey?: string;
  /** Display name — the source-card name for the generic `deferred_trigger` wrap,
   *  else the entity's own def name. Never empty. */
  name: string;
  /** Rules / helper text — the ability's own text, else the engine-stamped
   *  authored trigger label, else a humanised trigger key, else the source card's
   *  oracle text. '' only when nothing is knowable. */
  text: string;
}

const humanizeTriggerKey = (k: unknown): string | undefined => {
  if (typeof k !== 'string' || !k) return undefined;
  const s = k.replace(/_/g, ' ').trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : undefined;
};

/** THE ONE shared resolver for a minted pseudo-entity's presentation (art key,
 *  name, rules/helper text). EVERY surface that shows a stack object / ability
 *  entity — the stack sprite, the hover info panel, and the choice/target-picker
 *  faces — routes through this so a triggered ability can never render full on
 *  one surface and blank on another (the Tishana-hover dogfood: the inspector
 *  looked up `cardDefOf('deferred_trigger')` directly, whose def carries an empty
 *  name/text, while the stack sprite alone folded in `counters.source`).
 *
 *  A "pseudo-entity" is a stack object whose template isn't a real card of its
 *  own: the generic `deferred_trigger` wrap, or a lifted `<cardId>_<key>` ability
 *  id (artKeyFor strips it to a different key). A real spell falls through with
 *  its own def name/text and no art override. */
export function pseudoPresentation(state: MState, obj: MtgCardInstance): PseudoPresentation {
  const def = cardDefOf(obj.entityId);
  const counters = (obj.counters ?? {}) as Record<string, unknown>;
  // A pseudo is: the generic deferred wrap, a lifted `<cardId>_<key>` ability
  // (artKeyFor collapses those), OR a SYSTEM ability template (cycling_search,
  // fetch_land_search…) whose def is typed 'ability' but has no base card to
  // collapse to — batch 10 B: those rendered fallback art on the stack even
  // though their counters.source named the cycled/sacrificed card.
  const isAbilityPseudo = obj.entityId === 'deferred_trigger'
    || artKeyFor(obj.entityId) !== obj.entityId
    || def?.types.includes('ability') === true;
  const srcId = counters.source;
  const srcInst = typeof srcId === 'string' ? findVisibleInstance(state, srcId) : null;
  const srcTemplate = srcInst?.entityId;
  const srcDef = srcTemplate ? cardDefOf(srcTemplate) : undefined;

  const artKey = srcTemplate !== undefined && isAbilityPseudo ? artKeyFor(srcTemplate) : undefined;

  // A generic deferred wrap has no name/text of its own — borrow the source's;
  // a lifted own ability (or real card) uses its own def.
  const ownName = obj.entityId !== 'deferred_trigger' ? def?.name : undefined;
  const name = ownName || srcDef?.name || def?.name || obj.name || obj.entityId;

  const ownText = obj.entityId !== 'deferred_trigger' && def?.text ? def.text : undefined;
  const text = ownText
    ?? (typeof counters.triggerLabel === 'string' && counters.triggerLabel ? counters.triggerLabel : undefined)
    ?? humanizeTriggerKey(counters.triggerKey)
    ?? srcDef?.text
    ?? '';

  return { ...(artKey !== undefined ? { artKey } : {}), name, text };
}

/** The head pending choice, if any (the decision freezing the game). */
export function headChoice(state: MState): MtgCardInstance | null {
  return (state.fields.pending_choices[0] as MtgCardInstance | undefined) ?? null;
}

/** The pending choice THIS seat should be shown (batch 8 L — simultaneous
 *  mulligans): the engine posts both seats' openers at once and accepts
 *  answers in ANY order, but rendering only the FIFO head made the second
 *  seat wait on the first. Contract-driven: prefer the perspective's own
 *  first pending choice that the host actually OFFERS answers for (no client
 *  rules re-derivation); fall back to the head (prior behavior). */
export function renderableChoiceFor(
  state: MState,
  actions: GameAction[],
  perspective: string,
): MtgCardInstance | null {
  const pending = (state.fields.pending_choices ?? []) as MtgCardInstance[];
  const own = pending.find(c => chooserOf(c) === perspective
    && actions.some(a => a.type === 'SUBMIT_CHOICE'
      && (a.payload as { choiceId?: string } | undefined)?.choiceId === c.id));
  return own ?? headChoice(state);
}

export function chooserOf(choice: MtgCardInstance): string {
  return ((choice.counters as unknown as Record<string, unknown>)?.chooser as string) ?? '';
}

/**
 * The surface the MtgController drives a match through — satisfied by the local
 * `MtgHotseat` (in-process LocalMatchSession, vs a bot or hotseat) and by the
 * networked `MtgRemoteMatch` (a socket-backed seat). The controller can't tell
 * them apart: both expose the acting `perspective`'s view + offers, a step
 * queue it pumps, and submit/probe. Debug hooks are local-only (remote stubs
 * them). New members the controller relies on go HERE so both stay in lockstep.
 */
export type MtgStep = SeatUpdate<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>;

export interface MtgMatch {
  /** The seat whose view/actions are current (remote: always this client). */
  perspective: string;
  state: MState;
  actions: GameAction[];
  /** True when steps arrive as a paced queue (bot or network), false = hotseat. */
  readonly botMode: boolean;
  readonly hasQueued: boolean;
  readonly gameOver: boolean;
  readonly winner: string;
  readonly undoDepth: number;
  onChanged?: () => void;
  onError?: (message: string) => void;
  onStep?: (step: MtgStep) => void;
  onUpdates?: () => void;
  /** Networked only: the transport died (drop / opponent left) — end the match. */
  onTerminated?: (message: string) => void;
  /** Networked only: the socket dropped but is recoverable — reconnecting
   *  (non-fatal). Distinct from onTerminated: the fatal screen waits for the
   *  grace window to truly expire. */
  onReconnecting?: (message: string) => void;
  /** Networked only: reconnected and resumed — clear the reconnecting state. */
  onResumed?: () => void;
  /** Consent takeback enabled for this match (networked lobby toggle). Local
   *  hotseat/bot matches leave this false — no consent flow. */
  readonly allowTakebacks: boolean;
  /** Ask the opponent to consent to rewinding our last action (networked). */
  requestTakeback(): void;
  /** Answer the opponent's pending takeback offer (networked). */
  respondTakeback(accept: boolean): void;
  /** Networked only: the opponent asked for a takeback — show the consent
   *  prompt so this seat can ACCEPT / REFUSE. */
  onTakebackOffer?: (from: string) => void;
  /** Networked only: our own takeback request was answered (true = the opponent
   *  accepted and the rewind is streaming in; false = refused). */
  onTakebackResolved?: (accepted: boolean) => void;
  probe(action: GameAction): string | null;
  submit(action: GameAction): void;
  consume(): MtgStep | null;
  undo(): boolean;
  truth(): unknown;
  mutate(edit: (draft: unknown) => void): void;
}

export class MtgHotseat implements MtgMatch {
  /** Rendered seat — the one that must act (pinned to P1 in bot mode). */
  perspective: string = P1;
  state: MState;
  actions: GameAction[];
  onChanged?: () => void;
  onError?: (message: string) => void;
  /** Telemetry tap: every step at receipt (P1's projection). */
  onStep?: (step: SeatUpdate<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>) => void;
  /** Bot mode: new steps queued (the controller pumps them one at a time). */
  onUpdates?: () => void;
  private queue: SeatUpdate<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>[] = [];
  readonly botMode: boolean;

  private seatHandles: Record<string, SeatHandle<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>>;
  // Host handle kept ONLY for the debug hooks — normal play goes through seats.
  private session: LocalMatchSession<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>;

  constructor(seed: string, opts?: { hotseat?: boolean; config?: MatchConfig }) {
    this.botMode = !(opts?.hotseat ?? false);
    let raw = buildMtgState({
      seed,
      decks: {
        [P1]: opts?.config?.playerDeck?.cards ?? [...BLUE_TEMPO],
        [P2]: opts?.config?.aiDeck?.cards ?? [...RED_AGGRO],
      },
      // this host accepts player-supplied decks → enforce the DSL's rules
      validateDecks: true,
    });
    // Debug scenario: overwrite the raw state before the host settles it.
    if (opts?.config?.scenario) raw = applyScenario(mtgDsl, raw, opts.config.scenario);
    const session = new LocalMatchSession({
      dsl: mtgDsl,
      initialState: raw,
      // default: a host-side greedy bot in the other chair, like the HS client
      bots: this.botMode ? { [P2]: greedyMtgBot } : {},
      maxBotActions: 5000,
    });
    this.session = session;
    this.seatHandles = { [P1]: session.seat(P1), [P2]: session.seat(P2) };
    // one tick source (every step reaches both seats); errors from both
    this.seatHandles[P1]!.onEvent(e => {
      if (e.kind === 'update') {
        this.onStep?.(e); // telemetry tap (P1's projection of every step)
        if (this.botMode) {
          // steps QUEUE; the controller's pump consumes them one at a time
          // (a whole bot turn arrives as a burst — pacing happens client-side,
          // exactly like a remote server's stream would be handled)
          this.queue.push(e);
          this.onUpdates?.();
        } else {
          this.refresh();
          this.onChanged?.();
        }
      } else {
        this.onError?.(e.message);
      }
    });
    this.seatHandles[P2]!.onEvent(e => {
      if (e.kind === 'error') this.onError?.(e.message);
    });
    this.state = this.seatHandles[P1]!.view();
    this.actions = [];
    this.refresh();
  }

  /** Re-derive perspective (chooser > priority > active) and its view/actions. */
  refresh(): void {
    if (this.botMode) {
      // vs the bot there is only one human seat; never flip perspective
      this.perspective = P1;
      this.state = this.seatHandles[P1]!.view();
      this.actions = this.seatHandles[P1]!.actions();
      return;
    }
    const reference = this.seatHandles[P1]!.view();
    const pending = reference.fields.pending_choices;
    let acting: string | undefined;
    if (pending.length > 0) {
      acting = (pending[0]!.counters as unknown as Record<string, unknown>)?.chooser as string | undefined;
    }
    acting ??= (reference.counters.priority as string | undefined) ?? reference.turnState.activePlayerId ?? P1;
    this.perspective = acting in this.seatHandles ? acting : P1;
    this.state = this.seatHandles[this.perspective]!.view();
    this.actions = this.seatHandles[this.perspective]!.actions();
  }

  /** Bot mode: make the next queued step's view/actions current. */
  consume(): SeatUpdate<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef> | null {
    const step = this.queue.shift() ?? null;
    if (step) {
      this.perspective = P1;
      this.state = step.view;
      this.actions = step.actions;
    }
    return step;
  }

  get hasQueued(): boolean {
    return this.queue.length > 0;
  }

  /** Probe/submit route to the seat named on the action (hotseat = all ours). */
  probe(action: GameAction): string | null {
    const seat = this.seatHandles[action.playerId ?? this.perspective];
    return seat ? seat.probe(action) : `No seat for '${action.playerId}'.`;
  }

  submit(action: GameAction): void {
    this.seatHandles[action.playerId ?? this.perspective]?.submit(action);
  }

  get gameOver(): boolean {
    return this.state.counters.game_over;
  }

  get winner(): string {
    return this.state.counters.winner;
  }

  // ─── debug hooks (host-side; see LocalMatchSession) ────────────────────────

  /** Undo the last submitted action (either seat; + bot responses). */
  undo(): boolean {
    const ok = this.session.debugUndo();
    if (ok && !this.botMode) this.refresh();
    return ok;
  }

  get undoDepth(): number {
    return this.session.undoDepth;
  }

  /** Full unredacted truth — inspection only. */
  truth(): unknown {
    return this.session.debugTruth();
  }

  /** Directly mutate full truth; no rules processing runs. Undoable. */
  mutate(edit: (draft: unknown) => void): void {
    this.session.debugMutate(edit);
    if (!this.botMode) this.refresh();
  }

  // ─── consent takeback — networked-only; inert in local hotseat/bot play ────
  readonly allowTakebacks = false;
  requestTakeback(): void {/* no consent flow off the wire */}
  respondTakeback(_accept: boolean): void {/* no consent flow off the wire */}
}

// ─── Affordance lookups over the acting seat's action list ───────────────────

const payloadOf = (a: GameAction): Record<string, unknown> => a.payload ?? {};

export function passOffer(actions: GameAction[]): GameAction | undefined {
  return actions.find(a => a.type === 'EXCHANGE_PRIORITY');
}

/** Every PLAY_LAND offer for one card — front and MDFC back face. */
export function landPlaysFor(actions: GameAction[], cardId: string): GameAction[] {
  return actions.filter(a => a.type === 'PLAY_LAND' && payloadOf(a).cardId === cardId);
}

export function landPlayFor(actions: GameAction[], cardId: string): GameAction | undefined {
  return actions.find(a => a.type === 'PLAY_LAND' && payloadOf(a).cardId === cardId);
}

/** All CAST_SPELL shapes offered for one card (untargeted/targeted/options). */
export function castsFor(actions: GameAction[], cardId: string): GameAction[] {
  return actions.filter(a => a.type === 'CAST_SPELL' && payloadOf(a).cardId === cardId);
}

/** Alternative hand-card plays that are neither cast nor land: cycling (incl.
 *  typecycling), channel, PLOT and FORETELL. Fully-composed, SELF-CONTAINED
 *  enumerated actions keyed by cardId (they resolve immediately) — the client
 *  just submits them. Surfaced so the card is playable and the drop picker
 *  offers them alongside Cast; without this the "use this hand card another
 *  way" class is unreachable.
 *
 *  PLOT / FORETELL exile the card to be cast on a LATER turn: plot grants a free
 *  recast, foretell a discounted one, both as ordinary CAST_SPELL offers from
 *  exile (stampDeferredCast) — so the exile zone browser already surfaces the
 *  later cast; these rows are the FRONT half (spend the card now).
 *
 *  Deliberately NOT included: NINJUTSU is hand-originating too but returns an
 *  attacker mid-combat (a targeted combat interaction — see ninjutsuFrom). */
const ALT_PLAY_KINDS = new Set(['CYCLE_CARD', 'CHANNEL_CARD', 'PLOT_CARD', 'FORETELL_CARD']);
export function altPlaysFor(actions: GameAction[], cardId: string): GameAction[] {
  return actions.filter(a => ALT_PLAY_KINDS.has(a.type) && payloadOf(a).cardId === cardId);
}

/** NINJUTSU offers for one hand card — one per unblocked attacker it may return
 *  (payload `{ cardId, returnId }`). Present only in the declare-blockers window
 *  while the active player holds priority; empty otherwise. The returnable
 *  attackers are the offers' `returnId`s (see ninjutsuReturnIds). */
export function ninjutsuFrom(actions: GameAction[], cardId: string): GameAction[] {
  return actions.filter(a => a.type === 'NINJUTSU' && payloadOf(a).cardId === cardId);
}

/** Attacker instance ids one card's ninjutsu may return to hand. */
export function ninjutsuReturnIds(actions: GameAction[], cardId: string): string[] {
  const out: string[] = [];
  for (const a of ninjutsuFrom(actions, cardId)) {
    const rid = payloadOf(a).returnId;
    if (typeof rid === 'string' && !out.includes(rid)) out.push(rid);
  }
  return out;
}

/** TURN_FACE_UP offers for one battlefield permanent (payload `{ cardId }`,
 *  self-contained — the real mana cost is auto-paid on submit). */
export function turnFaceUpFor(actions: GameAction[], permanentId: string): GameAction[] {
  return actions.filter(a => a.type === 'TURN_FACE_UP' && payloadOf(a).cardId === permanentId);
}

/** CAST_PREPARED_SPELL offers for one prepared battlefield permanent (payload
 *  `{ sourceId, targets }`, CAST_SPELL-shaped — one per legal target). Keyed by
 *  the PERMANENT's id, not a hand cardId, which is why the zone-agnostic
 *  hasPlayOffer (cardId-only) never lit these: the offer lives on a battlefield
 *  permanent under `sourceId`, outside the hand/graveyard/exile play family. */
export function preparedCastsFor(actions: GameAction[], permanentId: string): GameAction[] {
  return actions.filter(a => a.type === 'CAST_PREPARED_SPELL' && payloadOf(a).sourceId === permanentId);
}

/** The single player-level CHANNEL_MANA offer, if the Channel permission is
 *  live and the player can pay 1 life (payload-less — a repeatable player
 *  ability with no source permanent to click). */
export function channelManaOffer(actions: GameAction[]): GameAction | undefined {
  return actions.find(a => a.type === 'CHANNEL_MANA');
}

// ─── Generic fallback labelling (for any UNCLAIMED offer — see claims.ts) ─────

/** Readable verbs for the action types the fallback is likeliest to surface;
 *  anything else falls back to a spaced, lowercased type name. */
const FALLBACK_VERB: Record<string, string> = {
  PLOT_CARD: 'Plot',
  FORETELL_CARD: 'Foretell',
  NINJUTSU: 'Ninjutsu',
  TURN_FACE_UP: 'Turn face up',
  CAST_PREPARED_SPELL: 'Cast prepared',
  CHANNEL_MANA: 'Channel mana',
};

/** The instance id a fallback offer is "about" — the card/permanent to badge,
 *  read from whichever payload key names one. '' when it names no entity (a
 *  player-level offer like CHANNEL_MANA). */
export function fallbackSubjectId(action: GameAction): string {
  const p = payloadOf(action);
  for (const k of ['cardId', 'sourceId', 'returnId']) {
    const v = p[k];
    if (typeof v === 'string' && v !== '') return v;
  }
  return '';
}

/** A short human label for a fallback offer: the action verb, the subject card
 *  name, and (for a targeted offer) its first target — enough to tell offers of
 *  one action type apart in a menu. Uses the same visible-instance resolution
 *  as the generic choice renderer's labelForAnswer. */
export function fallbackLabel(state: MState, action: GameAction): string {
  const verb = FALLBACK_VERB[action.type] ?? action.type.replace(/_/g, ' ').toLowerCase();
  const subjectId = fallbackSubjectId(action);
  const subject = subjectId ? findVisibleInstance(state, subjectId) : null;
  const subjectName = subject ? (cardDefOf(subject.entityId)?.name ?? subject.name ?? '') : '';
  const p = payloadOf(action);
  const targets = Array.isArray(p.targets) ? (p.targets as unknown[]) : [];
  const firstTarget = typeof targets[0] === 'string' ? (targets[0] as string) : '';
  const tgt = firstTarget ? findVisibleInstance(state, firstTarget) : null;
  const tgtName = tgt ? (cardDefOf(tgt.entityId)?.name ?? tgt.name ?? '') : '';
  let label = subjectName ? `${verb} — ${subjectName}` : verb;
  if (tgtName) label += ` → ${tgtName}`;
  return label;
}

/** Does the host offer ANY way to play this card — cast it or play it as a
 *  land? The ZONE-AGNOSTIC playability test: true for a hand card, a graveyard
 *  recast (Serra Paragon / Lurrus / Yawgmoth's Will), a land-from-graveyard
 *  (Crucible / Ramunap Excavator), or a play-from-exile / impulse card. Derived
 *  purely from availableActions — never card-specific, so it lights up for any
 *  future card that grants play permission from an off-hand zone. */
export function hasPlayOffer(actions: GameAction[], cardId: string): boolean {
  return landPlayFor(actions, cardId) !== undefined
    || castsFor(actions, cardId).length > 0
    || altPlaysFor(actions, cardId).length > 0;
}

/** Instance ids in `pool` the host offers a play for — the set form of
 *  {@link hasPlayOffer}, for making a browsed zone's playable cards clickable. */
export function playOffersIn(actions: GameAction[], pool: { id: string }[]): Set<string> {
  return new Set(pool.filter(c => hasPlayOffer(actions, c.id)).map(c => c.id));
}

export function tapsFor(actions: GameAction[], permanentId: string): GameAction[] {
  return actions.filter(a => a.type === 'ACTIVATE_MANA_ABILITY' && payloadOf(a).cardId === permanentId);
}

export function abilitiesFor(actions: GameAction[], permanentId: string): GameAction[] {
  return actions.filter(a => a.type === 'ACTIVATE_ABILITY' && payloadOf(a).sourceId === permanentId);
}

/** Enumerated answers offered for one pending choice (the engine's
 *  enumerateAnswers surfaced through availableActions — pick-one choices list
 *  their whole answer space; compose-style choices contribute nothing). */
export function choiceAnswersFor(actions: GameAction[], choiceId: string): Record<string, unknown>[] {
  return actions
    .filter(a => a.type === 'SUBMIT_CHOICE' && payloadOf(a).choiceId === choiceId)
    .map(a => (payloadOf(a).answer ?? {}) as Record<string, unknown>);
}

/** Resolve an instance id to a card visible to the viewer, wherever it sits
 *  (library cards mid-search are revealed, so they resolve too). Hidden stubs
 *  (entityId '') don't count. */
export function findVisibleInstance(state: MState, id: string): MtgCardInstance | null {
  for (const field of Object.values(state.fields as unknown as Record<string, unknown>)) {
    const pools: MtgCardInstance[][] = Array.isArray(field)
      ? [field as MtgCardInstance[]]
      : Object.values((field ?? {}) as Record<string, MtgCardInstance[]>);
    for (const pool of pools) {
      const hit = pool.find(c => c?.id === id);
      if (hit && hit.entityId !== '') return hit;
    }
  }
  return null;
}

// ── Combat declarations are pending CHOICES now ──────────────────────────────
// The engine made DECLARE_ATTACKERS / DECLARE_BLOCKERS INTERNAL turn-based
// events (guard: internalOnly) — a client can no longer dispatch them. It
// answers the `declare_attackers` / `declare_blockers` pending choice via
// SUBMIT_CHOICE instead. Offers arrive as SINGLES (one attacker id, or one
// blocker→attacker pair) alongside the empty "decline" answer; the client
// composes the full declaration and submits SUBMIT_CHOICE with the pending
// choice's instance id. While such a choice is pending the game is FROZEN (no
// EXCHANGE_PRIORITY offered), so declaring nothing is a submit, not a pass.
interface CombatOffer { choiceId: string; answer: Record<string, unknown> }
const combatOffers = (actions: GameAction[]): CombatOffer[] =>
  actions
    .filter(a => a.type === 'SUBMIT_CHOICE')
    .map(a => ({ choiceId: String(payloadOf(a).choiceId ?? ''), answer: (payloadOf(a).answer ?? {}) as Record<string, unknown> }))
    .filter(o => o.choiceId !== '');

/** The pending declare-attackers choice offered to the acting seat, else '' —
 *  present (even with zero legal attackers) exactly when the seat must answer
 *  it. Use this, not a phase check, to gate the attacker-staging UI. */
export function attackerChoiceId(actions: GameAction[]): string {
  return combatOffers(actions).find(o => Array.isArray(o.answer.attackerIds))?.choiceId ?? '';
}

/** The pending declare-blockers choice offered to the acting seat, else ''. */
export function blockerChoiceId(actions: GameAction[]): string {
  return combatOffers(actions).find(o => Array.isArray(o.answer.blocks))?.choiceId ?? '';
}

/** Creatures the acting player may declare as attackers (offered as singles). */
export function attackerCandidates(actions: GameAction[]): string[] {
  const out: string[] = [];
  for (const o of combatOffers(actions)) {
    const ids = o.answer.attackerIds;
    if (Array.isArray(ids) && ids.length === 1 && typeof ids[0] === 'string' && !out.includes(ids[0])) out.push(ids[0]);
  }
  return out;
}

/** Legal (blockerId, attackerId) pairs (offered as singles). */
export function blockPairs(actions: GameAction[]): { blockerId: string; attackerId: string }[] {
  const out: { blockerId: string; attackerId: string }[] = [];
  for (const o of combatOffers(actions)) {
    const blocks = o.answer.blocks;
    if (Array.isArray(blocks) && blocks.length === 1 && blocks[0]) out.push(blocks[0] as { blockerId: string; attackerId: string });
  }
  return out;
}

/** The two combat declarations are pending choices, but the battlefield UI owns
 *  their staging — keep them OUT of the generic choice overlay. */
export const isCombatChoice = (choice: MtgCardInstance): boolean =>
  choice.entityId === 'declare_attackers' || choice.entityId === 'declare_blockers';

/** Group one card's cast offers by option-set for the cast picker. */
export interface CastGroup {
  /** '' = plain cast; otherwise the single optional-cost key. */
  optionKey: string;
  /** '' = the normal casting method; otherwise the alternateCosts key
   *  (flashback, escape, pitch, adventure…). */
  method: string;
  /** The offer's non-mana payment plan (representative — the engine picks
   *  first-matching cards; the payment picker lets the player recompose). */
  payment?: Record<string, unknown>;
  /** Distinct legal target ids ('' entry = an untargeted shape exists). */
  targets: string[];
  untargeted: GameAction | undefined;
  byTarget: Map<string, GameAction>;
}

/** JSON with object keys emitted in sorted order — a stable identity for a
 *  payment plan regardless of the key order the engine happened to build. */
function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  const obj = v as Record<string, unknown>;
  return `{${Object.keys(obj).sort().map(k => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

export function groupCasts(offers: GameAction[]): CastGroup[] {
  const groups = new Map<string, CastGroup>();
  for (const offer of offers) {
    const p = payloadOf(offer);
    const optionKey = Array.isArray(p.options) && p.options.length > 0 ? String(p.options[0]) : '';
    const method = typeof p.method === 'string' ? p.method : '';
    const payment = (p.payment ?? undefined) as Record<string, unknown> | undefined;
    // one group per distinct cast SHAPE — options, method and payment plan
    // all distinguish (a pitch cast and a mana cast are different offers).
    // Serialize payment with SORTED keys so two equivalent plans that differ
    // only in key order don't split into duplicate picker rows.
    const key = `${optionKey}|${method}|${payment ? stableStringify(payment) : ''}`;
    let g = groups.get(key);
    if (!g) {
      g = { optionKey, method, ...(payment ? { payment } : {}), targets: [], untargeted: undefined, byTarget: new Map() };
      groups.set(key, g);
    }
    const targets = Array.isArray(p.targets) ? (p.targets as string[]) : [];
    if (targets.length === 0) {
      g.untargeted = offer;
    } else if (!g.byTarget.has(targets[0]!)) {
      g.targets.push(targets[0]!);
      g.byTarget.set(targets[0]!, offer);
    }
  }
  return [...groups.values()];
}
