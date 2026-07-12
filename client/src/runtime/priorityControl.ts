// ─── Shared priority control (Arena-style), used by MTG and GA ──────────────
// Extracted in the consolidation pass — both controllers carried identical
// copies. Three modes: SMART (auto-pass except forced stops — own pending
// choices, a live stack, a game-specific hold like MTG's block decision — and
// MARKED phase stops), FULL (manual), and one-shot PASS-TURN. The decision is
// a PURE read evaluated when arming AND AGAIN at fire time, so a marked stop
// reached mid-sweep always holds (the blind-delayed-submit bug).
//
// The controller owns rendering and submission; this class owns the decision
// state machine and its persistence.

import type { GameAction } from '@cardinal/engine/engine/types.js';
import { isZeroAnim } from '../core/tween';

interface PriorityView {
  turnState: { turnNumber: number; activePlayerId?: string | null; phaseId?: string | null };
  fields: { pending_choices: unknown[]; stack?: unknown[] };
}

export interface PriorityControlOpts {
  /** Storage prefix: `cgc-<key>-passmode` / `-stops-mine` / `-stops-theirs`. */
  storageKey: string;
  defaultStopsMine: string[];
  defaultStopsTheirs: string[];
  /** Hotseat / ?autopass=0 boots: mode is pinned FULL and never auto-passes. */
  forcedFull: boolean;

  /** Current view + offers + seat (read fresh on every decision). */
  view: () => PriorityView;
  actions: () => GameAction[];
  perspective: () => string;
  passOffer: (actions: GameAction[]) => GameAction | undefined;
  /** Game-specific forced hold with the pass still offered (MTG: a block
   *  decision is pending). Checked in SMART and by pass-turn disengagement. */
  extraHold?: () => boolean;
  /** SMART only: with a LIVE STACK, can this seat respond to it — an instant/flash
   *  to cast OR a non-mana ability to activate (NOT a mana ability, which is
   *  always available and means nothing)? A live stack holds only when this is
   *  true, else it resolves; pass-turn also disengages on a respondable stack.
   *  Empty-handed ⇒ false ⇒ auto-pass. Never consulted in FULL mode. */
  hasReactivePlay?: () => boolean;
  /** SMART only: phases whose EMPTY-STACK windows hold whenever
   *  `hasReactivePlay` is true, marked stop or not (batch 6 E, Arena parity —
   *  combat steps: once attackers/blocks are declared there is no later window
   *  to act before blocks/damage, so a seat with a real play must be handed
   *  the window; mana-only hands still sweep). Non-combat empty windows keep
   *  auto-passing regardless of held instants. */
  reactivePhases?: Set<string>;
  /** Is there a pending choice THIS seat must answer? A pending choice freezes the
   *  game, but an OPPONENT's choice (their declare-attackers, their scry) is not
   *  ours — it must not disengage our pass-turn. Falls back to "any pending choice
   *  counts" when a game doesn't distinguish (GA), preserving old behavior. */
  ownChoicePending?: () => boolean;

  isDisposed: () => boolean;
  isGameOver: () => boolean;
  submit: (a: GameAction) => void;
  setInput: (on: boolean) => void;
  /** Re-render after a fire-time decline handed control back. */
  onHold: () => void;
  /** Mode/stops/pass-turn changed — push the readout to the table. */
  onControlsChanged: () => void;
}

export class PriorityControl {
  passMode: 'full' | 'smart';
  stopsMine: Set<string>;
  stopsTheirs: Set<string>;
  passingTurn = false;

  private passTurnStamp = -1;
  private armed = false;
  private readonly o: PriorityControlOpts;

  constructor(opts: PriorityControlOpts) {
    this.o = opts;
    const loadSet = (key: string, fallback: string[]): Set<string> => {
      try {
        const raw = localStorage.getItem(key);
        return new Set(raw ? (JSON.parse(raw) as string[]) : fallback);
      } catch {
        return new Set(fallback);
      }
    };
    this.passMode = opts.forcedFull ? 'full'
      : ((localStorage.getItem(`${opts.storageKey}-passmode`) as 'full' | 'smart' | null) ?? 'smart');
    this.stopsMine = loadSet(`${opts.storageKey}-stops-mine`, opts.defaultStopsMine);
    this.stopsTheirs = loadSet(`${opts.storageKey}-stops-theirs`, opts.defaultStopsTheirs);
  }

  get autoPassArmed(): boolean {
    return this.armed;
  }

  cycleMode(): void {
    this.passMode = this.passMode === 'smart' ? 'full' : 'smart';
    this.passingTurn = false;
    localStorage.setItem(`${this.o.storageKey}-passmode`, this.passMode);
    this.o.onControlsChanged();
    this.maybeAutoPass();
  }

  togglePassTurn(): void {
    this.passingTurn = !this.passingTurn;
    if (this.passingTurn) this.passTurnStamp = this.o.view().turnState.turnNumber;
    this.o.onControlsChanged();
    this.maybeAutoPass();
  }

  toggleStop(phase: string, side: 'mine' | 'theirs'): void {
    const set = side === 'mine' ? this.stopsMine : this.stopsTheirs;
    if (set.has(phase)) set.delete(phase);
    else set.add(phase);
    localStorage.setItem(`${this.o.storageKey}-stops-${side}`, JSON.stringify([...set]));
    this.o.onControlsChanged();
    this.maybeAutoPass();
  }

  /** The pass we would submit RIGHT NOW, or null. Pure read. */
  private passDecision(): GameAction | null {
    const o = this.o;
    if (o.isDisposed() || o.isGameOver()) return null;
    const view = o.view();
    if (view.fields.pending_choices.length > 0) return null;
    const pass = o.passOffer(o.actions());
    if (!pass) return null;
    const held = o.extraHold?.() ?? false;
    if (this.passingTurn) {
      if (view.turnState.turnNumber !== this.passTurnStamp || held) return null;
      // Arena "auto-pass until something happens": pass-turn skips empty windows
      // but must NOT blind-skip a spell on the stack we could actually respond to
      // (a removal spell aimed at our creature). Hand control back so the player
      // reacts, instead of silently letting it resolve.
      if ((view.fields.stack ?? []).length > 0 && (o.hasReactivePlay?.() ?? false)) return null;
      return pass;
    }
    if (this.passMode === 'full') return null;
    if (held) return null;
    const ownTurn = view.turnState.activePlayerId === o.perspective();
    const stops = ownTurn ? this.stopsMine : this.stopsTheirs;
    // YOUR OWN fresh top-of-stack auto-passes EVEN AT A MARKED STOP (batch 8 J:
    // main1/main2 are default marks, so every main-phase cast re-held its own
    // response window and demanded a manual RESOLVE — batch 4's auto-pass was
    // unreachable exactly where most casts happen). The mark did its job when
    // the EMPTY window opened; your cast is that stop's outcome, not a new
    // stop. An opponent's object at your marked stop still holds (below).
    const liveStack = (view.fields.stack ?? []).length > 0;
    const stack = view.fields.stack as { counters?: { controller?: unknown } }[] | undefined;
    const topOurs = liveStack && stack![stack!.length - 1]?.counters?.controller === o.perspective();
    if (topOurs) return pass;
    // A MARKED stop holds everything else — an explicit stop wins over any
    // shortcut, even with a live stack you can't respond to.
    if (stops.has(view.turnState.phaseId ?? '')) return null;
    const reactive = o.hasReactivePlay?.() ?? false;
    // Arena smart stack-stop: a live stack only holds you when you can actually
    // respond to it (an instant/flash or a non-mana ability). With no response
    // it resolves — no dead "pass" click.
    if (liveStack) {
      return reactive ? null : pass;
    }
    // REACTIVE COMBAT WINDOWS (batch 6 E — Arena parity): an empty-stack
    // window in a declared combat step is the LAST chance to act before
    // blocks/damage, so it holds whenever the seat has a real play (instant/
    // flash or non-mana ability; mana-only sweeps on) even without a marked
    // stop. This is what "smart" means in Arena's combat: stop when you have
    // available actions, never a dead click when you don't.
    if (reactive && (o.reactivePhases?.has(view.turnState.phaseId ?? '') ?? false)) return null;
    // Empty stack, unmarked NON-COMBAT window ⇒ auto-pass. Arena does NOT stop
    // you on an empty window just because you HOLD an instant/flash: being
    // able to cast something is a PROACTIVE play you initiate yourself (click
    // the card, or MARK the phase to stop there), not a reaction to anything.
    // A stop here comes only from a marked phase (checked above), a
    // respondable stack (checked above), or a reactive combat window — so
    // holding Opt on the opponent's upkeep still doesn't interrupt the sweep.
    return pass;
  }

  /** One decision per settled state; disengages a stale pass-turn. */
  maybeAutoPass(): void {
    const o = this.o;
    if (o.forcedFull || this.armed || o.isDisposed() || o.isGameOver()) return;
    const view = o.view();
    if (view.fields.pending_choices.length > 0) {
      // Only OUR OWN pending decision is a forced stop. An opponent's pending
      // choice (their declare-attackers with 0 attackers, their scry) freezes the
      // game but isn't ours to answer — keep pass-turn engaged so we resume
      // auto-passing the moment it resolves, instead of dumping us into a manual
      // priority pass on the opponent's turn.
      if (o.ownChoicePending ? o.ownChoicePending() : true) this.disengagePassTurn();
      return;
    }
    if (this.passingTurn
      && (view.turnState.turnNumber !== this.passTurnStamp
        || (o.extraHold?.() ?? false)
        // a respondable spell on the stack ends the auto-pass sweep (Arena)
        || ((view.fields.stack ?? []).length > 0 && (o.hasReactivePlay?.() ?? false)))) {
      this.disengagePassTurn();
    }
    if (this.passDecision()) this.schedulePass();
  }

  private disengagePassTurn(): void {
    if (this.passingTurn) {
      this.passingTurn = false;
      this.o.onControlsChanged();
    }
  }

  private schedulePass(): void {
    this.armed = true;
    // input (and the affordance outlines) stays dark through a sweep
    this.o.setInput(false);
    setTimeout(() => {  // 0 under test mode — auto-pass sweeps mustn't pace an e2e run
      this.armed = false;
      if (this.o.isDisposed() || this.o.isGameOver()) return;
      // RE-DECIDE at fire time: the world may have moved into a marked stop
      const pass = this.passDecision();
      if (pass) {
        this.o.submit(pass);
      } else {
        this.o.setInput(true);
        this.o.onHold();
      }
    }, isZeroAnim() ? 0 : 150);
  }
}
