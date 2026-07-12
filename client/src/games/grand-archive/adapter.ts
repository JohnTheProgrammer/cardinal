// ─── GA adapter: renderer binding (hotseat-first; ?game=ga) ──────────────────
// Third adapter validating the shared v2 components. Interactions are
// offer-driven and stay dark until GA enumerate hooks land engine-side.

import type { Application, Container } from 'pixi.js';
import { commitFrame } from '../../core/commitFrame';
import type { GameAdapter, MatchConfig } from '../../runtime/adapter';
import { GaHotseat, LORRAINE_STARTER, RAI_STARTER, grandArchiveDsl, type GameAction, type GACardDef } from './engine';
import { GaTable } from './table';
import { gaArt } from './art';
import { formatGaStep } from './logFormat';
import { DebugLog, logUpdate, type DebugLogEntry } from '../../runtime/debugTools';
import { Z } from '../../theme';
import { PriorityControl } from '../../runtime/priorityControl';
import { isZeroAnim } from '../../core/tween';

const GA_DEFAULT_STOPS_MINE = ['materialize', 'main'];
const GA_DEFAULT_STOPS_THEIRS: string[] = [];

class GaController {
  private app: Application;
  private match: GaHotseat;
  private table: GaTable;
  private disposed = false;
  private dbg: DebugLog;
  private keyHandler?: (e: KeyboardEvent) => void;

  private pumping = false;
  private hotseat: boolean;
  private priority!: PriorityControl;

  constructor(app: Application, root: Container, seed: string, config?: MatchConfig) {
    const params = new URLSearchParams(location.search);
    this.hotseat = params.get('hotseat') === '1';
    this.match = new GaHotseat(seed, { hotseat: this.hotseat, ...(config !== undefined ? { config } : {}) });
    this.app = app;
    this.table = new GaTable(app, this.match);
    this.table.zIndex = Z.board;
    root.addChild(this.table);
    this.table.onIntent = a => this.intent(a);
    this.table.onProbe = a => this.match.probe({ ...a, playerId: a.playerId ?? this.match.perspective });
    this.priority = new PriorityControl({
      storageKey: 'cgc-ga',
      defaultStopsMine: GA_DEFAULT_STOPS_MINE,
      defaultStopsTheirs: GA_DEFAULT_STOPS_THEIRS,
      forcedFull: this.hotseat || params.get('autopass') === '0',
      view: () => this.match.state,
      actions: () => this.match.actions,
      perspective: () => this.match.perspective,
      passOffer: actions => actions.find(a => a.type === 'EXCHANGE_PRIORITY'),
      isDisposed: () => this.disposed,
      isGameOver: () => this.match.gameOver,
      submit: a => this.intent(a),
      setInput: on => this.table.setInputEnabled(on),
      onHold: () => this.table.sync(),
      onControlsChanged: () => this.pushControls(),
    });
    this.table.onCycleMode = () => this.priority.cycleMode();
    this.table.onPassTurn = () => this.priority.togglePassTurn();
    this.table.onToggleStop = (phase, side) => this.priority.toggleStop(phase, side);
    this.pushControls();
    this.table.gameOverOverlay.onRestart = () => {
      this.dispose();
      new GaController(app, root, `ga-${Date.now().toString(36)}`, config);
    };

    this.dbg = new DebugLog({ game: 'grand-archive', seed, hotseat: true });
    this.match.onStep = step => {
      this.dbg.record('update', { cause: step.cause, delta: step.delta });
      logUpdate('grand-archive', step.cause, step);
      if (this.hotseat) {
        for (const line of formatGaStep(step)) this.table.logPane.add(line.text, line);
      }
    };
    this.match.onChanged = () => {
      if (!this.disposed) this.table.sync();
    };
    // Bot mode: steps queue in the bridge; the PUMP consumes them one at a
    // time with a beat between — a whole bot turn arrives as a burst.
    if (!this.hotseat) this.match.onUpdates = () => void this.pump();
    this.match.onError = m => {
      this.dbg.record('error', m);
      this.table.toast.show(m);
    };

    this.table.logPane.add(`Game started (seed ${seed})`, { bold: true });
    (window as unknown as Record<string, unknown>).__game = this;
    this.keyHandler = e => {
      if (e.ctrlKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        this.debugUndo();
      }
    };
    window.addEventListener('keydown', this.keyHandler);
    this.table.sync();
    this.priority.maybeAutoPass();
  }

  get debugState(): unknown { return this.match.state; }
  get debugActions(): GameAction[] { return this.match.actions; }
  get debugChoiceOpen(): boolean { return this.table.debugChoiceOpen; }
  get debugShapeFloorOpen(): boolean { return this.table.debugShapeFloorOpen; }
  get busy(): boolean { return this.pumping || this.match.hasQueued; } // hotseat: always false
  get debugHistory(): readonly DebugLogEntry[] { return this.dbg.history; }

  debugIntent(action: GameAction): void { this.intent(action); }
  debugTry(action: GameAction): string | null { return this.match.probe(action); }
  debugDump(): string {
    return this.dbg.dump({ finalView: this.match.state, finalActions: this.match.actions });
  }
  debugUndo(): boolean {
    if (this.disposed || this.match.undoDepth === 0) return false;
    this.dbg.record('intent', { type: 'DEBUG_UNDO', playerId: this.match.perspective });
    return this.match.undo();
  }
  debugTruth(): unknown { return this.match.truth(); }
  debugEditState(edit: (draft: never) => void): void {
    this.dbg.record('intent', { type: 'DEBUG_STATE_EDIT', playerId: this.match.perspective });
    this.match.mutate(edit as (draft: unknown) => void);
  }

  private async pump(): Promise<void> {
    if (this.pumping || this.disposed) return;
    this.pumping = true;
    this.table.setInputEnabled(false);
    while (!this.disposed && this.match.hasQueued) {
      const step = this.match.consume()!;
      for (const line of formatGaStep(step)) this.table.logPane.add(line.text, line);
      // combat beats run against the PREVIOUS board, then the sync snaps truth
      const hits = step.delta
        .map(a => ({ type: a.type, p: (a.payload ?? {}) as Record<string, unknown> }))
        .filter(x => x.type === 'DAMAGE_TARGET' && typeof x.p.sourceId === 'string' && typeof x.p.targetId === 'string')
        .map(x => ({ sourceId: x.p.sourceId as string, targetId: x.p.targetId as string }));
      await this.table.playDamage(hits);
      if (this.disposed) return;
      this.table.sync();
      if (this.match.hasQueued) await new Promise(r => setTimeout(r, isZeroAnim() ? 0 : 240));
    }
    this.pumping = false;
    if (this.disposed) return;
    if (this.match.gameOver) {
      this.table.sync();
      void this.table.gameOverOverlay.show(this.match.winner === this.match.perspective); // perspective-relative (batch 9 F class sweep)
      return;
    }
    // arm any auto-pass BEFORE lighting affordances (outline-flicker fix)
    this.priority.maybeAutoPass();
    if (!this.priority.autoPassArmed && !this.match.hasQueued) this.table.setInputEnabled(true);
    this.table.sync();
    commitFrame(this.app); // rebuilt board clickable immediately — see core/commitFrame.ts
  }

  private pushControls(): void {
    this.table.setControls(this.priority.passMode, this.priority.passingTurn, this.priority.stopsMine, this.priority.stopsTheirs);
  }

  /** SMART auto-pass, GA flavor: forced stops are my pending choices and a
   *  live Effects Stack; marked phase stops hold my own windows (mine set on
   *  my turn, theirs on the opponent's). Pass-turn ignores the stack and
   *  sweeps until my turn ends or a forced stop appears. */

  private intent(action: GameAction): void {
    if (this.disposed || this.busy || this.match.gameOver) return;
    const stamped = { ...action, playerId: action.playerId ?? this.match.perspective };
    this.dbg.record('intent', stamped);
    const rejection = this.match.probe(stamped);
    if (rejection) {
      this.dbg.record('rejected', { action: stamped, rejection });
      this.table.toast.show(rejection);
      return;
    }
    this.match.submit(stamped);
  }

  dispose(): void {
    this.disposed = true;
    if (this.keyHandler) window.removeEventListener('keydown', this.keyHandler);
    this.match.onChanged = undefined;
    this.match.onError = undefined;
    this.match.onStep = undefined;
    this.table.destroy({ children: true });
  }
}

// Pools straight from the DSL: main-deck playables vs material (champion/
// regalia). Presentation only — the engine never reads these.
const MAIN_TYPES = new Set(['ally', 'action', 'attack']);
const MATERIAL_TYPES = new Set(['champion', 'regalia']);
const gaCost = (d: GACardDef): string => {
  const parts: string[] = [];
  const dd = d as { reserveCost?: number; memoryCost?: number };
  if (dd.reserveCost !== undefined) parts.push(`res ${dd.reserveCost}`);
  if (dd.memoryCost !== undefined) parts.push(`mem ${dd.memoryCost}`);
  return parts.join(' · ');
};
const pool = (types: Set<string>) => Object.values(grandArchiveDsl.cards ?? {})
  .filter(d => types.has(d.type))
  .map(d => ({
    id: d.id, name: d.name ?? d.id, cost: gaCost(d), type: String(d.type),
    ...((d as { text?: string }).text !== undefined ? { text: (d as { text?: string }).text as string } : {}),
  }));

const adapter: GameAdapter = {
  meta: {
    id: 'ga',
    name: 'Grand Archive',
    builtinDecks: [
      { name: 'Lorraine Starter', cards: [...LORRAINE_STARTER.main], material: [...LORRAINE_STARTER.material] },
      { name: 'Rai Starter', cards: [...RAI_STARTER.main], material: [...RAI_STARTER.material] },
    ],
    cardPool: pool(MAIN_TYPES),
    deckRules: { minSize: 60, maxSize: 60, maxCopies: 4, isUnlimited: () => false },
    materialPool: pool(MATERIAL_TYPES),
    materialRules: { minSize: 12, maxSize: 12, maxCopies: 1 },
  },
  async preload(): Promise<void> {
    await gaArt.preload(); // full-card renders (engine scripts/fetch-ga-art.mjs)
  },
  start(app, root, seed, config): void {
    new GaController(app, root, seed, config);
  },
};

export default adapter;
