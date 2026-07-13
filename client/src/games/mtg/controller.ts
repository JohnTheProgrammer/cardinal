// ─── MTG match controller (hotseat) ──────────────────────────────────────────
// No animation pump — this is the protocol/adapter test bench: every settled
// step re-renders synchronously from the acting seat's view + offers, choice
// overlays ride the pending-choice head, and perspective flips announce
// themselves with a banner.

import type { Application, Container } from 'pixi.js';
import { MtgHotseat, blockPairs, headChoice, chooserOf, choiceAnswersFor, isCombatChoice, attackerChoiceId, passOffer, renderableChoiceFor, type GameAction, type MtgMatch } from './engine';
import { MtgRemoteMatch } from './remoteMatch';
import type { MatchConfig } from '../../runtime/adapter';
import { DebugLog, logUpdate, type DebugLogEntry, type Scenario } from '../../runtime/debugTools';
import { MtgTable } from './table';
import type { InfoColumn } from '../../ui/v2/infoColumn';
import { resolveClaims, type GestureClaim } from './claims';
import { computeAffordances, deckableCardMetas, rigScenario, type AffordanceModel } from './affordances';
import { MtgChoiceOverlay } from './choices';
import { SeenCards } from './seenCards';
import { playMtgStep, stepPause } from './animator';
import { formatMtgStep } from './logFormat';
import { wait } from '../../core/tween';
import { isTestMode } from '../../core/testmode';
import { PriorityControl } from '../../runtime/priorityControl';
import { mtgArt } from './art';
import { playPromptChime, toggleAudioMuted } from '../../core/audio';
import { commitFrame } from '../../core/commitFrame';
import { COLORS, Z } from '../../theme';

/**
 * Priority control, Arena-style, three modes:
 *  - FULL:  every priority window is a manual pass.
 *  - SMART: pass automatically except at FORCED stops (your pending choices,
 *           a live stack, a block decision) and at the phases you've MARKED —
 *           two stop sets, one for your turn and one for the opponent's, which
 *           default to the combat declarations (attackers/blockers) for both.
 *           Plus an Arena shortcut: on the OPPONENT's turn it also holds any
 *           unmarked window where you actually have an instant/flash to cast, so
 *           you're never swept past a real response — but an empty hand still
 *           auto-passes (no friction). On YOUR OWN turn castability doesn't hold
 *           (you can almost always cast something); mark a stop to hold there.
 *  - PASS TURN: one-shot — pass everything (live stack included) until the
 *           current turn ends or a forced stop appears, then revert to the
 *           base mode.
 */
export type PassMode = 'full' | 'smart';

// Combat is SYMMETRIC: both players confirm before passing priority when
// attackers and blockers are declared — the decision points where a flash
// blocker or combat trick lives (attacker window after attackers, both windows
// around blocks). On your own turn you additionally stop at your mains
// (sorcery-speed plays); the opponent's mains are NOT hard stops — the
// castability hold below (hasReactivePlay) covers reactive windows there so you
// aren't stopped every opponent turn with an empty hand. All toggleable in the
// phase rail. The engine grants the defender priority in combat_attackers and
// again after blocks (both players must pass to advance — createPriorityPhase),
// so these stops line up with real priority windows.
const COMBAT_STOPS = ['combat_attackers', 'combat_blockers'];
const DEFAULT_STOPS_MINE = ['main1', ...COMBAT_STOPS, 'main2'];
// Arena default: the OPPONENT's turn holds REACTIVELY, not on fixed phase marks —
// you only stop in their combat/steps when you actually have a play (the
// castability hold in priorityControl) or a block to declare (extraHold). A fixed
// opponent-combat stop with an empty hand is a dead click Arena never makes.
// (Still user-toggleable per-phase via the rail; this is only the fresh default.)
const DEFAULT_STOPS_THEIRS: string[] = [];

export class MtgController {
  private match: MtgMatch;
  private table: MtgTable;
  private choices: MtgChoiceOverlay;
  private app: Application;
  private root: Container;
  private disposed = false;
  private lazyRepaintQueued = false;
  private lastMustAct = false;
  private dbg!: DebugLog;
  private seen = new SeenCards();
  private lastPerspective = '';
  private lastPhase: string | null = null;
  private ended = false;
  /** Pass-turn auto-declare latch (dogfood): the id of the declare-attackers
   *  choice we've already answered with 0 attackers, so a re-render before the
   *  submit lands can't fire it twice. Cleared once that choice is gone. */
  private autoDeclaredAttackChoice: string | null = null;
  /** Networked match killed by the transport (drop / opponent left). Distinct
   *  from `ended` (a real game-over): terminal and irreversible — no debug-undo
   *  retracts it, and the game state never reached game_over. */
  private terminated = false;
  private config: MatchConfig | undefined;
  private priority!: PriorityControl;
  /** SMART CAST (batch 6 C): auto-pay when casting. Its own dial, separate
   *  from smart PRIORITY — full control always pays manually regardless. */
  private smartCast = localStorage.getItem('cgc-mtg-smartcast') !== '0';
  private pumping = false;
  private hotseat: boolean;
  /** Registered gesture claims (mirrors the table's) — the affordance hook keys
   *  the offer→gesture bucketing to exactly this set. */
  private claims: GestureClaim[];

  constructor(app: Application, root: Container, seed: string, config?: MatchConfig) {
    this.app = app;
    this.root = root;
    this.config = config;
    const params = new URLSearchParams(location.search);
    // A networked match drives one remote seat; otherwise the local hotseat/bot
    // session. Remote always uses the paced pump path (never hotseat snap-sync).
    const remote = config?.remote;
    const hotseat = !remote && params.get('hotseat') === '1';
    this.hotseat = hotseat;
    this.match = remote
      ? new MtgRemoteMatch(remote, config?.allowTakebacks ?? false)
      : new MtgHotseat(seed, { hotseat, ...(config !== undefined ? { config } : {}) });
    // Gesture claims (which action types have a bespoke gesture): default full,
    // or ?fallbackonly=1 / ?nogesture=… to route some to the generic fallback.
    this.claims = resolveClaims(params);
    this.table = new MtgTable(app, this.match, this.claims);
    this.table.seen = this.seen;
    this.choices = new MtgChoiceOverlay();
    this.choices.zIndex = Z.overlay + 2;
    root.addChild(this.table, this.choices);
    // Session meta-controls above ALL modal overlays (dogfood batch 3): the
    // choice dialog's full-stage dim used to swallow REQUEST TAKEBACK / LEAVE
    // GAME clicks — out-of-band session actions must never be blocked by an
    // in-game modal. The bar keeps its coordinates (both parents sit at the
    // root origin).
    // Elevate ONLY the controls strip — re-mounting the whole InfoColumn put
    // card info + log ABOVE choice modals (dogfood batch 4 A regression).
    const mountMeta = (layer: Container): void => {
      (layer as InfoColumn).mountControlsAbove(root, Z.overlay + 3);
    };
    this.table.sessionLayerReady = mountMeta;
    if (this.table.sessionLayer) mountMeta(this.table.sessionLayer);

    this.table.onIntent = a => this.intent(a);
    this.priority = new PriorityControl({
      storageKey: 'cgc-mtg',
      defaultStopsMine: DEFAULT_STOPS_MINE,
      defaultStopsTheirs: DEFAULT_STOPS_THEIRS,
      forcedFull: hotseat || params.get('autopass') === '0',
      view: () => this.match.state,
      actions: () => this.match.actions,
      perspective: () => this.match.perspective,
      passOffer,
      // a pending block decision holds the window even though a pass is offered
      extraHold: () => this.match.state.turnState.phaseId === 'combat_blockers'
        && blockPairs(this.match.actions).length > 0,
      // A reactive play (LIVE stack) = an instant/flash to cast (CAST_SPELL,
      // enumerated only at instant speed and only when the mana is payable) OR a
      // non-mana activated ability (ACTIVATE_ABILITY — the engine keeps mana
      // abilities on ACTIVATE_MANA_ABILITY, so untapped lands/rocks never count as
      // a "response"). Drives the stack-stop and pass-turn disengagement.
      hasReactivePlay: () =>
        this.match.actions.some(a => a.type === 'CAST_SPELL' || a.type === 'ACTIVATE_ABILITY'),
      // Declared combat steps hold whenever a real play exists (batch 6 E —
      // Arena parity), marked stop or not; mana-only hands still sweep.
      // combat_damage included: first-strike/pump windows are real decisions.
      reactivePhases: new Set(['combat_attackers', 'combat_blockers', 'combat_damage']),
      // A pending choice only stops US when it's OURS to answer — the opponent's
      // declare-attackers / scry freezes the game but mustn't kill our pass-turn.
      ownChoicePending: () =>
        (this.match.state.fields.pending_choices ?? []).some(c => chooserOf(c) === this.match.perspective),
      isDisposed: () => this.disposed,
      isGameOver: () => this.match.gameOver,
      submit: a => this.match.submit(a),
      setInput: on => this.table.setInputEnabled(on),
      onHold: () => this.render(),
      onControlsChanged: () => this.pushControls(),
    });
    this.table.onCycleMode = () => this.priority.cycleMode();
    this.table.onToggleSmartCast = () => {
      this.smartCast = !this.smartCast;
      localStorage.setItem('cgc-mtg-smartcast', this.smartCast ? '1' : '0');
      this.table.toast.show(this.smartCast ? 'Auto pay' : 'Manual pay');
      this.pushControls();
    };
    this.table.onPassTurn = () => this.priority.togglePassTurn();
    this.table.onModalSizeChanged = () => this.choices.rescale();
    this.table.onToggleStop = (phase, side) => this.priority.toggleStop(phase, side);
    this.pushControls();
    this.table.gameOverOverlay.onRestart = () => this.restart();
    this.choices.probe = answer => this.probeChoiceAnswer(answer);
    // live-zone choice selection: the overlay borrows the table's battlefield
    this.choices.onFieldPick = (ids, onPick, onCancel) => this.table.enterChoiceFieldPick(ids, onPick, onCancel);
    this.choices.onSubmit = answer => this.submitChoiceAnswer(answer);
    this.choices.onToast = m => this.table.toast.show(m);

    // Telemetry: every step at receipt → console (full objects) + ring buffer.
    this.dbg = new DebugLog({
      game: 'mtg', seed,
      playerDeck: config?.playerDeck?.name ?? 'Blue Tempo (default)',
      aiDeck: config?.aiDeck?.name ?? 'Red Aggro (default)',
      hotseat: !this.match.botMode,
      ...(config?.scenario ? { scenario: config.scenario } : {}),
    });
    this.match.onStep = step => {
      this.seen.noteDelta(step.delta); // shuffles invalidate library knowledge
      this.dbg.record('update', { cause: step.cause, delta: step.delta });
      logUpdate('mtg', step.cause, step);
      // Consent takeback landed (either seat's request was accepted): announce it
      // to both players. The board resyncs from the step's view (authoritative);
      // the log line is emitted by formatMtgStep in the pump/hotseat path.
      if (step.cause.type === 'TAKEBACK') {
        const undone = (step.cause.payload as { action?: { type?: string } } | undefined)?.action?.type;
        const label = undone ? undone.replace(/_/g, ' ').toLowerCase() : 'last action';
        this.table.toast.show(`Takeback: rewound ${label}`);
      }
      if (this.hotseat) {
        for (const line of formatMtgStep(step)) {
          this.table.logPane.add(line.text, line);
        }
        // hotseat has no pump (snap-sync test bench): lunge at receipt
        let lunges = 0;
        for (const a of step.delta) {
          const pay = a.payload as Record<string, unknown> | undefined;
          if (a.type === 'DAMAGE_TARGET' && typeof pay?.sourceId === 'string' && typeof pay?.targetId === 'string') {
            this.table.combatLunge(pay.sourceId, pay.targetId, lunges++ * 110);
          }
        }
      }
    };
    // Bot mode: steps queue in the session bridge; the PUMP consumes them one
    // at a time, animating each against the previous board before syncing --
    // this is what turns a bot turn's burst into readable, paced motion.
    if (!hotseat) this.match.onUpdates = () => void this.pump();

    this.match.onChanged = () => this.render();
    // Deck-scoped art preload means tokens / off-scope cards arrive lazily —
    // repaint the board once a texture lands so the procedural placeholder
    // upgrades to real art. Coalesced to one rAF (many can land at once).
    mtgArt.onLazyLoaded = () => {
      if (this.disposed || this.lazyRepaintQueued) return;
      this.lazyRepaintQueued = true;
      requestAnimationFrame(() => {
        this.lazyRepaintQueued = false;
        if (this.disposed || this.pumping) return;
        this.table.refreshLazyArt(); // repaint cached board permanents with the new crop
        this.choices.refreshLazyArt(); // and any open overlay drawn before the crop landed
        this.table.refreshInspectorLazyArt(); // and an open inspect pane's faces
        this.render();
      });
    };
    this.match.onError = m => {
      this.dbg.record('error', m);
      this.table.toast.show(m, { error: true });
    };
    // Networked only: the connection died or the opponent left — end the match
    // with a blocking terminal screen so the board can't be clicked into a void.
    this.match.onTerminated = m => this.terminate(m);
    // Networked only: a RECOVERABLE drop — the connection is reconnecting inside
    // the server's grace window. Distinct from onTerminated (which only fires
    // once that window truly expires): lock input and surface a non-fatal
    // banner, then unlock on resume. This is the 'resuming' branch that keeps the
    // fatal screen from firing on every transient socket blip.
    this.match.onReconnecting = m => this.reconnecting(m);
    this.match.onResumed = () => this.reconnected();

    // Networked consent takeback ("undo"): surface the REQUEST TAKEBACK control
    // and honor the opponent's offers/verdicts. Local hotseat/bot play leaves
    // allowTakebacks false, so none of this arms.
    if (this.match.allowTakebacks) {
      this.table.enableTakeback(() => this.requestTakeback());
      this.match.onTakebackOffer = from => this.promptTakeback(from);
      this.match.onTakebackResolved = accepted => {
        this.table.toast.show(accepted ? 'Takeback accepted.' : 'Takeback refused.');
      };
    }

    this.table.logPane.add(`Game started (seed ${seed})`, { bold: true });
    (window as unknown as Record<string, unknown>).__game = this;
    // Affordance introspection hook (test-only) — gated by ?testmode=1 or a
    // dedicated ?introspect=1. Installs window.__affordances()/__drive() plus the
    // sweep helpers, all reading the CURRENT controller so a debug-scenario
    // restart (which rebuilds this controller) keeps them live.
    if (isTestMode(params) || params.get('introspect') === '1') {
      const w = window as unknown as Record<string, unknown>;
      w.__affordances = () => (w.__game as MtgController).affordanceModel();
      w.__drive = (index: number, opts?: { submit?: boolean }) => (w.__game as MtgController).driveAffordance(index, opts);
      w.__mtgCards = () => deckableCardMetas();
      w.__mtgRig = (cardId: string) => rigScenario(cardId);
      // Toast observability (Issue C/D guard): record every toast — text + whether
      // it's a host-rejection ERROR — so ui-fuzz can assert ZERO rejection toasts
      // fire during a legal driven flow. A rejection that flashes then the client
      // silently recovers is exactly the false-error-feedback bug class.
      w.__toasts = [];
      w.__toastCount = 0;
      w.__rejectionToasts = 0;
      this.table.toast.onShow = (message, o) => {
        (w.__toasts as { message: string; error: boolean }[]).push({ message, error: o.error });
        w.__toastCount = (w.__toasts as unknown[]).length;
        if (o.error) w.__rejectionToasts = (w.__rejectionToasts as number) + 1;
      };
    }
    // Ctrl+Z = debug undo; 'f' = toggle Full control ↔ Smart pass (the mode button).
    this.keyHandler = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        this.debugUndo();
        return;
      }
      // 'f' toggles the pass mode. Skipped in hotseat (mode is pinned FULL) and
      // while one of OUR choice grids is open, so it can't steal from the grid's
      // type-to-filter or from a browser/OS chord.
      if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey && !this.hotseat) {
        const choice = renderableChoiceFor(this.match.state, this.match.actions, this.match.perspective);
        if (choice && chooserOf(choice) === this.match.perspective) return;
        this.priority.cycleMode();
        this.table.toast.show(this.priority.passMode === 'full' ? 'Full control' : 'Smart pass');
      }
      // 'm' mutes/unmutes the prompt chime (persisted). Skipped while one of OUR
      // choice grids is open so it can't steal from the grid's type-to-filter.
      if (e.key.toLowerCase() === 'm' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const choice = renderableChoiceFor(this.match.state, this.match.actions, this.match.perspective);
        if (choice && chooserOf(choice) === this.match.perspective) return;
        this.table.toast.show(toggleAudioMuted() ? 'Sound off' : 'Sound on');
      }
    };
    window.addEventListener('keydown', this.keyHandler);
    // a networked match may have buffered the opponent's opening moves before we
    // subscribed — drain them now (subsequent steps trigger the pump themselves)
    if (this.match.hasQueued) void this.pump();
    else this.render();
  }

  private keyHandler?: (e: KeyboardEvent) => void;

  // ─── e2e/debug surface (same contract as the HS controller) ────────────────

  get debugState(): unknown {
    return this.match.state;
  }

  get debugActions(): GameAction[] {
    return this.match.actions;
  }

  get busy(): boolean {
    return this.pumping || this.match.hasQueued; // hotseat: always false
  }

  debugIntent(action: GameAction): void {
    this.intent(action);
  }

  // ─── affordance introspection (the GLUE proof — see affordances.ts) ────────

  /** The CURRENT render's affordance model: every offer bucketed to the gesture
   *  that claims it, its rendered affordance kind, reachability, and a drive
   *  action. Never re-derives rules — reads the acting seat's view + offers. */
  affordanceModel(): AffordanceModel {
    return computeAffordances(this.match.state, this.match.actions, this.match.perspective, this.claims);
  }

  /** Drive one affordance to a host verdict. `submit:false` (default) PROBES
   *  (dry-run — sweep acceptance); `submit:true` submits through the same intent
   *  path a gesture's confirm takes. Returns the verdict + the composed action. */
  driveAffordance(index: number, opts?: { submit?: boolean }): { ok: boolean; reason: string | null; action?: GameAction } {
    const model = this.affordanceModel();
    const e = model.entries[index];
    if (!e) return { ok: false, reason: `no affordance at index ${index}` };
    if (!e.driveAction) return { ok: false, reason: `affordance kind '${e.kind}' has no drive action (compose-style)` };
    const stamped = { ...e.driveAction, playerId: e.driveAction.playerId ?? this.match.perspective };
    const rejection = this.match.probe(stamped);
    if (opts?.submit && rejection === null) this.intent(stamped);
    return { ok: rejection === null, reason: rejection, action: stamped };
  }

  debugTry(action: GameAction): string | null {
    return this.match.probe(action);
  }

  debugRestart(): void {
    this.restart();
  }

  /** debug: everything that crossed the seat boundary, newest last. */
  get debugHistory(): readonly DebugLogEntry[] {
    return this.dbg.history;
  }

  /** debug: the copy-paste forensic bundle — seed + scenario + full action
   *  log + current view. `copy(__game.debugDump())` and hand it over. */
  debugDump(): string {
    return this.dbg.dump({ finalView: this.match.state, finalActions: this.match.actions });
  }

  /** debug: undo the last submitted action (either seat; bot responses and
   *  auto-passes each count as one step). Also on Ctrl+Z. NOTE: in SMART mode
   *  the auto-passer may immediately re-pass an unmarked window you undo back
   *  into — undoing lands you where a decision was actually held (mains,
   *  marked stops, choices), which is where undo is useful. */
  debugUndo(): boolean {
    if (this.disposed || this.match.undoDepth === 0) return false;
    this.dbg.record('intent', { type: 'DEBUG_UNDO', playerId: this.match.perspective });
    return this.match.undo();
  }

  /** debug: FULL unredacted truth (both hands, libraries) — inspection only. */
  debugTruth(): unknown {
    return this.match.truth();
  }

  // ─── consent takeback ("undo" with opponent consent) ───────────────────────

  /** REQUEST TAKEBACK pressed: ask the opponent to rewind our last action. The
   *  server validates (feature on, we have an action) and rejects with a toast
   *  otherwise; on the opponent's ACCEPT the rewind streams in as a step. */
  private requestTakeback(): void {
    if (this.disposed) return;
    this.match.requestTakeback();
    this.table.toast.show('Takeback requested — waiting for opponent…');
  }

  /** The opponent asked for a takeback — show the ACCEPT / REFUSE consent modal.
   *  ACCEPT rewinds the host (the resync then streams to both seats); REFUSE is
   *  a no-op the requester is told about. */
  private promptTakeback(from: string): void {
    if (this.disposed) return;
    this.table.consentPrompt.show(
      'TAKEBACK REQUEST',
      `${from} asks to take back their last action. Allow it?`,
      () => this.match.respondTakeback(true),
      () => this.match.respondTakeback(false),
    );
  }

  /** debug: directly edit full truth — `__game.debugEditState(s => { ... })`.
   *  NO rules processing runs; the edit is undoable via debugUndo/Ctrl+Z. */
  debugEditState(edit: (draft: never) => void): void {
    this.dbg.record('intent', { type: 'DEBUG_STATE_EDIT', playerId: this.match.perspective });
    this.match.mutate(edit as (draft: unknown) => void);
  }

  /** debug: restart THIS match with scenario overrides applied. */
  debugLoadScenario(scenario: Scenario): void {
    if (this.config?.remote) return; // scenarios overwrite raw truth — local only
    this.dispose();
    new MtgController(this.app, this.root, `dbg-${Date.now().toString(36)}`,
      { ...(this.config ?? {}), scenario });
  }

  /** debug: persist a scenario for ?scenario=<name> boots. */
  debugSaveScenario(name: string, scenario: Scenario): void {
    localStorage.setItem(`cgc-scenario-${name}`, JSON.stringify(scenario));
    console.log(`[cgc] saved — boot with ?game=mtg&scenario=${encodeURIComponent(name)}`);
  }

  dispose(): void {
    this.disposed = true;
    mtgArt.onLazyLoaded = undefined;
    if (this.keyHandler) window.removeEventListener('keydown', this.keyHandler);
    this.match.onChanged = undefined;
    this.match.onError = undefined;
    this.match.onStep = undefined;
    this.match.onUpdates = undefined;
    this.match.onTerminated = undefined;
    this.table.destroy({ children: true });
    this.choices.destroy({ children: true });
  }

  private restart(): void {
    // a networked match can't be restarted client-side — the seat is the
    // server's; leaving and forming a new lobby is the way back
    if (this.config?.remote) return;
    this.dispose();
    new MtgController(this.app, this.root, `mtg-${Date.now().toString(36)}`, this.config);
  }

  /** End the match because the transport is gone (drop / opponent left). A
   *  blocking overlay locks input (no more Pass-clicking into a dead socket)
   *  and offers only MAIN MENU — there is nothing to replay across a broken
   *  connection. Irreversible: `render()` short-circuits once terminated. */
  private terminate(message: string): void {
    if (this.terminated || this.disposed) return;
    this.terminated = true;
    this.ended = true;
    this.dbg.record('terminated', message);
    this.table.logPane.add(message, { bold: true });
    this.table.setInputEnabled(false);
    void this.table.gameOverOverlay.show(false, {
      title: 'MATCH ENDED',
      subtitle: message,
      showRestart: false,
    });
  }

  /** Networked: a recoverable socket drop — reconnecting (NOT terminated). Lock
   *  input (no clicking into a dead socket) and surface a non-fatal banner. */
  private reconnecting(message: string): void {
    if (this.terminated || this.disposed) return;
    this.dbg.record('note', `reconnecting: ${message}`);
    (window as unknown as Record<string, unknown>).__netReconnecting = true; // e2e observability
    this.table.logPane.add(message, { bold: true });
    this.table.toast.show(message);
    this.table.setInputEnabled(false);
  }

  /** Networked: reconnected and resumed — unlock input, clear the banner. */
  private reconnected(): void {
    if (this.terminated || this.disposed) return;
    this.dbg.record('note', 'reconnected');
    (window as unknown as Record<string, unknown>).__netReconnecting = false;
    (window as unknown as Record<string, unknown>).__netResumed = true; // e2e observability
    this.table.logPane.add('Reconnected — match resumed.', { bold: true });
    this.table.toast.show('Reconnected.');
    this.table.setInputEnabled(true);
    this.render();
  }

  // ─── flow ───────────────────────────────────────────────────────────────────

  private intent(action: GameAction): void {
    if (this.disposed || this.match.gameOver) return;
    const stamped = { ...action, playerId: action.playerId ?? this.match.perspective };
    this.dbg.record('intent', stamped);
    const rejection = this.match.probe(stamped);
    if (rejection) {
      this.dbg.record('rejected', { action: stamped, rejection });
      console.log('[cgc:mtg] rejected', stamped, '→', rejection);
      this.table.toast.show(rejection, { error: true });
      return;
    }
    this.match.submit(stamped);
  }

  private probeChoiceAnswer(answer: Record<string, unknown>): string | null {
    // Probe the RENDERED choice (batch 8 L): with simultaneous choices the
    // overlay may be showing OUR choice while another seat's is the head.
    const choice = renderableChoiceFor(this.match.state, this.match.actions, this.match.perspective);
    if (!choice) return 'No pending choice.';
    return this.match.probe({
      type: 'SUBMIT_CHOICE',
      playerId: chooserOf(choice),
      payload: { choiceId: choice.id, answer },
    });
  }

  private submitChoiceAnswer(answer: Record<string, unknown>): void {
    const choice = headChoice(this.match.state);
    if (!choice) return;
    this.choices.hideChoice();
    this.match.submit({
      type: 'SUBMIT_CHOICE',
      playerId: chooserOf(choice),
      payload: { choiceId: choice.id, answer },
    });
  }

  /** Pass-turn parity: if the head choice is OUR declare-attackers window, submit
   *  an empty attack (declare no attackers) so pass-turn doesn't stall on it.
   *  Returns true when it's handling this choice — which keeps render() from
   *  falling through to maybeAutoPass (that would disengage pass-turn on the
   *  pending choice). Runs even mid-pump, since vs a bot the whole turn advances
   *  inside the pump and the combat choice surfaces there; the chooser check
   *  keeps it OUR choice only, and the latch stops a double submit if the answer
   *  hasn't landed by the next render. */
  private maybeAutoDeclareNoAttackers(choice: ReturnType<typeof headChoice>, perspective: string): boolean {
    if (!choice || chooserOf(choice) !== perspective) { this.autoDeclaredAttackChoice = null; return false; }
    const attackId = attackerChoiceId(this.match.actions);
    if (!attackId || attackId !== choice.id) return false;
    if (this.autoDeclaredAttackChoice === choice.id) return true; // already answered; hold pass-turn until it resolves
    this.autoDeclaredAttackChoice = choice.id;
    this.match.submit({ type: 'SUBMIT_CHOICE', playerId: perspective, payload: { choiceId: attackId, answer: { attackerIds: [] } } });
    return true;
  }

  private pushControls(): void {
    this.table.setControls(this.priority.passMode, this.priority.passingTurn, this.priority.stopsMine, this.priority.stopsTheirs, this.smartCast);
  }

  /** Bot mode: play queued steps in order, then hand control back. */
  private async pump(): Promise<void> {
    if (this.pumping || this.disposed) return;
    this.pumping = true;
    this.table.setInputEnabled(false);
    while (!this.disposed && this.match.hasQueued) {
      const step = this.match.consume()!;
      for (const line of formatMtgStep(step)) {
        this.table.logPane.add(line.text, line);
      }
      await playMtgStep(this.table, step); // beats vs the PREVIOUS board
      if (this.disposed) return;
      this.render(); // sync to the step's view (may trigger auto-pass -> more steps)
      if (this.match.hasQueued) await wait(stepPause(step.cause.type));
    }
    this.pumping = false;
    if (this.disposed) return;
    // render FIRST (it may arm an auto-pass); only light the affordances when
    // control genuinely comes back — enabling before the pass armed made every
    // outline flash once per swept phase (user report)
    this.render();
    if (!this.priority.autoPassArmed && !this.match.hasQueued) {
      this.table.setInputEnabled(true);
      this.render();
    }
  }

  private render(): void {
    if (this.disposed || this.terminated) return;
    const { state, perspective } = this.match;
    this.seen.note(state, perspective); // remember currently-readable hidden cards

    // hotseat handover + phase banners (light, non-blocking)
    if (perspective !== this.lastPerspective && this.lastPerspective !== '') {
      void this.table.fx.banner(`${perspective.toUpperCase()} TO ACT`, perspective === 'player_1' ? COLORS.gold : 0xb04a3a);
    }
    this.lastPerspective = perspective;
    if (state.turnState.phaseId !== this.lastPhase && state.turnState.phaseId === 'main1') {
      void this.table.fx.banner(`TURN ${state.turnState.turnNumber + 1} — ${state.turnState.activePlayerId?.toUpperCase()}`, COLORS.gold);
    }
    this.lastPhase = state.turnState.phaseId;

    this.table.sync();
    // batch 9 K: the session-bar takeback slot says UNDO when the undo is free
    this.table.setTakebackUndoable((this.match as { undoableNow?: boolean }).undoableNow === true);

    // only the perspective seat's decisions get an overlay (a bot's choices
    // are answered host-side; mid-drain glimpses of them must not flash UI)
    // Combat declarations are pending choices too, but the battlefield staging
    // UI (syncButtons above) owns them — the generic overlay must skip them.
    // SIMULTANEOUS choices (batch 8 L — mulligans): render OUR OWN answerable
    // pending choice, not just the FIFO head — the engine posts both openers
    // at once and accepts answers in any order; head-only rendering made the
    // second seat wait on the first.
    const choice = renderableChoiceFor(state, this.match.actions, perspective);
    if (choice && chooserOf(choice) === perspective && !isCombatChoice(choice)) {
      this.choices.showChoice(state, choice, choiceAnswersFor(this.match.actions, choice.id));
      // A rebuilt MODAL must be clickable IMMEDIATELY (batch 6 A root-cause):
      // without this the fresh overlay is hit-test-stale until the next
      // rendered frame and a quick click falls through to the backdrop.
      // Scoped to overlay rebuilds ONLY — an unconditional per-update render
      // doubled SwiftShader work and blew the browser tier's budget (long
      // games render thousands of extra frames the ticker would coalesce).
      commitFrame(this.app);
    } else if (choice && choice.entityId === 'mulligan' && chooserOf(choice) !== perspective
        && (state.fields.pending_choices ?? []).some(c => c.entityId === 'mulligan' && chooserOf(c) === perspective)) {
      // Sequential mulligans (batch 11 G): our opening decision is queued
      // behind the starting player's — SAY so instead of a dead table.
      this.choices.showMulliganWait(state, choice, perspective);
      commitFrame(this.app);
    } else {
      this.choices.hideChoice();
    }

    // Arena parity (dogfood #1/#4): while a PASS-TURN one-shot is engaged, don't
    // stop at your own declare-attackers window — auto-declare NO attackers so the
    // turn keeps flowing. (The defender side already auto-passes: 0 attackers ⇒ no
    // block choice ⇒ the reactive smart-pass sweeps it.) Scoped to pass-turn only;
    // normal smart mode still stops at combat_attackers so you choose your attacks.
    if (this.priority.passingTurn && this.maybeAutoDeclareNoAttackers(choice, perspective)) return;

    // a debug undo can step back out of a finished game — retract the overlay
    if (this.ended && !this.match.gameOver) {
      this.ended = false;
      this.table.gameOverOverlay.visible = false;
      this.table.setInputEnabled(true);
    }
    if (this.match.gameOver && !this.ended) {
      this.ended = true;
      this.table.setInputEnabled(false);
      // PERSPECTIVE-relative, never seat-1-relative (batch 9 F: player_2 WON a
      // remote match and got the defeat screen).
      // A networked match can't restart client-side (restart() no-ops for
      // remote — the seat belongs to the server), so PLAY AGAIN was a dead
      // button there (batch 13). Drop it; MAIN MENU is the way back to a
      // fresh lobby.
      void this.table.gameOverOverlay.show(this.match.winner === this.match.perspective,
        this.config?.remote ? { showRestart: false } : undefined);
      return;
    }
    this.priority.maybeAutoPass();
    this.maybeChime(); // AFTER maybeAutoPass so autoPassArmed reflects the settled decision
  }

  /** Prompt chime on the RISING EDGE of "the local player must act": an own
   *  pending choice (a decision to resolve — incl. combat declarations), OR any
   *  priority stop we hold that the auto-passer chose not to pass — including a
   *  plain "pass priority to progress the game" window (own or opponent turn).
   *  autoPassArmed gates out windows about to auto-pass, so a sweep never nags;
   *  the rising-edge check means one chime per stop, not one per settle. */
  private maybeChime(): void {
    const { state, perspective } = this.match;
    const choices = state.fields.pending_choices ?? [];
    const ownChoice = choices.some(c => chooserOf(c) === perspective);
    // A pending choice FREEZES the game on its chooser — no priority is offered
    // to anyone else, so only that chooser is being waited on. Gate the priority
    // stop on there being NO pending choice; otherwise a stale `priority` makes
    // the attacker chime while the defender is still declaring blocks. General
    // rule: a seat chimes iff the game is currently dependent on THAT seat's
    // action (its own choice to answer, or a priority window it actually holds).
    const priorityStop = choices.length === 0
      && state.counters.priority === perspective && !this.priority.autoPassArmed;
    const mustAct = !this.disposed && !this.match.gameOver && !this.pumping && (ownChoice || priorityStop);
    if (mustAct && !this.lastMustAct) playPromptChime();
    this.lastMustAct = mustAct;
  }

}
