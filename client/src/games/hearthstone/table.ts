// ─── The table: scene root, layout, reconcile, input ─────────────────────────
// Table.sync(state) is the single authority for what exists on screen; the
// animator only decorates transitions. Input is a small state machine:
// idle → armed (card | attack | power) → dispatch intent → idle.
//
// ONE gesture, two grips: pressing an actionable thing ARMS it. Hold-and-drag
// commits on release; a quick click (no real movement) leaves it armed
// ("sticky") so you aim hands-free and commit with a second click. Right-click
// or Esc cancels either grip. Every armed mode behaves identically.

import { Application, Container, FederatedPointerEvent, Graphics, Sprite, Text, TextStyle, Ticker } from 'pixi.js';
import { COLORS, FLAT, FONT_BODY, LAYOUT, STAGE_H, STAGE_W, Z } from '../../theme';
import { glowTexture, sparkTexture } from '../../core/draw';
import { LogPane, Pane } from '../../runtime/panes';
import { animate, animateProps, easings, killTweensOf, wait } from '../../core/tween';
import { FxLayer } from '../../core/fx';
import { TargetingArrow } from '../../runtime/arrow';
import { CardSprite } from './cardSprite';
import { MinionSprite } from './minionSprite';
import { HeroSprite } from './heroSprite';
import { EndTurnButton, GameOverOverlay, ManaBar, Toast } from './hud';
import { RailConfirm } from '../../runtime/railConfirm';
import { TargetStage } from '../../runtime/interaction';
import { CarryMachine } from '../../runtime/carry';
import { GRID } from '../../ui/v2/grid';
import { PhaseRail } from '../../ui/v2/phaseRail';
import { PlayerPanel } from '../../ui/v2/playerPanel';
import { ZoneBrowser } from '../../ui/v2/zoneBrowser';
import { InfoColumn } from '../../ui/v2/infoColumn';
import { leaveToMainMenu } from '../../net/connection';
import type { GameAction, HSCardDef, HSCardInstance, HState, StateSource } from './engine';
import {
  AI, HUMAN,
  attackTargets, behaviorOf, canAttack, canEndTurn, cardDef, heroPowerReady,
  heroPowerTargets, heroPowerUntargeted, isPlayable, playTargets,
} from './engine';
import { HERO_POWER_INFO } from './cardText';

/** Press-movement below this is a click; beyond it, a drag. */
const CLICK_SLOP = 14;


// The canonical click-stage-confirm machine (docs/interactions.md): a click
// on a card/target is a SELECTION; the only commits are the immediate
// activation of an untargeted play and the ConfirmBar's CONFIRM.
// The pick-up/place half of the gesture lives in the shared CarryMachine;
// this union keeps only the staging state (clicks stage, CONFIRM commits).
type DragState =
  | { kind: 'none' }
  | { kind: 'stage'; source: StageSource; stage: TargetStage; downX: number; downY: number };

type StageSource =
  | { type: 'play'; card: HSCardInstance; sprite: CardSprite; position?: number }
  | { type: 'attack'; attackerId: string }
  | { type: 'power' };

export class Table extends Container {
  readonly fx: FxLayer;
  readonly arrow: TargetingArrow;
  readonly toast = new Toast();
  readonly gameOverOverlay = new GameOverOverlay();

  /** Set by the controller; receives legal-until-proven-otherwise intents. */
  onIntent?: (action: GameAction) => void;
  onEndTurn?: () => void;
  suppressBanners = false;

  private match: StateSource;
  private worldLayer = new Container(); // shaken by FxLayer
  private handLayer = new Container();
  private minionLayer = new Container();
  private heroLayer = new Container();
  private hudLayer = new Container();
  private dragLayer = new Container();
  private overlayLayer = new Container();

  private handSprites = new Map<string, CardSprite>();
  private minionSprites = new Map<string, MinionSprite>();
  private heroes: Record<string, HeroSprite> = {};
  private manaBar = new ManaBar();
  private enemyMana = new ManaBar(true);
  private endTurn: EndTurnButton;
  private stateLine: Text;

  private drag: DragState = { kind: 'none' };
  private carry = new CarryMachine<HSCardInstance, CardSprite>({
    onPickup: sprite => {
      this.hoverCard = null;
      // the carried card rides the cursor — it must be pointer-TRANSPARENT or
      // every placement/staging click would land on the card itself
      sprite.eventMode = 'none';
      sprite.zIndex = 999;
      killTweensOf(sprite);
      killTweensOf(sprite.scale);
      animateProps(sprite, { rotation: 0 }, { duration: 120 });
      animateProps(sprite.scale as unknown as Record<string, number>, { x: 0.72, y: 0.72 }, { duration: 140 });
      sprite.setGlow(COLORS.hoverGlow, 0.7);
    },
    canPlace: (x, y) => this.inBoardDropZone(x, y),
    place: (card, sprite, x, y) => this.activateCardAt(card, sprite, x, y),
    cancel: (_card, sprite) => this.snapBack(sprite),
  });
  // CONFIRM/CANCEL live in the rail under END TURN (user ruling 2026-07-05)
  private confirmBar = new RailConfirm(76, 280, 320);
  private v2Rail: PhaseRail | null = null;
  private v2Panels: Record<string, PlayerPanel> = {};
  private v2Info: InfoColumn | null = null;
  /** The info column, for the CONTROLLER to elevate its session CONTROLS strip
   *  above modal overlays (retrospective G4; batch-4 A: only the strip — the
   *  column's card info/log stay at table depth). */
  get sessionLayer(): InfoColumn | null {
    return this.v2Info;
  }
  private v2Browser: ZoneBrowser | null = null;
  logPane!: LogPane;
  private infoPanes: Record<string, Pane> = {};
  private inputEnabled = false;
  private ticker: Ticker;
  private moteTick: (t: Ticker) => void = () => {};
  private hoverCard: CardSprite | null = null;
  private inspector: Container | null = null;
  private inspectTimer: ReturnType<typeof setTimeout> | null = null;
  private keyHandler = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') this.cancelDrag();
  };

  constructor(app: Application, match: StateSource) {
    super();
    this.match = match;
    this.ticker = app.ticker;
    this.sortableChildren = true;

    // ── background & board
    this.worldLayer.zIndex = Z.background;
    this.addChild(this.worldLayer);
    this.buildBackground(app);

    this.fx = new FxLayer(this.worldLayer);
    this.fx.zIndex = Z.fx;
    this.addChild(this.fx);

    this.minionLayer.zIndex = Z.minions;
    this.heroLayer.zIndex = Z.heroes;
    this.hudLayer.zIndex = Z.hud;
    this.handLayer.zIndex = Z.hand;
    this.dragLayer.zIndex = Z.drag;
    this.overlayLayer.zIndex = Z.overlay;
    this.worldLayer.addChild(this.minionLayer, this.heroLayer);
    this.addChild(this.hudLayer, this.handLayer, this.dragLayer, this.overlayLayer);

    this.arrow = new TargetingArrow(app.ticker);
    this.arrow.zIndex = Z.fx + 1;
    this.addChild(this.arrow);

    // ── heroes
    for (const pid of [HUMAN, AI]) {
      const hero = new HeroSprite(pid, match.state.counters.hero_power[pid] ?? '', LAYOUT.heroPowerOffset);
      const pos = pid === HUMAN ? LAYOUT.playerHeroPos : LAYOUT.enemyHeroPos;
      hero.position.set(pos.x, pos.y);
      this.heroes[pid] = hero;
      this.heroLayer.addChild(hero);
    }
    this.heroes[HUMAN].onPowerPress = e => this.beginHeroPower(e);
    for (const pid of [HUMAN, AI]) {
      const hero = this.heroes[pid];
      hero.onWeaponHover = card => (card ? this.showInspectorCard(card, cardDef(card.entityId), hero.x, hero.y) : this.hideInspector());
      hero.onPowerHover = over => {
        const powerId = this.match.state.counters.hero_power[pid];
        if (!over || !powerId) {
          this.hideInspector();
          return;
        }
        const info = HERO_POWER_INFO[powerId];
        if (!info) return;
        // hero powers aren't cards in the DSL; synthesize a card face for them
        this.showInspectorCard(
          { id: '', entityId: `power_${powerId}`, name: info.name, cost: 2, type: 'spell' } as HSCardInstance,
          { id: `power_${powerId}`, name: info.name, cost: 2, type: 'spell', text: info.text },
          hero.x + LAYOUT.heroPowerOffset.x, hero.y
        );
      };
    }

    // ── HUD
    this.endTurn = new EndTurnButton(104, 30, 12);
    this.manaBar.position.set(LAYOUT.manaBarPos.x, LAYOUT.manaBarPos.y);
    this.enemyMana.position.set(LAYOUT.enemyManaPos.x, LAYOUT.enemyManaPos.y);
    this.endTurn.position.set(LAYOUT.endTurnPos.x, LAYOUT.endTurnPos.y);
    this.endTurn.onClick = () => this.onEndTurn?.();
    this.stateLine = new Text({
      text: '',
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 12, fill: 0x5f6f78, letterSpacing: 1 }),
    });
    this.stateLine.anchor.set(0.5);
    this.stateLine.position.set(LAYOUT.endTurnPos.x, LAYOUT.endTurnPos.y + 26);
    this.stateLine.style.wordWrap = true;
    this.stateLine.style.wordWrapWidth = 112;
    this.stateLine.style.align = 'center';
    this.hudLayer.addChild(this.manaBar, this.enemyMana, this.endTurn, this.stateLine);

    this.toast.zIndex = Z.toast;
    this.gameOverOverlay.zIndex = Z.overlay + 1;
    this.addChild(this.toast, this.gameOverOverlay);

    // staged-interaction commit bar (between board and hand)
    this.confirmBar.zIndex = Z.overlay;
    this.confirmBar.onConfirm = () => this.confirmStage();
    this.confirmBar.onCancel = () => this.cancelDrag();
    this.addChild(this.confirmBar);

    // ── global pointer plumbing
    this.eventMode = 'static';
    this.hitArea = { contains: () => true };
    this.on('pointermove', e => this.onPointerMove(e));
    this.on('pointerup', e => this.onPointerUp(e));
    this.on('pointerupoutside', e => this.onPointerUp(e));
    this.on('pointerdown', e => this.onPointerDown(e));
    this.on('rightdown', () => this.cancelDrag());
    window.addEventListener('keydown', this.keyHandler);
  }

  override destroy(options?: Parameters<Container['destroy']>[0]): void {
    window.removeEventListener('keydown', this.keyHandler);
    if (this.inspectTimer !== null) clearTimeout(this.inspectTimer);
    this.ticker.remove(this.moteTick); // motes must not animate a dead table
    super.destroy(options);
  }

  // ─── background ────────────────────────────────────────────────────────────

  private buildBackground(app: Application): void {
    void app;
    this.buildV2Chrome();
  }

  /** UI v2: the five-column grid — phase rail, player panels, play zone,
   *  info column. The play zone's flat bands echo v1's color language. */
  private buildV2Chrome(): void {
    const g = new Graphics();
    g.rect(0, 0, STAGE_W, STAGE_H).fill({ color: FLAT.appBg });
    const P = GRID.play;
    g.rect(P.oppField.x, P.oppField.y, P.oppField.w, P.oppField.h).fill({ color: FLAT.oppHalf });
    g.rect(P.oppField.x, P.oppField.y, P.oppField.w, P.oppField.h).stroke({ width: 1, color: FLAT.paneBorder });
    g.rect(P.myField.x, P.myField.y, P.myField.w, P.myField.h).fill({ color: FLAT.mineHalf });
    g.rect(P.myField.x, P.myField.y, P.myField.w, P.myField.h).stroke({ width: 1, color: FLAT.paneBorder });
    g.rect(P.hand.x, P.hand.y, P.hand.w, P.hand.h).fill({ color: FLAT.handBand });
    g.rect(P.hand.x, P.hand.y, P.hand.w, P.hand.h).stroke({ width: 1, color: FLAT.paneBorder });
    g.eventMode = 'none';
    this.worldLayer.addChild(g);

    this.worldLayer.sortableChildren = true; // phase-rail popover z-boosts above panels
    this.v2Rail = new PhaseRail([
      { id: 'start_of_turn', label: 'Start' },
      { id: 'main', label: 'Main' },
      { id: 'end_of_turn', label: 'End' },
    ]);
    this.worldLayer.addChild(this.v2Rail);

    for (const pid of [AI, HUMAN]) {
      const panel = new PlayerPanel(pid === HUMAN ? 'You' : 'Opponent', 380);
      panel.position.set(GRID.playerCol.x, pid === HUMAN ? 684 : 16);
      panel.onBrowseZone = key => this.openZoneBrowser(pid, key);
      this.worldLayer.addChild(panel);
      this.v2Panels[pid] = panel;
    }

    this.v2Info = new InfoColumn();
    this.v2Info.onLeave = () => leaveToMainMenu();
    this.v2Info.onRestart = () => this.gameOverOverlay.onRestart?.();
    this.v2Info.onUndo = () => {
      (window as unknown as { __game?: { debugUndo?: () => void } }).__game?.debugUndo?.();
    };
    this.addChild(this.v2Info);
    this.logPane = this.v2Info.log;

    this.v2Browser = new ZoneBrowser();
    this.addChild(this.v2Browser);

    // hovering a card name in the log previews the card
    this.logPane.onCardHover = key => {
      const def = cardDef(key);
      const stub = { id: '', entityId: key, name: def?.name ?? key, cost: def?.cost ?? 0, type: def?.type ?? 'minion' } as HSCardInstance;
      this.showInspectorCard(stub, def, 0, 0);
    };
  }

  /** UI v2: player panels — turn dot, zone chips; life/armor live on the hero
   *  plate which sits inside the panel. */
  private syncV2Panels(state: HState): void {
    for (const pid of [HUMAN, AI]) {
      const panel = this.v2Panels[pid];
      if (!panel) continue;
      panel.setActiveTurn(state.turnState.activePlayerId === pid);
      panel.setZones([
        { key: 'hand', label: 'Hand', count: (state.fields.hand[pid] || []).length, browsable: false },
        { key: 'deck', label: 'Deck', count: (state.fields.deck[pid] || []).length, browsable: false },
        { key: 'graveyard', label: 'GY', count: (state.fields.graveyard[pid] || []).length, browsable: true },
      ]);
    }
    this.v2Rail?.setActive(state.turnState.phaseId);
  }

  private openZoneBrowser(pid: string, key: string): void {
    if (!this.v2Browser || key !== 'graveyard') return;
    const cards = this.match.state.fields.graveyard[pid] || [];
    const faces = cards.map(c => {
      const f = new CardSprite(c, cardDef(c.entityId));
      f.scale.set(1.1);
      return f;
    });
    this.v2Browser.show(`${pid === HUMAN ? 'Your' : "Opponent's"} graveyard`, faces);
  }


  // ─── queries ────────────────────────────────────────────────────────────────

  /** Battlefield row center: v1 keys off the 1600 stage, v2 off the grid. */
  private rowCenterX(): number {
    return GRID.playCenterX;
  }

  /** Stage-space position of a character (minion instance or hero_<pid>). */
  positionOf(id: string): { x: number; y: number } | null {
    const m = this.minionSprites.get(id);
    if (m) return { x: m.x, y: m.y };
    for (const pid of [HUMAN, AI]) {
      if (id === `hero_${pid}`) {
        const h = this.heroes[pid];
        return { x: h.x, y: h.y };
      }
    }
    return null;
  }

  /** debug/e2e: the interaction machine's current state. */
  get debugUiMode(): string {
    const kind = this.drag.kind === 'stage'
      ? `stage:${this.drag.source.type}:${this.drag.stage.stagedOne ?? '-'}`
      : this.carry.carrying ? 'carry' : this.carry.active ? 'maybe' : 'none';
    return this.drag.kind === 'stage' ? kind : kind + (this.inputEnabled ? '' : ' (input off)');
  }

  setInputEnabled(on: boolean): void {
    this.inputEnabled = on;
    if (!on) this.cancelDrag();
    this.refreshAffordances();
  }

  // ─── reconcile ──────────────────────────────────────────────────────────────

  sync(state: HState): void {
    // HUD numbers
    this.manaBar.set(state.counters.mana[HUMAN] ?? 0, state.counters.max_mana[HUMAN] ?? 0);
    this.enemyMana.set(state.counters.mana[AI] ?? 0, state.counters.max_mana[AI] ?? 0);
    this.syncV2Panels(state);
    this.stateLine.text = state.counters.game_over
      ? 'Game over'
      : `Turn ${state.turnState.turnNumber + 1}`;

    for (const pid of [HUMAN, AI]) this.heroes[pid].update(state);

    this.hideInspector(); // whatever it pointed at may be gone
    this.syncHand(state);
    this.syncBattlefields(state);
    this.refreshAffordances();
  }

  private syncHand(state: HState): void {
    const hand = state.fields.hand[HUMAN] || [];
    const seen = new Set<string>();
    for (const card of hand) {
      seen.add(card.id);
      if (!this.handSprites.has(card.id)) {
        const sprite = new CardSprite(card, cardDef(card.entityId));
        sprite.position.set(LAYOUT.drawSpawnPos.x, LAYOUT.drawSpawnPos.y);
        sprite.scale.set(0.3);
        sprite.alpha = 0;
        this.bindHandCard(sprite);
        this.handSprites.set(card.id, sprite);
        this.handLayer.addChild(sprite);
      }
    }
    for (const [id, sprite] of this.handSprites) {
      if (!seen.has(id)) {
        this.handSprites.delete(id);
        if (this.hoverCard === sprite) this.hoverCard = null;
        killTweensOf(sprite);
        killTweensOf(sprite.scale);
        // fly toward board center and dissolve (play/discard/mulligan return)
        animateProps(sprite, { x: STAGE_W / 2, y: STAGE_H / 2 + 60, alpha: 0 }, { duration: 320, ease: easings.quadIn })
          .then(() => sprite.destroy());
      }
    }
    this.layoutHand();
  }

  private layoutHand(): void {
    const sprites = [...this.handSprites.values()];
    // order by current hand order
    const hand = this.match.state.fields.hand[HUMAN] || [];
    sprites.sort((a, b) => hand.findIndex(c => c.id === a.instanceId) - hand.findIndex(c => c.id === b.instanceId));
    const n = sprites.length;
    const spacing = Math.min(118, n > 1 ? 900 / (n - 1) : 0);
    const handScale = 134 / LAYOUT.card.w;
    sprites.forEach((sprite, i) => {
      const off = i - (n - 1) / 2;
      // straight utility row (Cockatrice pivot) — the x-slicer hover reads
      // slot positions, so geometry stays a flat function of index
      const home = {
        x: LAYOUT.handCenter.x + off * spacing,
        y: LAYOUT.handCenter.y - 26,
        rotation: 0,
        scale: handScale,
      };
      sprite.home = home;
      sprite.zIndex = i;
      if (this.carry.sprite === sprite) return;
      if (this.hoverCard === sprite) return;
      animateProps(sprite, { x: home.x, y: home.y, rotation: home.rotation, alpha: 1 }, { duration: 260, ease: easings.quadOut });
      animateProps(sprite.scale as unknown as Record<string, number>, { x: home.scale, y: home.scale }, { duration: 260, ease: easings.quadOut });
    });
    this.handLayer.sortableChildren = true;
  }

  private syncBattlefields(state: HState): void {
    const seen = new Set<string>();
    for (const pid of [HUMAN, AI]) {
      const row = state.fields.battlefield[pid] || [];
      const y = pid === HUMAN ? LAYOUT.playerRowY : LAYOUT.enemyRowY;
      const n = row.length;
      row.forEach((card, i) => {
        seen.add(card.id);
        const x = this.rowCenterX() + (i - (n - 1) / 2) * LAYOUT.minionGap;
        let sprite = this.minionSprites.get(card.id);
        if (!sprite) {
          sprite = new MinionSprite(card);
          sprite.position.set(x, y);
          sprite.scale.set(0.1);
          sprite.alpha = 0;
          this.bindMinion(sprite);
          this.minionSprites.set(card.id, sprite);
          this.minionLayer.addChild(sprite);
          animateProps(sprite, { alpha: 1 }, { duration: 200 });
          animate({ duration: 340, ease: easings.backOut }, t => sprite!.scale.set(0.1 + 0.9 * t));
          this.fx.impactDust(x, y);
        } else {
          animateProps(sprite, { x, y }, { duration: 300, ease: easings.quadOut });
        }
        sprite.update(state, card, this.inputEnabled && canAttack(this.match.actions, card.id));
      });
    }
    for (const [id, sprite] of this.minionSprites) {
      if (!seen.has(id)) {
        this.minionSprites.delete(id);
        killTweensOf(sprite);
        this.fx.burst(sprite.x, sprite.y, 0x3c3630, { count: 16, speed: 150, size: 22, gravity: 160 });
        animateProps(sprite, { alpha: 0, y: sprite.y + 16 }, { duration: 380, ease: easings.quadIn })
          .then(() => sprite.destroy());
      }
    }
  }

  /** Re-derive glows from the host's legal-action list + input lock. */
  private refreshAffordances(): void {
    const actions = this.inputEnabled ? this.match.actions : [];
    for (const sprite of this.handSprites.values()) {
      sprite.setOutline(isPlayable(actions, sprite.instanceId) ? 'select' : null);
    }
    this.endTurn.set(canEndTurn(actions), 'END TURN');
    if (this.drag.kind === 'none') {
      for (const [id, m] of this.minionSprites) {
        m.setReady(canAttack(actions, id));
      }
      this.heroes[HUMAN].setReady(canAttack(actions, `hero_${HUMAN}`));
      this.heroes[HUMAN].setPowerUsable(heroPowerReady(actions));
      this.heroes[AI].setPowerUsable(false);
      this.heroes[AI].setTargetable(false);
    }
  }

  private findMinion(state: HState, id: string): { pid: string; card: HSCardInstance } | null {
    for (const pid of [HUMAN, AI]) {
      const card = (state.fields.battlefield[pid] || []).find(c => c.id === id);
      if (card) return { pid, card };
    }
    return null;
  }

  // ─── input: hand cards ──────────────────────────────────────────────────────

  // ── hand hover: GEOMETRIC, not event-driven ─────────────────────────────────
  // Pixi's enter/leave hit-testing samples the pointer once per rendered
  // frame; a fast sweep across the fan skips cards and the hover only lands
  // when the mouse pauses. Instead, every pointer move slices the fan by x —
  // the card under the cursor is ALWAYS the hovered one, no misses, no lag.

  /** Cursor above this y (in stage space) is over the hand band. */
  private static readonly HAND_ENTER_Y = 812;
  /** Slightly higher exit line = hysteresis, so a raised card doesn't flicker. */
  private static readonly HAND_EXIT_Y = 786;

  private updateHandHover(px: number, py: number): void {
    if (!this.inputEnabled || this.drag.kind !== 'none') {
      this.setHoveredHandCard(null);
      return;
    }
    const bar = this.hoverCard ? Table.HAND_EXIT_Y : Table.HAND_ENTER_Y;
    if (py < bar) {
      this.setHoveredHandCard(null);
      return;
    }
    // nearest fan slot by home x, within half a raised card of the fan's ends
    let best: CardSprite | null = null;
    let bestD = Infinity;
    for (const sprite of this.handSprites.values()) {
      const d = Math.abs(px - sprite.home.x);
      if (d < bestD) {
        bestD = d;
        best = sprite;
      }
    }
    if (best && bestD > (LAYOUT.card.w * 1.12) / 2 + 14) best = null;
    this.setHoveredHandCard(best);
  }

  private setHoveredHandCard(sprite: CardSprite | null): void {
    if (this.hoverCard === sprite) return;
    const prev = this.hoverCard;
    this.hoverCard = sprite;
    if (prev && !prev.destroyed && this.carry.sprite !== prev) {
      const hand = this.match.state.fields.hand[HUMAN] || [];
      prev.zIndex = Math.max(0, hand.findIndex(c => c.id === prev.instanceId));
      killTweensOf(prev);
      killTweensOf(prev.scale);
      animateProps(prev, { x: prev.home.x, y: prev.home.y, rotation: prev.home.rotation }, { duration: 150, ease: easings.quadOut });
      animateProps(prev.scale as unknown as Record<string, number>, { x: prev.home.scale, y: prev.home.scale }, { duration: 150, ease: easings.quadOut });
    }
    if (sprite) {
      sprite.zIndex = 999;
      killTweensOf(sprite);
      killTweensOf(sprite.scale);
      // fast raise = snappy; the lower is slightly slower to read as settling
      animateProps(sprite, { x: sprite.home.x, y: STAGE_H - LAYOUT.card.h * 0.62, rotation: 0 }, { duration: 90, ease: easings.quadOut });
      animateProps(sprite.scale as unknown as Record<string, number>, { x: 1.12, y: 1.12 }, { duration: 90, ease: easings.quadOut });
      // hand hover fills Card Info instantly (was never wired — user report)
      const hand = this.match.state.fields.hand[HUMAN] || [];
      const card = hand.find(c => c.id === sprite.instanceId);
      if (card) this.showInspectorCard(card, cardDef(card.entityId), sprite.x, sprite.y);
    }
  }

  private bindHandCard(sprite: CardSprite): void {
    sprite.eventMode = 'static';
    sprite.cursor = 'pointer';
    sprite.on('pointerdown', (e: FederatedPointerEvent) => {
      const p = this.toLocal(e.global);
      if (this.carry.carrying || this.drag.kind === 'stage') {
        // clicking back into the hand while an action is open = cancel it
        this.cancelDrag();
        e.stopPropagation();
        return;
      }
      if (!this.inputEnabled || this.drag.kind !== 'none') return;
      // the fan overlaps: the press belongs to the card the hover slicer says
      // is under the cursor (the raised one), not whichever sprite's pixels
      // happened to win the hit test
      const target = this.hoverCard ?? sprite;
      this.beginMaybe(target, p.x, p.y);
      e.stopPropagation();
    });
  }

  private beginMaybe(sprite: CardSprite, px: number, py: number): void {
    const card = (this.match.state.fields.hand[HUMAN] || []).find(c => c.id === sprite.instanceId);
    if (!card || !isPlayable(this.match.actions, card.id)) return;
    this.carry.beginMaybe(card, sprite, px, py);
  }


  /** The activation click: place the carried card on the board. Untargeted →
   *  the placement IS the commit (immediate activation). Targeted → the card
   *  docks and target staging begins. */
  private activateCardAt(card: HSCardInstance, sprite: CardSprite, x: number, y: number): void {
    if (!this.inBoardDropZone(x, y)) {
      this.snapBack(sprite); // off-board placement click = cancel
      return;
    }
    const behavior = behaviorOf(card);
    // Minions land at the SLOT under the placement point — the chosen index
    // is how many current minions sit left of the x. Rightmost → omit
    // (engine appends). Captured NOW, so a targeted battlecry still summons
    // where the card was placed.
    let position: number | undefined;
    if (behavior.type === 'minion') {
      const row = this.match.state.fields.battlefield[HUMAN] || [];
      const n = row.length;
      const pos = row.filter((_, i) =>
        this.rowCenterX() + (i - (n - 1) / 2) * LAYOUT.minionGap < x).length;
      if (pos < n) position = pos;
    }
    const targets = behavior.validateTarget !== undefined ? playTargets(this.match.actions, card.id) : [];
    if (targets.length === 0) {
      const payload: Record<string, unknown> = { cardId: card.id };
      if (position !== undefined) payload.position = position;
      this.onIntent?.({ type: 'PLAY_CARD', playerId: HUMAN, payload });
      return;
    }
    // dock at the placement point while the target is chosen
    const dockX = Math.max(LAYOUT.board.x + 90, Math.min(LAYOUT.board.x + LAYOUT.board.w - 90, x));
    const dockY = LAYOUT.playerRowY + 62;
    killTweensOf(sprite);
    killTweensOf(sprite.scale);
    animateProps(sprite, { x: dockX, y: dockY, rotation: 0 }, { duration: 160 });
    animateProps(sprite.scale as unknown as Record<string, number>, { x: 0.6, y: 0.6 }, { duration: 160 });
    this.enterStage(
      { type: 'play', card, sprite, ...(position !== undefined ? { position } : {}) },
      targets, dockX, dockY - 66, x, y
    );
  }

  /** Open target staging for an activated source. */
  /** Commit policy per source (user ruling 2026-07-04): CARD plays stage +
   *  explicit CONFIRM (costed, irrevocable — worth a beat); attacks and hero
   *  power commit the instant a target is staged (pace). Same machine, one
   *  flag. */
  private instantCommit(source: StageSource): boolean {
    return source.type !== 'play';
  }

  private enterStage(source: StageSource, targets: string[], arrowX: number, arrowY: number, downX: number, downY: number): void {
    const stage = new TargetStage({ validTargets: targets, onChange: () => this.dressStage() });
    this.drag = { kind: 'stage', source, stage, downX, downY };
    this.arrow.show(arrowX, arrowY);
    this.highlightTargets(targets, true);
    if (!this.instantCommit(source)) this.confirmBar.show();
    this.hideInspector();
  }

  /** Re-dress staging affordances: lock the arrow to the staged target and
   *  put its name on the CONFIRM pill. */
  private dressStage(): void {
    if (this.drag.kind !== 'stage') return;
    const staged = this.drag.stage.stagedOne;
    if (staged && this.instantCommit(this.drag.source)) {
      this.confirmStage(); // attacks/hero power: staging IS the commit
      return;
    }
    // hard orange-red ring on the staged target (selection must be obvious)
    for (const id of this.drag.stage.validTargets) {
      this.minionSprites.get(id)?.setSelected(id === staged);
    }
    for (const pid of [HUMAN, AI]) {
      this.heroes[pid]!.setSelected(staged === `hero_${pid}`);
    }
    if (staged) {
      const pos = this.positionOf(staged);
      if (pos) this.arrow.aim(pos.x, pos.y - 10);
      this.confirmBar.setConfirm(true, `CONFIRM → ${this.characterName(staged)}`);
    } else {
      this.confirmBar.setConfirm(false, 'CONFIRM');
    }
  }

  private characterName(id: string): string {
    if (id === `hero_${HUMAN}`) return 'your hero';
    if (id === `hero_${AI}`) return 'enemy hero';
    return this.findMinion(this.match.state, id)?.card.name ?? id;
  }

  /** A click while staging: toggle whatever legal target is under it.
   *  Clicks on empty space keep the stage — cancel is explicit. */
  private stageClickAt(x: number, y: number): boolean {
    if (this.drag.kind !== 'stage') return false;
    const hit = this.pickTarget(x, y, this.drag.stage.validTargets);
    if (hit) {
      this.drag.stage.toggle(hit);
      return true;
    }
    return false;
  }

  /** CONFIRM: compose and submit the staged intent. */
  private confirmStage(): void {
    if (this.drag.kind !== 'stage') return;
    const { source, stage } = this.drag;
    const target = stage.stagedOne;
    if (!target) return;
    this.drag = { kind: 'none' };
    this.highlightTargets([], false);
    this.arrow.hide();
    this.confirmBar.hide();
    switch (source.type) {
      case 'play': {
        const payload: Record<string, unknown> = { cardId: source.card.id, targetId: target };
        if (source.position !== undefined) payload.position = source.position;
        this.onIntent?.({ type: 'PLAY_CARD', playerId: HUMAN, payload });
        break;
      }
      case 'attack':
        this.onIntent?.({ type: 'DECLARE_ATTACK', playerId: HUMAN, payload: { attackerId: source.attackerId, defenderId: target } });
        break;
      case 'power':
        this.onIntent?.({ type: 'USE_HERO_POWER', playerId: HUMAN, payload: { targetId: target } });
        break;
    }
  }

  // ─── input: attacks ─────────────────────────────────────────────────────────

  private bindMinion(sprite: MinionSprite): void {
    sprite.eventMode = 'static';
    sprite.cursor = 'pointer';
    sprite.on('pointerdown', (e: FederatedPointerEvent) => {
      const p = this.toLocal(e.global);
      if (this.drag.kind === 'stage') {
        // every press restarts the drag-release measurement (pointerup
        // compares against the LATEST press, not the stage-entry point)
        this.drag.downX = p.x;
        this.drag.downY = p.y;
        // clicking the armed attacker again cancels; a legal target stages
        if (this.drag.source.type === 'attack' && this.drag.source.attackerId === sprite.instanceId) {
          this.cancelDrag();
        } else {
          this.stageClickAt(p.x, p.y);
        }
        e.stopPropagation();
        return;
      }
      if (this.carry.carrying) return; // bubbles to the global handler (board placement)
      if (!this.inputEnabled || this.drag.kind !== 'none' || this.carry.active) return;
      if (!canAttack(this.match.actions, sprite.instanceId)) return;
      this.enterAttackStage(sprite.instanceId, sprite.x, sprite.y, p.x, p.y);
      e.stopPropagation();
    });
    // hover (or tap a non-actionable minion) to inspect the full card
    sprite.on('pointerover', () => this.queueInspect(sprite));
    sprite.on('pointerout', () => this.unqueueInspect());
    sprite.on('pointertap', () => {
      if (this.drag.kind !== 'none') return;
      this.showInspectorForMinion(sprite);
    });
  }

  private enterAttackStage(attackerId: string, fromX: number, fromY: number, downX: number, downY: number): void {
    this.enterStage({ type: 'attack', attackerId }, attackTargets(this.match.actions, attackerId), fromX, fromY, downX, downY);
  }

  private onPointerDown(e: FederatedPointerEvent): void {
    if (e.button === 2) {
      this.cancelDrag();
      return;
    }
    const p = this.toLocal(e.global);
    if (this.carry.pointerDown(p.x, p.y)) return; // sticky-carry placement click
    switch (this.drag.kind) {
      case 'stage':
        // every press restarts the drag-release measurement
        this.drag.downX = p.x;
        this.drag.downY = p.y;
        // clicks stage/unstage; empty space keeps the stage (cancel is explicit)
        this.stageClickAt(p.x, p.y);
        return;
      case 'none': {
        if (!this.inputEnabled) return;
        // hero attack (weapon equipped)
        const hero = this.heroes[HUMAN];
        if (Math.hypot(p.x - hero.x, p.y - hero.y) < 70 && canAttack(this.match.actions, `hero_${HUMAN}`)) {
          this.enterAttackStage(`hero_${HUMAN}`, hero.x, hero.y, p.x, p.y);
          return;
        }
        // press in the hand band that no card sprite claimed still belongs to
        // the hovered (raised) card
        if (this.hoverCard) this.beginMaybe(this.hoverCard, p.x, p.y);
        return;
      }
      default:
        return;
    }
  }

  private beginHeroPower(e?: FederatedPointerEvent): void {
    const pointer = e ? this.toLocal(e.global) : null;
    // pressing the button while ITS staging is open = cancel (toggle)
    if (this.drag.kind === 'stage' && this.drag.source.type === 'power') {
      this.cancelDrag();
      return;
    }
    if (!this.inputEnabled || this.drag.kind !== 'none' || this.carry.active) return;
    const actions = this.match.actions;
    if (!heroPowerReady(actions)) {
      this.toast.show('Hero power is not usable right now.');
      return;
    }
    if (heroPowerUntargeted(actions)) {
      // untargeted power (Reinforce): immediate activation
      this.onIntent?.({ type: 'USE_HERO_POWER', playerId: HUMAN, payload: {} });
      return;
    }
    // targeted power (Fireblast): stage a target, confirm commits
    const hero = this.heroes[HUMAN];
    const bx = hero.x + LAYOUT.heroPowerOffset.x;
    const by = hero.y + LAYOUT.heroPowerOffset.y;
    this.enterStage({ type: 'power' }, heroPowerTargets(actions), bx, by, pointer?.x ?? bx, pointer?.y ?? by);
  }

  // ─── input: shared move/up ──────────────────────────────────────────────────

  private onPointerMove(e: FederatedPointerEvent): void {
    const p = this.toLocal(e.global);
    if (this.carry.pointerMove(p.x, p.y)) return;
    switch (this.drag.kind) {
      case 'stage':
        // free-aim until a target is staged; then the arrow stays locked on it
        if (!this.drag.stage.stagedOne) this.arrow.aim(p.x, p.y);
        break;
      default:
        // idle: keep the hand's hover glued to the cursor
        this.updateHandHover(p.x, p.y);
        break;
    }
  }

  private onPointerUp(e: FederatedPointerEvent): void {
    const p = this.toLocal(e.global);
    if (this.carry.pointerUp(p.x, p.y)) return;
    const drag = this.drag;
    switch (drag.kind) {
      case 'stage': {
        // drag-release habit support: a real drag ending on a legal target
        // STAGES it (never commits — CONFIRM still required)
        const moved = Math.hypot(p.x - drag.downX, p.y - drag.downY);
        if (moved > CLICK_SLOP) this.stageClickAt(p.x, p.y);
        break;
      }
      default:
        break;
    }
  }

  /** Placement clicks must land ON the board — not on HUD chrome beside it. */
  private inBoardDropZone(x: number, y: number): boolean {
    const b = LAYOUT.board;
    return x > b.x - 20 && x < b.x + b.w + 20 && y > b.y - 40 && y < b.y + b.h + 20;
  }

  private cancelDrag(): void {
    this.carry.cancel(); // delegate snap-backs the carried sprite
    if (this.drag.kind === 'stage' && this.drag.source.type === 'play') this.snapBack(this.drag.source.sprite);
    this.drag = { kind: 'none' };
    this.arrow.hide();
    this.confirmBar.hide();
    this.highlightTargets([], false);
    this.hideInspector();
    this.refreshAffordances();
  }

  // ─── inspection: full card faces for things in play ────────────────────────

  private queueInspect(sprite: MinionSprite): void {
    if (this.drag.kind !== 'none' || this.carry.active) return;
    this.unqueueInspect();
    this.inspectTimer = setTimeout(() => {
      this.inspectTimer = null;
      if (this.drag.kind === 'none' && !sprite.destroyed) this.showInspectorForMinion(sprite);
    }, 50); // near-instant: the sticky pane makes churn cheap (user: previews lag)
  }

  private unqueueInspect(): void {
    if (this.inspectTimer !== null) {
      clearTimeout(this.inspectTimer);
      this.inspectTimer = null;
    }
    this.hideInspector();
  }

  private showInspectorForMinion(sprite: MinionSprite): void {
    const found = this.findMinion(this.match.state, sprite.instanceId);
    if (!found) return;
    this.showInspectorCard(found.card, cardDef(found.card.entityId), sprite.x, sprite.y);
  }

  /** Full card face beside (x, y) — read-only, never intercepts the pointer. */
  private showInspectorCard(card: HSCardInstance, def: HSCardDef | undefined, x: number, y: number): void {
    void x;
    void y;
    const face = new CardSprite(card, def);
    face.eventMode = 'none';
    // sticky preview in the info column; ART/TEXT toggle lives there
    face.scale.set(1.5);
    this.v2Info?.setCard(face, {
      name: card.name,
      typeLine: [card.type, (card as unknown as { race?: string }).race].filter(Boolean).join(' — '),
      ...(def?.text !== undefined ? { text: def.text } : {}),
    });
  }

  private hideInspector(): void {
    // v2 previewer is STICKY by design — the last card stays visible
    if (this.inspector) {
      const face = this.inspector;
      this.inspector = null;
      animateProps(face, { alpha: 0 }, { duration: 90 }).then(() => !face.destroyed && face.destroy());
    }
  }

  private snapBack(sprite: CardSprite): void {
    if (sprite.destroyed) return;
    sprite.eventMode = 'static'; // undo the carry's pointer transparency
    killTweensOf(sprite);
    killTweensOf(sprite.scale);
    animateProps(sprite, { x: sprite.home.x, y: sprite.home.y, rotation: sprite.home.rotation }, { duration: 240, ease: easings.quadOut });
    animateProps(sprite.scale as unknown as Record<string, number>, { x: sprite.home.scale, y: sprite.home.scale }, { duration: 240, ease: easings.quadOut });
    this.refreshAffordances();
  }

  private pickTarget(x: number, y: number, validIds: string[]): string | null {
    let best: string | null = null;
    let bestD = 85;
    for (const id of validIds) {
      const pos = this.positionOf(id);
      if (!pos) continue;
      const d = Math.hypot(x - pos.x, y - pos.y);
      if (d < bestD) {
        bestD = d;
        best = id;
      }
    }
    return best;
  }

  private highlightTargets(ids: string[], on: boolean): void {
    const set = new Set(ids);
    for (const [id, m] of this.minionSprites) m.setTargetable(on && set.has(id));
    for (const pid of [HUMAN, AI]) this.heroes[pid].setTargetable(on && set.has(`hero_${pid}`));
    if (!on) {
      // leaving a staged interaction clears the selection rings too
      for (const m of this.minionSprites.values()) m.setSelected(false);
      for (const pid of [HUMAN, AI]) this.heroes[pid]!.setSelected(false);
      this.refreshAffordances();
    }
  }

  // ─── animation hooks used by the animator ──────────────────────────────────

  /** Show an enemy-played card large near the board edge, then fade. */
  async revealEnemyCard(card: HSCardInstance): Promise<void> {
    const sprite = new CardSprite(card, cardDef(card.entityId));
    sprite.position.set(STAGE_W / 2 + 330, 260);
    sprite.scale.set(0.4);
    sprite.alpha = 0;
    sprite.rotation = 0.06;
    this.overlayLayer.addChild(sprite);
    await Promise.all([
      animateProps(sprite, { alpha: 1 }, { duration: 160 }),
      animate({ duration: 300, ease: easings.backOut }, t => sprite.scale.set(0.4 + 0.75 * t)),
    ]);
    await wait(720);
    await animateProps(sprite, { alpha: 0, y: sprite.y - 30 }, { duration: 240, ease: easings.quadIn });
    sprite.destroy();
  }

  /** Attack lunge: dash into the defender, fire impact fx at contact, return. */
  async lunge(attackerId: string, defenderId: string, onImpact: () => void): Promise<void> {
    const from = this.positionOf(attackerId);
    const to = this.positionOf(defenderId);
    const sprite = this.minionSprites.get(attackerId) ?? (attackerId === `hero_${HUMAN}` ? this.heroes[HUMAN] : attackerId === `hero_${AI}` ? this.heroes[AI] : null);
    if (!from || !to || !sprite) {
      onImpact();
      return;
    }
    const ox = sprite.x;
    const oy = sprite.y;
    sprite.zIndex = 999;
    if ('parent' in sprite && sprite.parent) sprite.parent.sortableChildren = true;
    // wind-up away from the target, then dash
    const dx = to.x - ox;
    const dy = to.y - oy;
    const len = Math.hypot(dx, dy) || 1;
    const nx = dx / len;
    const ny = dy / len;
    await animateProps(sprite, { x: ox - nx * 28, y: oy - ny * 28 }, { duration: 160, ease: easings.quadOut });
    await animateProps(sprite, { x: to.x - nx * 46, y: to.y - ny * 46 }, { duration: 130, ease: easings.cubicIn });
    onImpact();
    await animateProps(sprite, { x: ox, y: oy }, { duration: 300, ease: easings.quadOut, delay: 60 });
    sprite.zIndex = 0;
  }

  /** Small grace period so pop-ins/dissolves finish before the next step. */
  async settle(): Promise<void> {
    await wait(300);
  }
}
