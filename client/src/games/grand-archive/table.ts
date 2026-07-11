// ─── GA table: v2 grid, read-mostly until GA enumerate hooks land ────────────
// Champion renders IN the player panel (virtual placement — the DSL keeps it
// on the field; the panel is the click surface, HS-hero style). Field units
// on the battlefield rows, memory/GY/banish as browsable chips, the Effects
// Stack in the floating window. Interactions stay offer-driven: with no
// enumerate hooks engine-side yet, affordances simply stay dark.

import { Application, Container, FederatedPointerEvent, Graphics, Text, TextStyle } from 'pixi.js';
import { FLAT, FONT_BODY, STAGE_H, STAGE_W, Z } from '../../theme';
import { LogPane, flatButton } from '../../runtime/panes';
import { CarryMachine } from '../../runtime/carry';
import { Toast, GameOverOverlay } from '../../runtime/widgets';
import { FxLayer } from '../../core/fx';
import { animateProps, easings, wait } from '../../core/tween';
import { GRID } from '../../ui/v2/grid';
import { PhaseRail } from '../../ui/v2/phaseRail';
import { PlayerPanel } from '../../ui/v2/playerPanel';
import { ZoneBrowser } from '../../ui/v2/zoneBrowser';
import { InfoColumn } from '../../ui/v2/infoColumn';
import { leaveToMainMenu } from '../../net/connection';
import { FloatingWindow } from '../../ui/v2/floatWindow';
import { COMBAT_PHASE } from '@cardinal/engine/dsls/grand-archive/index.js';
import type { GameAction, GState, GACardInstance } from './engine';
import { P1, P2, cardDefOf, offersFor, passOffer } from './engine';
import { gaArt } from './art';
import { Sprite } from 'pixi.js';
import { ShapeOverlay, shapeForChoice, type ShapeHost, type Answer } from '../../ui/shapes/shapeOverlay';

interface MatchView {
  readonly state: GState;
  readonly actions: GameAction[];
  readonly perspective: string;
}

const CARD_W = 96;
const CARD_H = 132;

/** GA band layout (user 2026-07-04 rev 2): each player's memory sits between
 *  their battlefield and their edge — battlefields face each other in the
 *  middle. Top→bottom: OPP MEMORY, opp field, my field, MY MEMORY, hand. */
const BANDS = {
  oppMemory: { y: 16, h: 96 },
  oppField: { y: 122, h: 296 },    // units y 270 (second-row capacity y 170)
  myField: { y: 428, h: 296 },     // materialize row y 490, units y 575... see rows
  myMemory: { y: 734, h: 112 },
} as const;

/** For a minted triggered ability, the CAUSING card's template id (the engine
 *  stamps counters.source — see mintGroup/mintAbilityOntoStack). */
function sourceKeyOf(card: GACardInstance): string {
  if (card.entityId !== 'triggered_ability') return card.entityId;
  return ((card.counters as { source?: string } | undefined)?.source) ?? card.entityId;
}

/** GA card face: the fetched full render when present, else a flat
 *  procedural face (name/cost/stats). Triggered abilities borrow their
 *  SOURCE card's face with a TRIGGER banner. */
function gaFace(card: GACardInstance, scale = 1): Container {
  const c = new Container();
  const key = sourceKeyOf(card);
  const isTrigger = key !== card.entityId;
  const def = cardDefOf(key);
  const full = gaArt.fullCard(key);
  if (full && isTrigger) {
    const s = new Sprite(full);
    s.anchor.set(0.5);
    s.scale.set(Math.min(CARD_W / full.width, CARD_H / full.height));
    c.addChild(s);
    const band = new Graphics();
    band.rect(-CARD_W / 2, CARD_H / 2 - 26, CARD_W, 18).fill({ color: 0x1a1a1e, alpha: 0.92 });
    band.rect(-CARD_W / 2, CARD_H / 2 - 26, CARD_W, 18).stroke({ width: 1, color: 0xd8b44a });
    c.addChild(band);
    const tag = new Text({
      text: 'TRIGGER',
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 9, fontWeight: 'bold', fill: 0xd8b44a, letterSpacing: 2 }),
    });
    tag.anchor.set(0.5);
    tag.position.set(0, CARD_H / 2 - 17);
    c.addChild(tag);
    c.scale.set(scale);
    return c;
  }
  if (full) {
    const s = new Sprite(full);
    s.anchor.set(0.5);
    s.scale.set(Math.min(CARD_W / full.width, CARD_H / full.height));
    c.addChild(s);
    c.scale.set(scale);
    return c;
  }
  const g = new Graphics();
  g.rect(-CARD_W / 2, -CARD_H / 2, CARD_W, CARD_H).fill({ color: FLAT.panelBg });
  g.rect(-CARD_W / 2, -CARD_H / 2, CARD_W, CARD_H).stroke({ width: 1, color: FLAT.paneBorder });
  c.addChild(g);
  const name = new Text({
    text: isTrigger ? `Trigger: ${def?.name ?? key}` : card.name ?? card.entityId,
    style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 10, fontWeight: 'bold', fill: FLAT.text, wordWrap: true, wordWrapWidth: CARD_W - 10 }),
  });
  name.position.set(-CARD_W / 2 + 5, -CARD_H / 2 + 4);
  c.addChild(name);
  const d = def as { life?: number; power?: number; reserveCost?: number; memoryCost?: number } | undefined;
  const stats = [
    d?.reserveCost !== undefined ? `res ${d.reserveCost}` : null,
    d?.memoryCost !== undefined ? `mem ${d.memoryCost}` : null,
    d?.power !== undefined ? `⚔${d.power}` : null,
    d?.life !== undefined ? `♥${d.life}` : null,
  ].filter(Boolean).join(' ');
  const st = new Text({
    text: stats,
    style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 10, fill: FLAT.textDim }),
  });
  st.position.set(-CARD_W / 2 + 5, CARD_H / 2 - 16);
  c.addChild(st);
  c.scale.set(scale);
  return c;
}

export class GaTable extends Container {
  readonly fx: FxLayer;
  readonly toast = new Toast();
  readonly gameOverOverlay = new GameOverOverlay();
  onIntent?: (action: GameAction) => void;
  onCycleMode?: () => void;
  onPassTurn?: () => void;
  onToggleStop?: (phase: string, side: 'mine' | 'theirs') => void;
  logPane!: LogPane;

  private match: MatchView;
  private world = new Container();
  private cardLayer = new Container();
  private rail: PhaseRail;
  private panels = new Map<string, PlayerPanel>();
  private info: InfoColumn;
  private browser: ZoneBrowser;
  private stackWin: FloatingWindow;
  private passControl: { setEnabled: (on: boolean) => void; label: Text };
  private passTurnControl!: ReturnType<PhaseRail['addControl']>;
  private modeControl!: ReturnType<PhaseRail['addControl']>;
  private inputEnabled = true;
  // target staging: cardId → (targetId or '' for untargeted) → offer
  private staged: { cardId: string; byTarget: Map<string, GameAction> } | null = null;
  private choiceLayer = new Container();
  // shared shape-widget floor: any pending choice not caught by a bespoke
  // override renders here (generic offers list + composable widgets).
  private shapes = new ShapeOverlay();
  /** Wired by the controller: dry-run a SUBMIT_CHOICE answer for the shape floor. */
  onProbe?: (action: GameAction) => string | null;
  static readonly BANDS = BANDS;
  private intentLayers = new Map<string, Container>();
  private champLayers = new Map<string, Container>();
  // live face registry for animations (rebuilt every sync)
  private faceById = new Map<string, Container>();
  private knownIds = new Set<string>();
  // retaliation compose-a-set (docs/interactions.md): toggled unit ids
  private retalSel = new Set<string>();
  private retalChoiceId: string | null = null;
  // reserve-payment picking: choose the hand cards that go to memory
  private payPick: { cardId: string; cost: number; chosen: Set<string>; offers: GameAction[]; dropX: number; dropY: number } | null = null;
  // carry-to-board (HS/MTG parity): pick a hand card up, place it on the board
  private carry = new CarryMachine<GACardInstance, Container>({
    onPickup: face => {
      this.cardLayer.sortableChildren = true;
      face.zIndex = 999;
      face.eventMode = 'none'; // pointer-transparent while carried
      face.scale.set(1.1);
    },
    place: (card, _face, x, y) => this.placeCarried(card, x, y),
    cancel: () => this.sync(),
  });
  private stagedPos: { x: number; y: number } | null = null;

  constructor(app: Application, match: MatchView) {
    super();
    void app;
    this.match = match;
    this.sortableChildren = true;

    // GA vertical layout (user 2026-07-04): battlefields hold TWO card rows
    // (not three); the freed center hosts the MEMORY strips — face-down for
    // everyone (memory is owner-visible only; hover your own for the preview).
    const g = new Graphics();
    g.rect(0, 0, STAGE_W, STAGE_H).fill({ color: FLAT.appBg });
    const P = GRID.play;
    const B = GaTable.BANDS;
    g.rect(P.x, B.oppField.y, P.w, B.oppField.h).fill({ color: FLAT.oppHalf });
    g.rect(P.x, B.oppField.y, P.w, B.oppField.h).stroke({ width: 1, color: FLAT.paneBorder });
    g.rect(P.x, B.oppMemory.y, P.w, B.oppMemory.h).fill({ color: 0x2a2330 });
    g.rect(P.x, B.oppMemory.y, P.w, B.oppMemory.h).stroke({ width: 1, color: FLAT.paneBorder });
    g.rect(P.x, B.myMemory.y, P.w, B.myMemory.h).fill({ color: 0x232a30 });
    g.rect(P.x, B.myMemory.y, P.w, B.myMemory.h).stroke({ width: 1, color: FLAT.paneBorder });
    g.rect(P.x, B.myField.y, P.w, B.myField.h).fill({ color: FLAT.mineHalf });
    g.rect(P.x, B.myField.y, P.w, B.myField.h).stroke({ width: 1, color: FLAT.paneBorder });
    g.rect(P.hand.x, P.hand.y, P.hand.w, P.hand.h).fill({ color: FLAT.handBand });
    g.rect(P.hand.x, P.hand.y, P.hand.w, P.hand.h).stroke({ width: 1, color: FLAT.paneBorder });
    for (const [label, y] of [['MEMORY', B.oppMemory.y + 6], ['MEMORY', B.myMemory.y + 6]] as const) {
      const t = new Text({
        text: label,
        style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 10, fontWeight: 'bold', fill: FLAT.textDim, letterSpacing: 3 }),
      });
      t.position.set(P.x + 10, y);
      t.eventMode = 'none';
      t.zIndex = Z.background;
      this.addChild(t);
    }
    g.eventMode = 'none';
    g.zIndex = Z.background;
    this.addChild(g);

    this.world.zIndex = Z.board;
    this.world.addChild(this.cardLayer);
    this.addChild(this.world);
    this.fx = new FxLayer(this.world);
    this.fx.zIndex = Z.fx;
    this.addChild(this.fx);

    // the turn's linear phases + the DETACHED combat steps (engine phase
    // routing, 2026-07-04): combat is entered from Main on demand and is
    // re-entrant — the rail lists its steps so the active highlight tracks
    // them and response-window stops are markable like any phase
    this.rail = new PhaseRail([
      { id: 'wake_up', label: 'Wake up' },
      { id: 'materialize', label: 'Materialize' },
      { id: 'recollection', label: 'Recollection' },
      { id: 'draw', label: 'Draw' },
      { id: 'main', label: 'Main' },
      { id: COMBAT_PHASE.declaration, label: '· Declaration' },
      { id: COMBAT_PHASE.retaliation, label: '· Retaliation' },
      { id: COMBAT_PHASE.damage, label: '· Damage' },
      { id: 'end', label: 'End' },
    ]);
    this.rail.zIndex = Z.background + 1;
    this.addChild(this.rail);
    this.rail.onToggleStop = (phase, side) => this.onToggleStop?.(phase, side);
    this.passControl = (() => {
      const b = this.rail.addControl('Pass');
      b.button.on('pointertap', () => {
        const pass = passOffer(this.match.actions);
        if (pass) this.onIntent?.(pass);
      });
      return { setEnabled: b.setEnabled, label: b.label };
    })();
    this.passTurnControl = this.rail.addControl('Pass turn');
    this.passTurnControl.button.on('pointertap', () => this.onPassTurn?.());
    this.modeControl = this.rail.addControl('Auto: Smart');
    this.modeControl.button.on('pointertap', () => this.onCycleMode?.());

    for (const pid of [P2, P1]) {
      const panel = new PlayerPanel(pid, 380);
      panel.position.set(GRID.playerCol.x, pid === P1 ? 684 : 16);
      panel.onBrowseZone = key => this.openZone(pid, key as 'memory' | 'graveyard' | 'banish' | 'lineage');
      const intentLay = new Container();
      intentLay.position.set(12, 190);
      panel.addChild(intentLay);
      this.intentLayers.set(pid, intentLay);
      const champLay = new Container();
      panel.addChild(champLay);
      this.champLayers.set(pid, champLay);
      this.addChild(panel);
      this.panels.set(pid, panel);
    }

    this.info = new InfoColumn();
    this.info.onLeave = () => leaveToMainMenu();
    this.info.onRestart = () => this.gameOverOverlay.onRestart?.();
    this.info.onUndo = () => {
      (window as unknown as { __game?: { debugUndo?: () => void } }).__game?.debugUndo?.();
    };
    // Session meta-controls above ALL modal overlays (retrospective G4): GA's
    // choice/shape layers live INSIDE the table, so elevate WITHIN it — and
    // ONLY the controls strip (batch-4 A: the whole column above modals put
    // card info/log in front of choices).
    this.addChild(this.info);
    this.logPane = this.info.log;
    this.info.mountControlsAbove(this, Z.overlay + 3);

    this.browser = new ZoneBrowser();
    this.addChild(this.browser);

    // hovering a card name in the log previews the card
    this.logPane.onCardHover = key => {
      const def = cardDefOf(key);
      if (!def) return;
      const stub = { id: '', entityId: key, name: def.name } as GACardInstance;
      this.info.setCard(gaFace(stub, 2.6), {
        name: def.name ?? key,
        typeLine: String((def as { type?: string }).type ?? ''),
        text: (def as { text?: string }).text ?? '',
      });
    };

    this.stackWin = new FloatingWindow('Effects Stack', 400, 250, 'cgc-ga-stackwin');
    this.stackWin.restorePosition(430, 300);
    this.stackWin.visible = false;
    this.addChild(this.stackWin);

    this.choiceLayer.zIndex = Z.overlay;
    this.addChild(this.choiceLayer);
    this.shapes.zIndex = Z.overlay;
    this.addChild(this.shapes);

    // global pointer plumbing for the carry gesture (shared CarryMachine)
    this.eventMode = 'static';
    this.hitArea = { contains: () => true };
    this.on('pointermove', e => {
      const pnt = this.toLocal(e.global);
      this.carry.pointerMove(pnt.x, pnt.y);
    });
    this.on('pointerup', e => {
      const pnt = this.toLocal(e.global);
      this.carry.pointerUp(pnt.x, pnt.y);
    });
    this.on('pointerdown', e => {
      const pnt = this.toLocal(e.global);
      this.carry.pointerDown(pnt.x, pnt.y);
    });
    this.on('rightdown', () => this.carry.cancel());

    this.toast.zIndex = Z.toast;
    this.gameOverOverlay.zIndex = Z.overlay + 1;
    this.addChild(this.toast, this.gameOverOverlay);
  }

  /** e2e/debug: is a pending-choice UI on screen (shape floor OR a bespoke
   *  override like retaliation compose / card-face pick)? */
  get debugChoiceOpen(): boolean {
    return this.shapes.visible || this.choiceLayer.children.length > 0;
  }

  /** e2e/debug: is the SHARED shape-widget floor (not a bespoke override) up? */
  get debugShapeFloorOpen(): boolean {
    return this.shapes.visible;
  }

  /** MTG-style priority readout: mode label, pass-turn state, stop pips. */
  setControls(mode: 'full' | 'smart', passingTurn: boolean, stopsMine: Set<string>, stopsTheirs: Set<string>): void {
    this.modeControl.label.text = mode === 'smart' ? 'Auto: Smart' : 'Auto: Full';
    this.passTurnControl.label.text = passingTurn ? 'Passing…' : 'Pass turn';
    this.rail.setStops(stopsMine, stopsTheirs);
  }

  setInputEnabled(on: boolean): void {
    this.inputEnabled = on;
    if (!on) {
      this.staged = null;
      this.payPick = null;
      this.stagedPos = null;
      this.carry.cancel();
    }
  }

  /** Authoritative render: panels, rows, hand, stack, rail. */
  sync(): void {
    const { state, actions, perspective } = this.match;
    const opponent = perspective === P1 ? P2 : P1;
    this.rail.setActive(state.turnState.phaseId);

    for (const pid of [P1, P2]) {
      const panel = this.panels.get(pid)!;
      panel.position.y = pid === perspective ? 684 : 16;
      panel.setActiveTurn(state.turnState.activePlayerId === pid);
      // champion = the field card with a lineage (virtual placement in the panel)
      const champ = (state.fields.field[pid] || []).find(c => cardDefOf(c.entityId)?.lineage);
      const dmg = (champ?.counters as { damage?: number } | undefined)?.damage ?? 0;
      const life = champ ? (cardDefOf(champ.entityId) as { life?: number } | undefined)?.life ?? 0 : 0;
      panel.setValues([
        { text: champ ? `${champ.name}` : '(no champion)', bold: true, size: 15 },
        { text: champ ? `Life ${life - dmg}/${life}` : '', size: 18, bold: true, color: 0xff9a8a },
        { text: `Hand ${(state.fields.hand[pid] || []).length}   Deck ${(state.fields.main_deck[pid] || []).length}   Mat ${(state.fields.material_deck[pid] || []).length}`, size: 12 },
      ]);
      // the champion CARD renders in the panel (user: heroes in the player
      // box) — real card art, hover for the full preview
      const champLay = this.champLayers.get(pid);
      if (champLay) {
        champLay.removeChildren().forEach(ch => ch.destroy({ children: true }));
        if (champ) {
          const mini = gaFace(champ, 0.58);
          mini.position.set(190, 78);
          mini.eventMode = 'static';
          mini.cursor = 'pointer';
          if ((champ.counters as Record<string, unknown> | undefined)?.rested) {
            mini.rotation = 0.48; // rested champion: same tap pose as field units
            mini.tint = 0x8b8b8b;
          }
          // the champion is a live entity: clicking its panel card declares
          // attacks / activates, exactly like a field unit
          mini.on('pointertap', () => {
            if (!this.inputEnabled) return;
            const isTargetOfStage = this.staged?.byTarget.has(champ.id) ?? false;
            if (pid === this.match.perspective || isTargetOfStage) this.onCardTap(champ);
          });
          mini.on('pointerover', () => this.info.setCard(gaFace(champ, 2.6), {
            name: champ.name ?? champ.entityId,
            typeLine: 'champion',
            text: (cardDefOf(champ.entityId) as { text?: string } | undefined)?.text ?? '',
          }));
          if (this.staged?.byTarget.has(champ.id)) {
            const hl = new Graphics();
            hl.rect(-CARD_W / 2 - 3, -CARD_H / 2 - 3, CARD_W + 6, CARD_H + 6).stroke({ width: 4, color: 0xff8c2a });
            mini.addChild(hl); // legal target of the staged action
          } else if (pid === this.match.perspective && this.inputEnabled
              && !this.staged && !this.payPick && offersFor(this.match.actions, champ.id).length > 0) {
            const hl = new Graphics();
            hl.rect(-CARD_W / 2 - 3, -CARD_H / 2 - 3, CARD_W + 6, CARD_H + 6).stroke({ width: 4, color: 0x58e06a });
            mini.addChild(hl);
          }
          champLay.addChild(mini);
        }
      }

      // intent: the champion's resolved attack cards (its pending attack
      // power) render as minis inside the panel, under the values
      const intentLay = this.intentLayers.get(pid);
      if (intentLay) {
        intentLay.removeChildren().forEach(ch => ch.destroy({ children: true }));
        const intent = state.fields.intent[pid] || [];
        if (intent.length > 0) {
          const power = intent.reduce((sum, ic) => sum + ((cardDefOf(ic.entityId) as { power?: number } | undefined)?.power ?? 0), 0);
          const head = new Text({
            text: `Intent  +${power} power`,
            style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 12, fontWeight: 'bold', fill: 0xd8b44a }),
          });
          intentLay.addChild(head);
          intent.forEach((ic, i) => {
            const mini = gaFace(ic, 0.52);
            mini.position.set(28 + i * 56, 58);
            mini.eventMode = 'static';
            mini.on('pointerover', () => this.info.setCard(gaFace(ic, 2.6), {
              name: ic.name ?? ic.entityId,
              typeLine: 'attack — in intent',
              text: (cardDefOf(ic.entityId) as { text?: string } | undefined)?.text ?? '',
            }));
            intentLay.addChild(mini);
          });
        }
      }

      panel.setZones([
        { key: 'memory', label: 'Memory', count: (state.fields.memory[pid] || []).length, browsable: pid === perspective },
        { key: 'graveyard', label: 'GY', count: (state.fields.graveyard[pid] || []).length, browsable: true },
        { key: 'banish', label: 'Banish', count: (state.fields.banish[pid] || []).length, browsable: true },
        { key: 'lineage', label: 'Lineage', count: (state.fields.lineage[pid] || []).length, browsable: true },
      ]);
    }

    // rows: non-champion field units; hand row for the perspective seat.
    // Interaction: single offer = click-commit; multi-offer (targeted) =
    // click STAGES, legal targets outline orange-red, clicking one commits
    // (docs/interactions.md staging language on the offer list).
    this.cardLayer.removeChildren().forEach(c => c.destroy({ children: true }));
    this.faceById.clear();
    const freshIds = new Set<string>();
    const stagedTargets = this.staged?.byTarget ?? new Map<string, GameAction>();
    const outline = (face: Container, color: number, width = 3): void => {
      const hl = new Graphics();
      hl.rect(-CARD_W / 2 - 3, -CARD_H / 2 - 3, CARD_W + 6, CARD_H + 6).stroke({ width, color });
      face.addChild(hl);
    };
    const row = (cards: GACardInstance[], y: number, isHand: boolean): void => {
      const n = cards.length;
      cards.forEach((card, i) => {
        const face = gaFace(card, 1.1);
        // the card being paid for / staged stays where it was DROPPED on the
        // board (HS/MTG parity — it reads as "in play, pending")
        const held = (this.payPick && this.payPick.cardId === card.id)
          || (this.staged && this.staged.cardId === card.id);
        if (held && this.stagedPos) face.position.set(this.stagedPos.x, this.stagedPos.y);
        else face.position.set(GRID.playCenterX + (i - (n - 1) / 2) * 116, y);
        if (!isHand && (card.counters as Record<string, unknown> | undefined)?.rested) {
          // rested = MTG's tap look: partial turn + gray-out (faces are rebuilt
          // every sync, so a static pose here matches PermanentSprite's settled state)
          face.rotation = 0.48; // ≈27°
          face.tint = 0x8b8b8b;
        }
        face.eventMode = 'static';
        face.cursor = 'pointer';
        face.on('pointerover', () => this.info.setCard(gaFace(card, 2.6), {
          name: card.name ?? card.entityId,
          typeLine: String((cardDefOf(card.entityId) as { type?: string } | undefined)?.type ?? ''),
          text: (cardDefOf(card.entityId) as { text?: string } | undefined)?.text ?? '',
        }));
        face.on('pointertap', () => {
          if (this.carry.active) return; // the carry machine owns clicks mid-gesture
          this.onCardTap(card);
        });
        if (isHand && !this.payPick && !this.staged) {
          face.on('pointerdown', (e: FederatedPointerEvent) => {
            if (!this.inputEnabled || this.carry.active || this.payPick || this.staged) return;
            const pnt = this.toLocal(e.global);
            this.carry.beginMaybe(card, face, pnt.x, pnt.y);
          });
          face.on('pointerover', () => {
            if (this.carry.active || !this.inputEnabled) return;
            void animateProps(face, { y: y - 26 }, { duration: 90, ease: easings.quadOut });
            void animateProps(face.scale as unknown as Record<string, number>, { x: 1.32, y: 1.32 }, { duration: 90, ease: easings.quadOut });
          });
          face.on('pointerout', () => {
            if (this.carry.sprite === face) return;
            void animateProps(face, { y }, { duration: 140, ease: easings.quadOut });
            void animateProps(face.scale as unknown as Record<string, number>, { x: 1.1, y: 1.1 }, { duration: 140, ease: easings.quadOut });
          });
        }
        this.faceById.set(card.id, face);
        freshIds.add(card.id);
        if (!this.knownIds.has(card.id)) {
          // pop-in: summons/resolves/draws land with a beat instead of a snap
          face.scale.set(0.7 * 1.1);
          void animateProps(face.scale as unknown as Record<string, number>, { x: 1.1, y: 1.1 }, { duration: 200, ease: easings.backOut });
        }
        if (this.payPick) {
          const pick = this.payPick;
          const inHand = (state.fields.hand[perspective] || []).some(c => c.id === card.id);
          if (card.id === pick.cardId) outline(face, 0xff8c2a, 4);          // the card being paid for
          else if (pick.chosen.has(card.id)) outline(face, 0xff8c2a);       // chosen payment
          else if (inHand) outline(face, 0x58e06a);                          // selectable payment
        } else if (this.staged) {
          if (stagedTargets.has(card.id)) outline(face, 0xff8c2a, 4);      // legal target
          else if (this.staged.cardId === card.id) outline(face, 0xff8c2a); // the staged card
        } else if (this.inputEnabled && offersFor(actions, card.id).length > 0) {
          outline(face, 0x58e06a);
        }
        void isHand;
        this.cardLayer.addChild(face);
      });
    };
    // two rows per battlefield: ALLIES in the front row (toward the
    // opponent), regalia/other non-allies in the back row
    const nonChamp = (pid: string): GACardInstance[] =>
      (state.fields.field[pid] || []).filter(c => !cardDefOf(c.entityId)?.lineage);
    const split = (cards: GACardInstance[]): { allies: GACardInstance[]; rest: GACardInstance[] } => ({
      allies: cards.filter(c => cardDefOf(c.entityId)?.type === 'ally'),
      rest: cards.filter(c => cardDefOf(c.entityId)?.type !== 'ally'),
    });
    const oppSplit = split(nonChamp(opponent));
    const mySplit = split(nonChamp(perspective));
    row(oppSplit.rest, 195, false);      // opp back row (their edge side)
    row(oppSplit.allies, 345, false);    // opp front row (faces me)
    row(mySplit.allies, 500, false);     // my front row (faces them)
    row(mySplit.rest, 650, false);       // my back row
    row(state.fields.hand[perspective] || [], 960, true);
    this.knownIds = freshIds;

    // memory strips: FACE DOWN for everyone (owner-visible zone); hovering
    // your OWN memory cards reveals them in the previewer only
    const memRow = (pid: string, y: number): void => {
      const cards = state.fields.memory[pid] || [];
      cards.forEach((mc, i) => {
        const back = new Container();
        const bg = new Graphics();
        bg.rect(-29, -40, 58, 80).fill({ color: 0x1c2026 });
        bg.rect(-29, -40, 58, 80).stroke({ width: 1, color: FLAT.paneBorder });
        bg.moveTo(-18, -28).lineTo(18, 28).stroke({ width: 1, color: 0x33383f });
        bg.moveTo(18, -28).lineTo(-18, 28).stroke({ width: 1, color: 0x33383f });
        back.addChild(bg);
        back.position.set(GRID.playCenterX + (i - (cards.length - 1) / 2) * 68, y);
        const mine = pid === perspective && typeof mc.entityId === 'string' && mc.entityId !== '';
        if (mine) {
          back.eventMode = 'static';
          back.on('pointerover', () => this.info.setCard(gaFace(mc, 2.6), {
            name: mc.name ?? mc.entityId,
            typeLine: 'memory — face down',
            text: (cardDefOf(mc.entityId) as { text?: string } | undefined)?.text ?? '',
          }));
        }
        this.cardLayer.addChild(back);
      });
    };
    memRow(opponent, BANDS.oppMemory.y + 48);
    memRow(perspective, BANDS.myMemory.y + 56);

    // materialize offers: the offered material-deck cards appear as a gold
    // row in your battlefield band during the Materialize phase
    const matOffers = this.inputEnabled ? actions.filter(a => a.type === 'MATERIALIZE') : [];
    if (matOffers.length > 0) {
      const matCards = (state.fields.material_deck[perspective] || [])
        .filter(c => matOffers.some(o => (o.payload as { cardId?: string }).cardId === c.id));
      matCards.forEach((card, i) => {
        const face = gaFace(card, 1.1);
        face.position.set(GRID.playCenterX + (i - (matCards.length - 1) / 2) * 116, 505);
        face.eventMode = 'static';
        face.cursor = 'pointer';
        outline(face, 0xd8b44a);
        const tag = new Text({
          text: 'MATERIALIZE',
          style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 9, fontWeight: 'bold', fill: 0xd8b44a }),
        });
        tag.anchor.set(0.5);
        tag.position.set(0, -CARD_H / 2 - 12);
        face.addChild(tag);
        face.on('pointerover', () => this.info.setCard(gaFace(card, 2.6), {
          name: card.name ?? card.entityId,
          typeLine: String((cardDefOf(card.entityId) as { type?: string } | undefined)?.type ?? ''),
          text: (cardDefOf(card.entityId) as { text?: string } | undefined)?.text ?? '',
        }));
        face.on('pointertap', () => {
          const offer = matOffers.find(o => (o.payload as { cardId?: string }).cardId === card.id);
          if (offer) this.onIntent?.(offer);
        });
        this.cardLayer.addChild(face);
      });
    }

    // pending choice for the perspective seat: the SUBMIT_CHOICE offers
    // (shared enumerate × enumerateAnswers) render as labeled buttons
    this.syncChoiceButtons(state, actions);

    // effects stack window
    const stack = state.fields.stack || [];
    this.stackWin.visible = stack.length > 0;
    this.stackWin.setTitle(`Effects Stack (${stack.length}) — top resolves first`);
    this.stackWin.content.removeChildren().forEach(c => c.destroy({ children: true }));
    const gap = Math.min(62, stack.length > 1 ? 230 / (stack.length - 1) : 62);
    stack.forEach((obj, i) => {
      const sc = obj as GACardInstance;
      const f = gaFace(sc, 0.9);
      f.position.set(80 + i * gap, 118);
      f.eventMode = 'static';
      f.on('pointerover', () => {
        const key = sourceKeyOf(sc);
        this.info.setCard(gaFace(sc, 2.6), {
          name: key !== sc.entityId ? `Triggered ability — ${cardDefOf(key)?.name ?? key}` : sc.name ?? sc.entityId,
          typeLine: 'on the Effects Stack',
          text: (cardDefOf(key) as { text?: string } | undefined)?.text ?? '',
        });
      });
      this.stackWin.content.addChild(f);
    });

    const pass = passOffer(actions);
    this.passControl.setEnabled(pass !== undefined);
    this.passControl.label.text = stack.length > 0 ? `Resolve ×${stack.length}` : 'Pass';
  }

  /** Stage-space position for an entity: its face, or — for champions and
   *  player ids — the owning player panel (virtual placement). */
  private positionOf(id: string): { x: number; y: number } | null {
    const face = this.faceById.get(id);
    if (face) return { x: face.x, y: face.y };
    for (const pid of this.match.state.players) {
      const isChamp = (this.match.state.fields.field[pid] || []).some(c => c.id === id && cardDefOf(c.entityId)?.lineage);
      if (isChamp || id === pid) {
        const panel = this.panels.get(pid);
        if (panel) return { x: panel.x + 120, y: panel.position.y + 120 };
      }
    }
    return null;
  }

  /** HS/MTG-style combat beats for a step's DAMAGE_TARGET deltas: the source
   *  jabs toward its target (45%, 120px cap) with impact dust on arrival.
   *  Returns after the last beat so the pump can pace against it. */
  async playDamage(pairs: { sourceId: string; targetId: string }[]): Promise<void> {
    if (pairs.length === 0) return;
    pairs.forEach((p, i) => {
      const to = this.positionOf(p.targetId);
      const face = this.faceById.get(p.sourceId);
      if (!to) return;
      if (face) {
        const dx = to.x - face.x;
        const dy = to.y - face.y;
        const len = Math.hypot(dx, dy) || 1;
        const reach = Math.min(len * 0.45, 120);
        const ox = face.x;
        const oy = face.y;
        void wait(i * 110).then(async () => {
          if (face.destroyed) return;
          await animateProps(face, { x: ox + (dx / len) * reach, y: oy + (dy / len) * reach }, { duration: 130, ease: easings.quadIn });
          this.fx.impactDust(to.x, to.y);
          if (!face.destroyed) void animateProps(face, { x: ox, y: oy }, { duration: 200, ease: easings.quadOut });
        });
      } else {
        // champion source (lives in the panel): just land the hit
        void wait(i * 110).then(() => this.fx.impactDust(to.x, to.y));
      }
    });
    await wait(pairs.length * 110 + 340);
  }

  /** The activation click: drop the carried card on the board to play it. */
  private placeCarried(card: GACardInstance, x: number, y: number): void {
    const P = GRID.play;
    const inField = x > P.x - 20 && x < P.x + P.w + 20 && y > BANDS.oppField.y - 20 && y < BANDS.myMemory.y + BANDS.myMemory.h;
    if (!inField) {
      this.sync(); // off-board = cancel, card snaps home
      return;
    }
    const offers = offersFor(this.match.actions, card.id);
    if (offers.length === 0) {
      this.toast.show('No legal action for that card right now.');
      this.sync();
      return;
    }
    this.stagedPos = { x, y };
    const activate = offers.find(o => o.type === 'ACTIVATE');
    const cost = activate ? (((activate.payload as { payment?: string[] }).payment) ?? []).length : 0;
    if (activate && cost > 0) {
      this.payPick = { cardId: card.id, cost, chosen: new Set(), offers, dropX: x, dropY: y };
      this.sync();
      this.toast.show(`Reserve ${cost}: choose ${cost} hand card(s) to put into memory (re-click to cancel).`);
      return;
    }
    this.commitOrStage(card.id, offers);
  }

  /** Click behavior over the offer list (single = commit, multi = stage). */
  private onCardTap(card: GACardInstance): void {
    if (!this.inputEnabled) return;
    // reserve-payment picking: hand clicks toggle payment cards until the
    // cost is met, then the activation commits with YOUR chosen payment
    if (this.payPick) {
      const pick = this.payPick;
      if (card.id === pick.cardId) {
        this.payPick = null; // re-click the staged card = cancel
        this.sync();
        return;
      }
      const inHand = (this.match.state.fields.hand[this.match.perspective] || []).some(c => c.id === card.id);
      if (!inHand) {
        this.payPick = null;
        this.sync();
        return;
      }
      if (pick.chosen.has(card.id)) pick.chosen.delete(card.id);
      else if (pick.chosen.size < pick.cost) pick.chosen.add(card.id);
      if (pick.chosen.size === pick.cost) {
        const payment = [...pick.chosen];
        const withPayment = pick.offers.map(o => ({
          ...o,
          payload: { ...(o.payload ?? {}), payment },
        })) as GameAction[];
        this.payPick = null;
        this.commitOrStage(pick.cardId, withPayment);
        return;
      }
      this.sync();
      return;
    }
    // clicking a staged TARGET commits its offer; the staged card cancels
    if (this.staged) {
      const offer = this.staged.byTarget.get(card.id);
      if (offer) {
        this.staged = null;
        this.onIntent?.(offer);
        return;
      }
      if (this.staged.cardId === card.id) {
        const untargeted = this.staged.byTarget.get('');
        this.staged = null;
        if (untargeted) this.onIntent?.(untargeted); // optional-target: re-click casts bare
        else this.sync();
        return;
      }
      this.staged = null; // clicked elsewhere — cancel and fall through
    }
    // hand cards activate via the CARRY gesture (place them on the board —
    // HS/MTG parity); a bare tap only acts on FIELD cards
    const inHand = (this.match.state.fields.hand[this.match.perspective] || []).some(c => c.id === card.id);
    if (inHand) return; // pickup/placement is the drag machine's job
    const offers = offersFor(this.match.actions, card.id);
    if (offers.length === 0) {
      this.sync();
      return;
    }
    this.stagedPos = null; // field-card activations anchor to the card itself
    // multiple ACTION TYPES on one entity (attack vs activate vs …) use the
    // choose-one pattern; a single type flows straight into commit/staging
    const byType = new Map<string, GameAction[]>();
    for (const o of offers) byType.set(o.type, [...(byType.get(o.type) ?? []), o]);
    if (byType.size > 1) {
      this.openActionPicker(card, byType);
      return;
    }
    this.commitOrStage(card.id, offers);
  }

  /** Choose-one between an entity's distinct action types (Attack / Activate…). */
  private openActionPicker(card: GACardInstance, byType: Map<string, GameAction[]>): void {
    this.choiceLayer.removeChildren().forEach(c => c.destroy({ children: true }));
    const labels: Record<string, string> = {
      DECLARE_ATTACK: 'Attack',
      ACTIVATE_REGALIA: 'Activate ability',
      ACTIVATE: 'Activate',
      ACTIVATE_ENLIGHTEN: 'Enlighten: draw',
    };
    const entries = [...byType.entries()];
    const box = new Container();
    const w = 320;
    const h = 58 + entries.length * 40;
    const bg = new Graphics();
    bg.rect(0, 0, w, h).fill({ color: 0x1a1a1e, alpha: 0.97 });
    bg.rect(0, 0, w, h).stroke({ width: 1, color: FLAT.paneBorder });
    box.addChild(bg);
    const title = new Text({
      text: card.name ?? card.entityId,
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 14, fontWeight: 'bold', fill: FLAT.text }),
    });
    title.position.set(12, 10);
    box.addChild(title);
    entries.forEach(([type, typed], i) => {
      const b = flatButton(labels[type] ?? type, w - 32, 32);
      b.button.position.set(w / 2, 50 + i * 40);
      b.button.on('pointertap', () => {
        this.choiceLayer.removeChildren().forEach(c => c.destroy({ children: true }));
        this.commitOrStage(card.id, typed);
      });
      box.addChild(b.button);
    });
    // backdrop-dismiss (clicking elsewhere closes)
    const backdrop = new Graphics();
    backdrop.rect(-4000, -4000, 9000, 9000).fill({ color: 0x000000, alpha: 0.0001 });
    backdrop.eventMode = 'static';
    backdrop.on('pointerdown', e => {
      e.stopPropagation();
      this.choiceLayer.removeChildren().forEach(c => c.destroy({ children: true }));
    });
    box.addChildAt(backdrop, 0);
    box.position.set((STAGE_W - w) / 2, 380);
    this.choiceLayer.addChild(box);
  }

  /** Commit a single offer, or stage targets when the offers fan out. */
  private commitOrStage(cardId: string, offers: GameAction[]): void {
    if (offers.length === 1) {
      this.onIntent?.(offers[0]!);
      return;
    }
    const byTarget = new Map<string, GameAction>();
    for (const o of offers) byTarget.set(((o.payload as { target?: string }).target) ?? '', o);
    this.staged = { cardId, byTarget };
    this.sync();
    this.toast.show('Choose a target (click the staged card again to cancel).');
  }

  private syncChoiceButtons(state: GState, actions: GameAction[]): void {
    this.choiceLayer.removeChildren().forEach(c => c.destroy({ children: true }));
    this.shapes.clear();
    const choice = state.fields.pending_choices[0];
    const offers = actions.filter(a => a.type === 'SUBMIT_CHOICE');
    // NOTE: deliberately NOT gated on inputEnabled — a pending choice is a
    // forced stop, and gating it created a deadlock shape (choice pending
    // while input was dark = no way to answer; likely the post-combat stall).
    // offers.length === 0 also means "not this seat's choice" (the offers are
    // the chooser's SUBMIT_CHOICE actions), so we render nothing for it.
    if (!choice || offers.length === 0) {
      this.retalChoiceId = null;
      return;
    }

    // retaliation is COMPOSITIONAL: the offers are singles, the answer may be
    // any subset — render toggles + CONFIRM (compose-a-set pattern)
    const retalUnits: string[] = [];
    for (const o of offers) {
      const ans = (o.payload as { answer?: { retaliators?: string[] } }).answer;
      if (Array.isArray(ans?.retaliators) && ans.retaliators.length === 1) retalUnits.push(ans.retaliators[0]!);
    }
    const composable = retalUnits.length > 0;
    if (composable) {
      if (this.retalChoiceId !== choice.id) {
        this.retalChoiceId = choice.id;
        this.retalSel.clear();
      }
    } else {
      this.retalChoiceId = null;
    }

    // ID-SHAPED choices render as CARD FACES, not labeled buttons (user rule:
    // cards instead of names wherever possible). Decline arms stay buttons.
    const idOffers = offers
      .map(o => ({ offer: o, id: this.answerEntityId((o.payload as { answer?: unknown }).answer) }))
      .filter((x): x is { offer: GameAction; id: string } => x.id !== null && this.instanceOf(x.id) !== null);
    const declineOffers = offers.filter(o => {
      const a = ((o.payload as { answer?: unknown }).answer ?? {}) as Record<string, unknown>;
      return Object.keys(a).length === 0;
    });
    const asFaces = !composable && idOffers.length >= 2 && idOffers.length + declineOffers.length === offers.length;

    if (asFaces) {
      const box2 = new Container();
      const cardsW = Math.min(idOffers.length, 8) * 110 + 40;
      const w2 = Math.max(460, cardsW);
      const h2 = 240 + (declineOffers.length > 0 ? 46 : 0);
      const bg2 = new Graphics();
      bg2.rect(0, 0, w2, h2).fill({ color: 0x1a1a1e, alpha: 0.97 });
      bg2.rect(0, 0, w2, h2).stroke({ width: 1, color: FLAT.paneBorder });
      box2.addChild(bg2);
      const title2 = new Text({
        text: (choice as { name?: string }).name ?? 'Choose a card',
        style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 15, fontWeight: 'bold', fill: FLAT.text, wordWrap: true, wordWrapWidth: w2 - 24 }),
      });
      title2.position.set(12, 10);
      box2.addChild(title2);
      idOffers.slice(0, 8).forEach((x, i) => {
        const inst = this.instanceOf(x.id)!;
        const face = gaFace(inst, 1.05);
        face.position.set(w2 / 2 + (i - (Math.min(idOffers.length, 8) - 1) / 2) * 110, 118);
        face.eventMode = 'static';
        face.cursor = 'pointer';
        face.on('pointerover', () => this.info.setCard(gaFace(inst, 2.6), {
          name: inst.name ?? inst.entityId,
          typeLine: String((cardDefOf(inst.entityId) as { type?: string } | undefined)?.type ?? ''),
          text: (cardDefOf(inst.entityId) as { text?: string } | undefined)?.text ?? '',
        }));
        face.on('pointertap', () => this.onIntent?.(x.offer));
        box2.addChild(face);
      });
      if (declineOffers.length > 0) {
        const d = flatButton('Decline / skip', 220, 32);
        d.button.position.set(w2 / 2, h2 - 24);
        d.button.on('pointertap', () => this.onIntent?.(declineOffers[0]!));
        box2.addChild(d.button);
      }
      box2.position.set((STAGE_W - w2) / 2, 200);
      this.choiceLayer.addChild(box2);
      return;
    }

    // ─── FLOOR: shared shape-widget layer ─────────────────────────────────────
    // Everything not caught by a bespoke override above (retaliation compose,
    // card-face pick) drops to the shape-widget layer, keyed by the template's
    // declared answerShape, with the generic enumerated-offers list as the
    // guaranteed floor. This replaces the old capped (10-offer) labeled-button
    // list whose JSON.stringify fallback both dumped raw answers AND could
    // soft-lock a combinatorial choice whose real answer sat past the cap.
    if (!composable) {
      const shape = shapeForChoice(choice.entityId, cardDefOf);
      this.shapes.render(shape, this.shapeHost(choice, offers));
      return;
    }

    // BESPOKE OVERRIDE #2: retaliation is compositional (offers are singles,
    // the answer is any subset) — toggles + CONFIRM (compose-a-set pattern).
    const rows = retalUnits.length + 2;
    const box = new Container();
    const w = 460;
    const h = 70 + rows * 40;
    const bg = new Graphics();
    bg.rect(0, 0, w, h).fill({ color: 0x1a1a1e, alpha: 0.97 });
    bg.rect(0, 0, w, h).stroke({ width: 1, color: FLAT.paneBorder });
    box.addChild(bg);
    const title = new Text({
      text: (choice as { name?: string }).name ?? 'Choose',
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 15, fontWeight: 'bold', fill: FLAT.text, wordWrap: true, wordWrapWidth: w - 24 }),
    });
    title.position.set(12, 12);
    box.addChild(title);

    const choiceId = (offers[0]!.payload as { choiceId: string }).choiceId;
    retalUnits.forEach((unitId, i) => {
      const on = this.retalSel.has(unitId);
      const b = flatButton(`${on ? '✓  ' : ''}${this.answerLabel({ retaliators: [unitId] }).replace('Retaliate with ', '')}`, w - 32, 32);
      if (on) b.label.style.fill = 0xff8c2a;
      b.button.position.set(w / 2, 62 + i * 40);
      b.button.on('pointertap', () => {
        if (this.retalSel.has(unitId)) this.retalSel.delete(unitId);
        else this.retalSel.add(unitId);
        this.sync();
      });
      box.addChild(b.button);
    });
    const confirm = flatButton(this.retalSel.size === 0 ? 'No retaliation' : `Retaliate with ${this.retalSel.size}`, w - 32, 32);
    confirm.label.style.fill = 0x9ef29b;
    confirm.button.position.set(w / 2, 62 + retalUnits.length * 40 + 8);
    confirm.button.on('pointertap', () => {
      this.retalChoiceId = null;
      this.onIntent?.({
        type: 'SUBMIT_CHOICE',
        payload: { choiceId, answer: { retaliators: [...this.retalSel] } },
      });
    });
    box.addChild(confirm.button);
    box.position.set((STAGE_W - w) / 2, 200);
    this.choiceLayer.addChild(box);
  }

  /** Build the ShapeHost the shared widget layer needs: id-face resolution +
   *  submit/probe wired to the controller, offers projected to answer objects. */
  private shapeHost(choice: GACardInstance, offerActions: GameAction[]): ShapeHost {
    const answers: Answer[] = offerActions.map(o => ((o.payload as { answer?: Answer }).answer ?? {}));
    return {
      choice: {
        id: choice.id,
        name: (choice as { name?: string }).name ?? choice.entityId,
        counters: (choice.counters ?? {}) as Record<string, unknown>,
      },
      offers: answers,
      submit: answer => this.onIntent?.({ type: 'SUBMIT_CHOICE', payload: { choiceId: choice.id, answer } }),
      probe: answer => this.onProbe?.({ type: 'SUBMIT_CHOICE', payload: { choiceId: choice.id, answer } }) ?? null,
      toast: m => this.toast.show(m),
      face: (id, scale) => { const inst = this.instanceOf(id); return inst ? gaFace(inst, scale) : null; },
      labelForId: id => this.instanceOf(id)?.name ?? cardDefOf(id)?.name ?? id,
    };
  }

  /** Find a visible instance by id across every zone of every player. */
  private instanceOf(id: string): GACardInstance | null {
    const f = this.match.state.fields as unknown as Record<string, Record<string, GACardInstance[]>>;
    for (const zone of Object.values(f)) {
      if (Array.isArray(zone)) {
        const hit = (zone as GACardInstance[]).find(c => c.id === id);
        if (hit) return hit;
        continue;
      }
      for (const part of Object.values(zone ?? {})) {
        const hit = (part || []).find(c => c.id === id);
        if (hit) return hit;
      }
    }
    return null;
  }

  /** The single entity id an answer references, if it's an id-shaped answer. */
  private answerEntityId(answer: unknown): string | null {
    const a = (answer ?? {}) as Record<string, unknown>;
    for (const key of ['cardId', 'target', 'allyId', 'unitId', 'weaponId']) {
      if (typeof a[key] === 'string' && Object.keys(a).length <= 2) return a[key] as string;
    }
    return null;
  }

  /** Human-readable label for an enumerated choice answer (never raw JSON —
   *  id-shaped answers resolve to the card's name). */
  private answerLabel(answer: unknown): string {
    const a = (answer ?? {}) as Record<string, unknown>;
    const nameOf = (id: string): string => this.instanceOf(id)?.name ?? cardDefOf(id)?.name ?? id;
    if (a.redirect === false) return 'Decline (attack proceeds)';
    if (a.redirect === true && typeof a.allyId === 'string') return `Redirect to ${nameOf(a.allyId)}`;
    if (Array.isArray(a.retaliators)) {
      return a.retaliators.length === 0 ? 'No retaliation'
        : `Retaliate with ${(a.retaliators as string[]).map(nameOf).join(', ')}`;
    }
    if (Object.keys(a).length === 0) return 'Decline / skip';
    const id = this.answerEntityId(answer);
    if (id) return nameOf(id);
    if (typeof a.amount === 'number') return `${a.amount}`;
    if (Array.isArray(a.order)) return `Keep this order (${a.order.length})`;
    return JSON.stringify(a);
  }

  private openZone(pid: string, zone: 'memory' | 'graveyard' | 'banish' | 'lineage'): void {
    const cards = (this.match.state.fields[zone][pid] || []) as GACardInstance[];
    const faces = cards.map(c => gaFace(c, 1.9));
    this.browser.show(`${pid === this.match.perspective ? 'Your' : `${pid}'s`} ${zone}`, faces, { cardW: 190, cardH: 260 });
  }
}
