// ─── GA session bridge: a HOTSEAT over two seats ─────────────────────────────
// Modeled on the MTG bridge's hotseat mode: perspective follows whoever must
// act (pending chooser > opportunity holder > turn player). No bot yet — a
// stepwise GA BotDriver is engine-side future work. The host takes the RAW
// pre-settle state: we compose createGameState directly (the engine's
// createGrandArchiveGame settles, which would scrub setup journals wrong
// for per-seat delivery).

import { LocalMatchSession } from '@cardinal/engine/session/index.js';
import type { SeatHandle, SeatUpdate } from '@cardinal/engine/session/index.js';
import { createGameState } from '@cardinal/engine/engine/index.js';
import type { GameAction, PlayerViewOf } from '@cardinal/engine/engine/types.js';
import {
  grandArchiveDsl,
  LORRAINE_STARTER,
  RAI_STARTER,
  type GACounters,
  type GAFields,
  type GACardDef,
  type GAEntityDef,
  type GAPlayerSetup,
  type GACardInstance,
} from '@cardinal/engine/dsls/grand-archive/index.js';
import type { MatchConfig } from '../../runtime/adapter';
import { applyScenario } from '../../runtime/debugTools';
import { gaGreedyBot } from './bot';

export type GState = PlayerViewOf<GACounters, GAFields, GACardDef, GAEntityDef>;
export type { GameAction, GACardInstance, GACardDef };
export { grandArchiveDsl, LORRAINE_STARTER, RAI_STARTER };

export const P1 = 'player_1';
export const P2 = 'player_2';

export type GaStep = Pick<
  SeatUpdate<GACounters, GAFields, GACardDef, GAEntityDef>,
  'cause' | 'delta' | 'view' | 'actions'
>;

export class GaHotseat {
  /** Rendered seat — whoever must act (pinned to P1 in bot mode). */
  perspective: string = P1;
  state: GState;
  actions: GameAction[];
  onChanged?: () => void;
  onError?: (message: string) => void;
  /** Telemetry tap: every step at receipt (P1's projection). */
  onStep?: (step: GaStep) => void;
  /** Bot mode: new steps queued (the controller pumps them one at a time). */
  onUpdates?: () => void;
  readonly botMode: boolean;
  private queue: GaStep[] = [];

  private seatHandles: Record<string, SeatHandle<GACounters, GAFields, GACardDef, GAEntityDef>>;
  private session: LocalMatchSession<GACounters, GAFields, GACardDef, GAEntityDef>;

  constructor(seed: string, opts?: { hotseat?: boolean; config?: MatchConfig }) {
    const config = opts?.config;
    this.botMode = !(opts?.hotseat ?? false);
    // Two-deck game: MatchConfig carries `cards` as the MAIN deck; the
    // material list rides deck.material (builder support comes later —
    // builtin starters carry both).
    const deckOf = (d?: { cards: string[]; material?: string[] }, fallback = LORRAINE_STARTER): Record<string, string[]> => ({
      main: d?.cards ?? [...fallback.main],
      material: d?.material ?? [...fallback.material],
    });
    const setupConfig: Record<string, GAPlayerSetup> = {
      [P1]: { decks: deckOf(config?.playerDeck as { cards: string[]; material?: string[] } | undefined, LORRAINE_STARTER) },
      [P2]: { decks: deckOf(config?.aiDeck as { cards: string[]; material?: string[] } | undefined, RAI_STARTER) },
    };
    let raw = createGameState<GACounters, GAFields, GACardDef, GAEntityDef>(
      grandArchiveDsl, seed, 2, setupConfig
    );
    if (config?.scenario) raw = applyScenario(grandArchiveDsl, raw, config.scenario);
    this.session = new LocalMatchSession({
      dsl: grandArchiveDsl,
      initialState: raw,
      // default: the offer-driven greedy bot in the other chair (user ask:
      // "basic AI like magic and hearthstone by default"); ?hotseat=1 opts out
      bots: this.botMode ? { [P2]: gaGreedyBot } : {},
      maxBotActions: 2000,
    });
    this.seatHandles = { [P1]: this.session.seat(P1), [P2]: this.session.seat(P2) };
    this.seatHandles[P1]!.onEvent(e => {
      if (e.kind === 'update') {
        this.onStep?.(e);
        if (this.botMode) {
          // steps QUEUE; the controller's pump consumes them one at a time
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

  /** Bot mode: make the next queued step's view/actions current. */
  consume(): GaStep | null {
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

  /** Re-derive perspective (chooser > opportunity > turn player). */
  refresh(): void {
    if (this.botMode) {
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
    acting ??= (reference.counters.priority as string | undefined)
      ?? reference.turnState.activePlayerId ?? P1;
    this.perspective = acting in this.seatHandles ? acting : P1;
    this.state = this.seatHandles[this.perspective]!.view();
    this.actions = this.seatHandles[this.perspective]!.actions();
  }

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

  undo(): boolean {
    const ok = this.session.debugUndo();
    if (ok) this.refresh();
    return ok;
  }

  get undoDepth(): number {
    return this.session.undoDepth;
  }

  truth(): unknown {
    return this.session.debugTruth();
  }

  mutate(edit: (draft: unknown) => void): void {
    this.session.debugMutate(edit);
    this.refresh();
  }
}

// ─── affordance lookups (offer-driven; light up when GA enumerate lands) ─────

const payloadOf = (a: GameAction): Record<string, unknown> => a.payload ?? {};

/** Any offer that names this hand/field card (play, materialize, activate,
 *  ATTACK — DECLARE_ATTACK names its unit as `attacker`, which this used to
 *  miss: field units showed no attack affordance at all). */
export function offersFor(actions: GameAction[], cardInstanceId: string): GameAction[] {
  return actions.filter(a => {
    const p = payloadOf(a);
    return p.cardId === cardInstanceId || p.permanentId === cardInstanceId || p.attacker === cardInstanceId;
  });
}

export function passOffer(actions: GameAction[]): GameAction | undefined {
  return actions.find(a => a.type === 'EXCHANGE_PRIORITY' || a.type === 'PASS_PRIORITY');
}

export function headChoice(state: GState): GACardInstance | null {
  return (state.fields.pending_choices[0] as GACardInstance | undefined) ?? null;
}

export function chooserOf(choice: GACardInstance): string {
  return ((choice.counters as unknown as Record<string, unknown>)?.chooser as string) ?? P1;
}

export function cardDefOf(entityId: string): GACardDef | undefined {
  return grandArchiveDsl.cards?.[entityId];
}
