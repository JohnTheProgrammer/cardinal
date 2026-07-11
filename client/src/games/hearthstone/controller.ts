// ─── Match controller ────────────────────────────────────────────────────────
// Owns the flow between the SEAT and the screen: consume the session's update
// queue one step at a time, animate each, and let the player act only when
// the queue is drained and it's their turn. The opponent lives host-side —
// its whole turn arrives as a burst of updates and the pump paces them out,
// exactly as a networked client would.

import type { Application, Container } from 'pixi.js';
import { SessionClient, HUMAN, AI, type GameAction } from './engine';
import type { MatchConfig } from '../../runtime/adapter';
import { DebugLog, logUpdate, type DebugLogEntry, type Scenario } from '../../runtime/debugTools';
import { Table } from './table';
import { playStep } from './animator';
import { formatHsStep } from './logFormat';
import { MulliganOverlay } from './mulligan';
import { wait } from '../../core/tween';
import { Z } from '../../theme';
import { cardDef, type HSCardInstance } from './engine';
import { CardSprite } from './cardSprite';
import { commitFrame } from '../../core/commitFrame';
import { ShapeOverlay, shapeForChoice, type ShapeHost, type Answer } from '../../ui/shapes/shapeOverlay';

export class Controller {
  private match: SessionClient;
  private table: Table;
  private mulligan: MulliganOverlay;
  /** Shared shape-widget floor for any non-mulligan pending choice (HS wires
   *  only the bespoke mulligan today; this keeps a future choice from freezing
   *  the seat with no UI). */
  private shapes: ShapeOverlay;
  private app: Application;
  private root: Container;
  private pumping = false;
  private disposed = false;
  private config: MatchConfig | undefined;
  private dbg!: DebugLog;

  constructor(app: Application, root: Container, seed: string, config?: MatchConfig) {
    this.app = app;
    this.root = root;
    this.config = config;
    this.match = new SessionClient(seed, config);
    this.table = new Table(app, this.match);
    this.mulligan = new MulliganOverlay();
    this.mulligan.zIndex = Z.overlay + 2;
    this.shapes = new ShapeOverlay();
    this.shapes.zIndex = Z.overlay + 2;
    root.addChild(this.table, this.mulligan, this.shapes);
    // Session meta-controls above ALL modal overlays (retrospective G4) —
    // ONLY the controls strip: elevating the whole InfoColumn put card info +
    // log above modals (dogfood batch 4 A).
    this.table.sessionLayer?.mountControlsAbove(root, Z.overlay + 3);

    this.table.onIntent = a => this.handleHumanIntent(a);
    this.table.onEndTurn = () => this.handleHumanIntent({ type: 'HEARTHSTONE_END_TURN', playerId: HUMAN });
    this.table.gameOverOverlay.onRestart = () => this.restart();

    // Telemetry: every step at receipt → console (full objects) + ring buffer.
    this.dbg = new DebugLog({
      game: 'hearthstone', seed,
      playerDeck: config?.playerDeck?.name ?? 'Basic Mage (default)',
      aiDeck: config?.aiDeck?.name ?? 'Basic Paladin (default)',
      ...(config?.scenario ? { scenario: config.scenario } : {}),
    });
    this.match.onStep = step => {
      this.dbg.record('update', { cause: step.cause, delta: step.delta });
      logUpdate('hearthstone', step.cause, step);
    };

    this.match.onUpdates = () => void this.pump();
    this.match.onError = message => {
      this.dbg.record('error', message);
      this.table.toast.show(message);
      this.table.sync(this.match.state);
    };

    this.table.suppressBanners = true;
    this.table.logPane.add(`Game started (seed ${seed})`, { bold: true });
    this.table.sync(this.match.state);
    // debug/e2e handle
    (window as unknown as Record<string, unknown>).__game = this;
    // Ctrl+Z = debug undo (playtesting convenience; same hook as debugUndo())
    this.keyHandler = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        this.debugUndo();
      }
    };
    window.addEventListener('keydown', this.keyHandler);
    void this.start();
  }

  private keyHandler?: (e: KeyboardEvent) => void;

  /** e2e/debug: the seat's current (consumed) view. */
  get debugState(): unknown {
    return this.match.state;
  }

  /** e2e/debug: is the client mid-animation (updates still queued/playing)? */
  /** e2e/debug: the table's interaction-machine state (carry/stage/none). */
  get debugUiMode(): string {
    return this.table.debugUiMode;
  }

  get busy(): boolean {
    return this.pumping || this.match.hasQueued;
  }

  /** e2e/debug: inject a human intent as if the UI produced it. */
  debugIntent(action: GameAction): void {
    this.handleHumanIntent(action);
  }

  /** e2e/debug: dry-run an action — null if legal, else the engine's reason. */
  debugTry(action: GameAction): string | null {
    return this.match.probe(action);
  }

  /** e2e/debug: the host's legal-action list for the current view. */
  get debugActions(): GameAction[] {
    return this.match.actions;
  }

  /** e2e/debug: tear down and start a fresh match (the Play Again path). */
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

  /** debug: undo the last submitted action (bot responses roll back with it).
   *  Also on Ctrl+Z. Returns false when there is nothing to undo. */
  debugUndo(): boolean {
    if (this.disposed || this.match.undoDepth === 0) return false;
    this.dbg.record('intent', { type: 'DEBUG_UNDO', playerId: HUMAN });
    return this.match.undo(); // resulting update arrives on the queue → pump
  }

  /** debug: FULL unredacted truth (both hands, deck order) — inspection only. */
  debugTruth(): unknown {
    return this.match.truth();
  }

  /** debug: directly edit full truth — `__game.debugEditState(s => { ... })`.
   *  NO rules processing runs (that's the point: bypass a bugged engine);
   *  the edit is undoable via debugUndo/Ctrl+Z. */
  debugEditState(edit: (draft: never) => void): void {
    this.dbg.record('intent', { type: 'DEBUG_STATE_EDIT', playerId: HUMAN });
    this.match.mutate(edit as (draft: unknown) => void);
  }

  /** debug: restart THIS match with scenario overrides applied (see
   *  runtime/debugTools.ts for the format). */
  debugLoadScenario(scenario: Scenario): void {
    this.dispose();
    new Controller(this.app, this.root, `dbg-${Date.now().toString(36)}`,
      { ...(this.config ?? {}), scenario });
  }

  /** debug: persist a scenario for ?scenario=<name> boots. */
  debugSaveScenario(name: string, scenario: Scenario): void {
    localStorage.setItem(`cgc-scenario-${name}`, JSON.stringify(scenario));
    console.log(`[cgc] saved — boot with ?game=hearthstone&scenario=${encodeURIComponent(name)}`);
  }

  dispose(): void {
    this.disposed = true;
    if (this.keyHandler) window.removeEventListener('keydown', this.keyHandler);
    this.match.onUpdates = undefined;
    this.match.onError = undefined;
    this.match.onStep = undefined;
    this.table.destroy({ children: true });
    this.mulligan.destroy({ children: true });
    this.shapes.destroy({ children: true });
  }

  private restart(): void {
    this.dispose();
    // fresh seed each match — determinism belongs to the engine, not the lobby
    new Controller(this.app, this.root, `web-${Date.now().toString(36)}`, this.config);
  }

  // ─── opening flow ───────────────────────────────────────────────────────────

  private async start(): Promise<void> {
    await wait(350);
    // The human's mulligan rides the pending-choice machinery. The bot's was
    // already answered host-side (concurrent choices) before our first view.
    const humanChoice = this.match.pendingChoiceFor(HUMAN);
    if (humanChoice) {
      if (humanChoice.entityId === 'mulligan') {
        await this.runMulligan(humanChoice);
        return; // resulting updates arrive on the queue → pump animates them
      }
      // Any OTHER pending choice (future HS choice cards) gets the shared
      // shape-widget floor instead of freezing the seat with no UI.
      this.table.suppressBanners = false;
      this.renderShapeChoice(humanChoice);
      return;
    }
    this.table.suppressBanners = false;
    await this.pump();
  }

  /** The bespoke mulligan overlay (kept as-is; the shape floor is only for
   *  everything else). */
  private async runMulligan(humanChoice: HSCardInstance): Promise<void> {
    await this.mulligan.show(this.match.state.fields.hand[HUMAN] || []);
    commitFrame(this.app); // clickable immediately — see core/commitFrame.ts
    const replace = await new Promise<string[]>(resolve => (this.mulligan.onConfirm = resolve));
    await this.mulligan.dismiss();
    this.table.suppressBanners = false; // the game-start banner rides START_TURN
    this.match.submit({
      type: 'SUBMIT_CHOICE',
      playerId: HUMAN,
      payload: { choiceId: humanChoice.id, answer: { replace } },
    });
  }

  /** Render a non-mulligan pending choice through the shared shape-widget layer
   *  (generic offers list + composable widgets), keyed by the template's
   *  declared answerShape. */
  private renderShapeChoice(choice: HSCardInstance): void {
    const offers: Answer[] = this.match.actions
      .filter(a => a.type === 'SUBMIT_CHOICE'
        && (a.payload as { choiceId?: string } | undefined)?.choiceId === choice.id)
      .map(a => ((a.payload as { answer?: Answer }).answer ?? {}));
    const instanceOf = (id: string): HSCardInstance | null => {
      const fields = this.match.state.fields as unknown as Record<string, Record<string, HSCardInstance[]>>;
      for (const zone of Object.values(fields)) {
        if (Array.isArray(zone)) { const h = (zone as HSCardInstance[]).find(c => c.id === id); if (h) return h; continue; }
        for (const part of Object.values(zone ?? {})) { const h = (part || []).find(c => c.id === id); if (h) return h; }
      }
      return null;
    };
    const host: ShapeHost = {
      choice: {
        id: choice.id,
        name: choice.name ?? choice.entityId,
        counters: (choice.counters ?? {}) as Record<string, unknown>,
      },
      offers,
      submit: answer => this.handleHumanIntent({
        type: 'SUBMIT_CHOICE', playerId: HUMAN, payload: { choiceId: choice.id, answer },
      }),
      probe: answer => this.match.probe({
        type: 'SUBMIT_CHOICE', playerId: HUMAN, payload: { choiceId: choice.id, answer },
      }),
      toast: m => this.table.toast.show(m),
      face: (id, scale) => {
        const inst = instanceOf(id);
        if (!inst) return null;
        const sprite = new CardSprite(inst, cardDef(inst.entityId));
        sprite.scale.set(scale);
        return sprite;
      },
      labelForId: id => instanceOf(id)?.name ?? cardDef(id)?.name ?? id,
    };
    this.shapes.render(shapeForChoice(choice.entityId, cardDef), host);
    commitFrame(this.app); // clickable immediately — see core/commitFrame.ts
  }

  // ─── human actions ──────────────────────────────────────────────────────────

  private handleHumanIntent(action: GameAction): void {
    if (this.busy || this.disposed || this.match.gameOver) return;
    this.dbg.record('intent', action);
    const rejection = this.match.probe(action);
    if (rejection) {
      this.dbg.record('rejected', { action, rejection });
      console.log('[cgc:hearthstone] rejected', action, '→', rejection);
      this.table.toast.show(rejection);
      this.table.sync(this.match.state); // snap any dragged card home
      return;
    }
    this.match.submit(action); // updates arrive on the queue → pump
  }

  // ─── the pump: play queued updates in order, then hand control back ────────

  private async pump(): Promise<void> {
    if (this.pumping || this.disposed) return;
    this.pumping = true;
    this.table.setInputEnabled(false);
    while (!this.disposed && this.match.hasQueued) {
      const step = this.match.consume()!;
      for (const line of formatHsStep(step)) {
        this.table.logPane.add(line.text, line);
      }
      await playStep(this.table, step);
      // breathing room between a burst's steps (a whole bot turn arrives at once)
      if (this.match.hasQueued) {
        await wait(step.cause.type === 'HEARTHSTONE_END_TURN' ? 100 : 350);
      }
    }
    this.pumping = false;
    if (this.disposed) return;
    // a debug undo can land back BEFORE the mulligan — re-enter the opening flow.
    // The same re-entry serves a mid-game shape choice (start() routes it).
    if (this.match.pendingChoiceFor(HUMAN) && !this.mulligan.visible) {
      void this.start();
      return;
    }
    this.shapes.clear(); // no choice pending → retract any shape floor
    // ... or back from a finished game — retract the overlay
    if (!this.match.gameOver && this.table.gameOverOverlay.visible) {
      this.table.gameOverOverlay.visible = false;
    }
    if (this.match.gameOver) {
      await wait(500);
      await this.table.gameOverOverlay.show(this.match.winner === HUMAN);
      return;
    }
    if (this.match.state.turnState.activePlayerId === HUMAN) {
      this.table.setInputEnabled(true);
      this.table.sync(this.match.state);
    }
    commitFrame(this.app); // rebuilt board clickable immediately — see core/commitFrame.ts
  }
}
