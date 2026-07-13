// ─── The MTG table: hotseat test surface ─────────────────────────────────────
// Renders the acting seat's view and drives every interaction from the host's
// availableActions list: hand clicks play lands / open cast pickers, permanent
// clicks tap or activate, combat is toggle-and-confirm. Click-first controls
// (this is the protocol/adapter test bench, not the polished skin): click to
// arm, aim with the arrow, click to commit; Esc or right-click cancels.

import { Application, Container, FederatedPointerEvent, Graphics, Sprite, Text, TextStyle, Ticker } from 'pixi.js';
import { COLORS, FLAT, FONT_BODY, FONT_DISPLAY, FONT_NUMBER, LAYOUT, STAGE_H, STAGE_W, Z } from '../../theme';
import { glowTexture } from '../../core/draw';
import { LogPane, flatButton } from '../../runtime/panes';
import { animateProps, easings, killTweensOf } from '../../core/tween';
import { FxLayer } from '../../core/fx';
import { TargetingArrow } from '../../runtime/arrow';
import { ConsentPrompt, GameOverOverlay, Toast } from '../../runtime/widgets';
import { RailConfirm } from '../../runtime/railConfirm';
import { TargetStage } from '../../runtime/interaction';
import { CarryMachine } from '../../runtime/carry';
import { GRID , BF_ROWS } from '../../ui/v2/grid';
import { PhaseRail } from '../../ui/v2/phaseRail';
import { ZoneBrowser } from '../../ui/v2/zoneBrowser';
import { bumpModalCardScale } from '../../ui/v2/uiPrefs';
import { InfoColumn } from '../../ui/v2/infoColumn';
import { FloatingWindow } from '../../ui/v2/floatWindow';
import { leaveToMainMenu } from '../../net/connection';
import { MtgCardSprite, PermanentSprite, MTG_CARD_H, MTG_CARD_W, PERM_H, PERM_W } from './cardSprite';
import { mtgArt } from './art';
import type { GameAction, MState, MtgCardInstance } from './engine';
import {
  P1, P2,
  abilitiesFor, altPlaysFor, attackerCandidates, attackerChoiceId, behaviorOf, blockPairs, blockerChoiceId,
  artKeyFor, cardDefOf, castsFor, findVisibleInstance, groupCasts, playOffersIn, pseudoPresentation,
  landPlayFor, landPlaysFor, passOffer, tapsFor, type CastGroup,
  ninjutsuFrom, ninjutsuReturnIds, turnFaceUpFor, preparedCastsFor, channelManaOffer,
  fallbackLabel, fallbackSubjectId,
  calculatePower, calculateToughness, isCreatureNow, effectsOn, type EffectOnCard,
} from './engine';
import type { MtgCardDef } from './engine';
import { MTG_GESTURE_CLAIMS, claimedTypes, unclaimedOffers, type GestureClaim } from './claims';
import type { LayerInfo } from '../../ui/v2/infoColumn';
import { commitFrame } from '../../core/commitFrame';

interface MatchView {
  readonly state: MState;
  readonly actions: GameAction[];
  readonly perspective: string;
  /** Legality oracle — rejection reason or null. The cast dialog composes
   *  payloads the engine doesn't enumerate (X values, payment plans) and
   *  probes them instead of re-deriving cost rules. */
  probe(action: GameAction): string | null;
}

const PHASES = ['untap', 'upkeep', 'draw', 'main1', 'combat_start', 'combat_attackers', 'combat_blockers', 'combat_damage_first', 'combat_damage', 'combat_end', 'main2', 'end', 'cleanup'];

// rows live inside the grid's two battlefield bands (see ui/v2/grid.ts)
// three grid lines per battlefield band (bands are 16..416 / 436..836);
// creatures wrap onto the middle line instead of compressing their pitch
// Three semantic rows per battlefield band. Reading from each player's HAND
// toward the centre line: lands (nearest their hand) → non-creature/non-land
// permanents (middle) → creatures (nearest the OPPONENT, i.e. the centre). So
// both players' creatures face off across the middle, lands sit at the outer
// edges. A permanent that becomes a creature (crewed Vehicle, animated land) is
// re-categorised each sync and slides up into the creature row.
// Battlefield rows are DERIVED from the v2 grid's field bands (batch 9 B —
// see ui/v2/grid.ts BF_ROWS): rows and bands diverged twice when they lived
// apart; the bands are now the single source and the rows follow them.
const ROW_V2 = BF_ROWS;

// ─── Hand + row pitch: DERIVED from card geometry (batch 10 A) ───────────────
// Hand cards are 150×210 sprites; the scale that fits the hand band with an
// 8px inset top and bottom is (band − 16) / 210, and the resting row sits at
// the band's exact center — the old hardcoded y (960) predated the batch 9
// band resize and left card tops poking into the battlefield.
const HAND_SCALE = (GRID.play.hand.h - 16) / MTG_CARD_H;      // ≈ 0.743
const HAND_Y = GRID.play.hand.y + GRID.play.hand.h / 2;        // band center
// A TAPPED permanent rotates 90°: its bounding box is PERM_H (118) wide. The
// default row pitch fits every card in the row FULLY TAPPED with 6px of air —
// zero overlap up to ⌊rowWidth/PERM_UNIT⌋ cards; beyond that placeLine's fan
// compression takes over deliberately (a crowded row reads as a fan).
const PERM_UNIT = PERM_H + 6;
/** Horizontal inset battlefield rows keep from the band edge. */
const ROW_INSET = 40;

// Canonical click-stage-confirm (docs/interactions.md): target clicks STAGE;
// the ConfirmBar is the only commit for casts/abilities. Combat composition
// keeps its dedicated confirm button (same pattern, multi-select).
// The pick-up/place half lives in the shared CarryMachine.
type Mode =
  | { kind: 'none' }
  | { kind: 'target'; offers: Map<string, GameAction>; stage: TargetStage; untargeted?: GameAction; fromX: number; fromY: number; castCardId?: string }
  | { kind: 'block'; blockerId: string }
  /** A CHOICE is picking a live battlefield entity (select-from-live-zone —
   *  docs/interactions.md pattern 4a, wired via the choice overlay). */
  | { kind: 'choicePick'; ids: Set<string>; onPick: (id: string) => void; onCancel: () => void }
  /** FULL-CONTROL manual mana (dogfood #5): a cast is staged and awaiting an
   *  explicit CAST after the player taps their own sources for mana. Holds the
   *  fully-composed CAST_SPELL action; battlefield taps float mana meanwhile. */
  | { kind: 'payMana'; action: GameAction; cardId?: string };

export class MtgTable extends Container {
  readonly fx: FxLayer;
  readonly arrow: TargetingArrow;
  readonly toast = new Toast();
  readonly gameOverOverlay = new GameOverOverlay();
  /** Networked takeback consent prompt (opponent's ACCEPT/REFUSE). */
  readonly consentPrompt = new ConsentPrompt();
  onIntent?: (action: GameAction) => void;

  private match: MatchView;
  private app: Application;
  /** Registered gesture claims (injectable — see claims.ts). Every action type
   *  NOT in `claimedSet` is UNCLAIMED and routes to the generic fallback layer
   *  (`syncFallback`) instead of a bespoke gesture. */
  private claims: GestureClaim[];
  private claimedSet: Set<string>;
  /** Unclaimed offers grouped by the entity they name ('' = player-level, no
   *  card to badge). Rebuilt each sync; drives the fallback panel + badges. */
  private fallbackBySubject = new Map<string, GameAction[]>();
  private fallbackPanel = new Container();
  private channelButton!: Container;
  private channelLabel!: Text;
  private L = { row: ROW_V2, rowCenterX: GRID.playCenterX, handY: HAND_Y, panelX: 268, panelMineY: 850, panelTheirsY: 120 };
  private carry = new CarryMachine<MtgCardInstance, MtgCardSprite>({
    onPickup: sprite => {
      this.hideInspector();
      this.unqueueInspect();
      // the carried card must be pointer-TRANSPARENT or placement clicks land
      // on the card itself (hard-won HS lesson)
      sprite.eventMode = 'none';
      sprite.zIndex = 999;
      sprite.scale.set(0.6);
    },
    canPlace: (x, y) => this.inBattlefieldZone(x, y),
    place: (card, _sprite, x, y) => {
      this.sync(); // restore the hand fan; the cast flow re-dresses from here
      if (this.inBattlefieldZone(x, y)) this.activateHandCard(card, x, y);
    },
    cancel: () => this.sync(),
  });
  private v2Rail: PhaseRail | null = null;
  private v2Info: InfoColumn | null = null;
  /** Fired when the session bar (InfoColumn) exists — the CONTROLLER re-mounts
   *  it ABOVE the modal overlays so session meta-controls (REQUEST TAKEBACK,
   *  LEAVE GAME) stay reachable while a choice dialog covers the board
   *  (dogfood batch 3: takebacks were unrequestable mid-choice, locking
   *  consecutive choice-heavy turns out of the feature entirely). */
  sessionLayerReady?: (layer: Container) => void;
  /** The session bar container, if built (v2Info is constructor-created, so
   *  callers assigning `sessionLayerReady` after construction read this). */
  get sessionLayer(): Container | null {
    return this.v2Info;
  }
  private v2Browser: ZoneBrowser | null = null;
  private v2StackWin: FloatingWindow | null = null;
  private combatCancelButton: Container | null = null;
  private world = new Container();
  private permLayer = new Container();
  private combatLines = new Graphics();
  private handLayer = new Container();
  private stackLayer = new Container();
  private hudLayer = new Container();
  private pickerLayer = new Container();

  private permSprites = new Map<string, PermanentSprite>();
  // Each host permanent's TARGET position this sync (where placeLine is animating
  // it to), so attachments follow the host's destination — not its stale
  // mid-animation position, which left equipment behind when the row re-laid out.
  private permTargets = new Map<string, { x: number; y: number }>();
  private handSprites: MtgCardSprite[] = [];
  private stackSprites: MtgCardSprite[] = [];
  private playerPanels = new Map<string, Container>();
  private panelGlows = new Map<string, Sprite>();
  private passButton: Container;
  private passLabel: Text;
  private confirmButton: Container;
  private confirmLabel: Text;
  /** CONFIRM-green background/border wash behind confirmLabel — only shown
   *  when the combat commit is a real CONFIRM (staged > 0); a DECLINE ("No
   *  attacks"/"No blocks", staged === 0) shows the plain button with a bright
   *  red label instead, per the confirm/cancel/decline color language. */
  private confirmAccent!: Graphics;
  private perspectiveChip: Text;

  private mode: Mode = { kind: 'none' };
  // CONFIRM/CANCEL replace Pass/Pass-turn in the rail while a target is staged
  private confirmBar = new RailConfirm(76, 500, 540);
  private targetBarOpen = false;
  private inspector: Container | null = null;
  private inspectTimer: ReturnType<typeof setTimeout> | null = null;
  private modeButton!: Container;
  private modeLabel!: Text;
  private passTurnButton!: Container;
  private passTurnLabel!: Text;
  logPane!: LogPane;
  onCycleMode?: () => void;
  onPassTurn?: () => void;
  onToggleStop?: (phase: string, side: 'mine' | 'theirs') => void;
  /** [ / ] changed the modal card-size pref — let the controller re-lay any open
   *  choice overlay (the table already re-flows its own zone browser). */
  onModalSizeChanged?: () => void;
  private selectedAttackers = new Set<string>();
  private attackerTargets = new Map<string, string>(); // attackerId → planeswalker id (absent ⇒ attacks the defending player)
  // The "aim all" bulk objective (item C redesign, was the ONLY way to aim —
  // dogfood #9): null ⇒ the defending player, else an opposing planeswalker
  // id, applied to every newly-staged attacker AND to a click of the bulk
  // "Aim all → …" button. Each attacker's OWN target chip (attackerTargets,
  // driven by cycleAttackerTarget) is now the primary per-attacker mechanism
  // and can diverge from this. Only meaningful while an opposing planeswalker
  // exists; reset when combat_attackers ends.
  private attackObjective: string | null = null;
  private objectiveButton!: Container;
  private objectiveLabel!: Text;
  private stagedBlocks = new Map<string, string>(); // blockerId → attackerId
  private inputEnabled = true;
  private fullControl = false; // mirror of the priority mode; drives manual pay-mana (#5)
  /** Manual mana payment engaged (batch 6 C): full control ALWAYS pays
   *  manually (no autocast there — user decision), and smart mode pays
   *  manually when the separate SMART-CAST toggle is off. */
  private manualCast = false;
  private payButton!: Container;
  private payLabel!: Text;
  /** Flip the smart-cast (auto-pay) toggle — batch 6 C's second dial. */
  onToggleSmartCast?: () => void;
  private keyHandler = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { this.cancelMode(); return; }
    // Modal card-size setting (dogfood #8): [ / ] shrink / grow the card faces
    // shown in the dim-backdrop modals (zone browser, choice overlays). Persisted;
    // applies to the next modal opened (and immediately re-flows an open browser).
    if (e.key === '[' || e.key === ']') {
      const pct = Math.round(bumpModalCardScale(e.key === ']' ? 0.15 : -0.15) * 100);
      this.toast.show(`Modal card size: ${pct}%`);
      this.v2Browser?.reflow();
      this.onModalSizeChanged?.(); // re-lay an open choice overlay too
    }
  };

  constructor(app: Application, match: MatchView, claims: GestureClaim[] = MTG_GESTURE_CLAIMS) {
    super();
    this.match = match;
    this.app = app;
    this.claims = claims;
    this.claimedSet = claimedTypes(claims);
    this.sortableChildren = true;

    this.buildBackground();
    this.world.zIndex = Z.board;
    this.addChild(this.world);
    this.world.addChild(this.permLayer, this.stackLayer);
    // Block-pairing lines render above permanents, below FX. Redrawn every
    // tick from LIVE sprite positions so they track move animations.
    this.combatLines.zIndex = Z.fx - 1;
    this.addChild(this.combatLines);
    this.app.ticker.add(this.redrawCombatLines, this);

    this.fx = new FxLayer(this.world);
    this.fx.zIndex = Z.fx;
    this.addChild(this.fx);

    this.hudLayer.zIndex = Z.hud;
    this.handLayer.zIndex = Z.hand;
    // ABOVE the floating stack window (Z.overlay - 1): a modal picker's dim
    // must cover every pane, or the window eats clicks meant for options
    this.pickerLayer.zIndex = Z.overlay;
    this.addChild(this.hudLayer, this.handLayer, this.pickerLayer);

    this.arrow = new TargetingArrow(app.ticker);
    // above the floating windows (stack) and overlays — an aim line must
    // never hide behind chrome (user: arrow vanished behind the stack window)
    this.arrow.zIndex = Z.overlay + 1;
    this.addChild(this.arrow);

    // player panels + phase strip + buttons
    for (const pid of [P1, P2]) this.buildPlayerPanel(pid);
    ({ button: this.passButton, label: this.passLabel } = this.buildButton(76, 500, 108));
    // combat confirm shares the pass slot (visibility is mutually exclusive)
    ({ button: this.confirmButton, label: this.confirmLabel } = this.buildButton(76, 500, 108));
    // CONFIRM-green wash (item C): inserted BELOW the label (index 1, above the
    // base bg at index 0) so text stays legible. Toggled in syncButtons.
    this.confirmAccent = new Graphics()
      .rect(-54, -16, 108, 32).fill({ color: COLORS.confirmGreenBg, alpha: 0.9 })
      .rect(-54, -16, 108, 32).stroke({ width: 2, color: COLORS.confirmGreenBorder });
    this.confirmAccent.visible = false;
    this.confirmButton.addChildAt(this.confirmAccent, 1);
    // SETTINGS cluster (batch 7 B): smart-pass and auto-pay are DIALS, not
    // game actions — they live bottom-aligned in their own cluster, visually
    // apart from the action verbs (pass/confirm/pass-turn) above. UI language:
    // controls = verbs (do a thing now); settings = dials (change behavior).
    ({ button: this.modeButton, label: this.modeLabel } = this.buildButton(76, STAGE_H - 76, 108));
    this.modeButton.on('pointertap', () => this.onCycleMode?.());
    // SMART CAST is its own dial (batch 6 C): auto-pay when casting vs float
    // mana yourself. Distinct from smart PRIORITY (the pass automation above).
    ({ button: this.payButton, label: this.payLabel } = this.buildButton(76, STAGE_H - 36, 108));
    this.payButton.on('pointertap', () => this.onToggleSmartCast?.());
    ({ button: this.passTurnButton, label: this.passTurnLabel } = this.buildButton(76, 540, 108));
    {
      const cancel = this.buildButton(76, 540, 108);
      this.combatCancelButton = cancel.button;
      cancel.label.text = 'Cancel';
      cancel.button.visible = false;
      cancel.button.on('pointertap', () => {
        this.selectedAttackers.clear();
        this.attackerTargets.clear();
        this.attackObjective = null;
        this.stagedBlocks.clear();
        this.sync();
      });
    }
    // "Aim all" bulk toggle (item C redesign; was dogfood #9's ATTACK-OBJECTIVE,
    // the sole targeting control). Shown only in combat_attackers when the
    // defender has a planeswalker. One click cycles the objective for ALL
    // staged attackers (Player → PW1 → PW2 → Player) — a convenience; each
    // attacker's own target chip (see dressPermanent) is the primary,
    // independent per-attacker control. Sits above the confirm/pass slot.
    ({ button: this.objectiveButton, label: this.objectiveLabel } = this.buildButton(76, 460, 108));
    this.objectiveButton.visible = false;
    this.objectiveButton.on('pointertap', () => this.cycleAttackObjective());
    // Per-attacker chip taps, TABLE-level fallback (batch 12, third sighting
    // of "the pips aren't clickable"): after the first aim re-dress, the pill
    // strip above a staged attacker stops resolving to the chip's subtree in
    // Pixi's hit walk (the tap lands on the TABLE itself — reproduced by the
    // mtg-attack-chip e2e's boundary probes). The chip's own handlers stay
    // (and stopPropagation when they win), so this fires exactly when the
    // subtree route failed: a direct-on-table tap inside a visible pill's
    // bounds cycles that attacker's objective.
    this.eventMode = 'static';
    this.on('pointertap', (e: FederatedPointerEvent) => {
      if (e.target !== this) return; // bubbled from a real child — already handled
      if (!this.inputEnabled || this.match.state.turnState.phaseId !== 'combat_attackers') return;
      for (const id of this.selectedAttackers) {
        const b = this.permSprites.get(id)?.targetChipBounds();
        if (!b) continue;
        if (e.global.x >= b.x - 6 && e.global.x <= b.x + b.width + 6
          && e.global.y >= b.y - 6 && e.global.y <= b.y + b.height + 6) {
          this.cycleAttackerTarget(id);
          return;
        }
      }
    });
    this.passTurnButton.on('pointertap', () => this.onPassTurn?.());
    this.passButton.on('pointertap', () => {
      const pass = passOffer(this.match.actions);
      if (pass) this.onIntent?.(pass);
    });
    this.confirmButton.on('pointertap', () => this.confirmCombat());

    // CHANNEL_MANA has no source permanent to click (a player-level mana
    // ability), so it gets a dedicated button above the pass slot, live whenever
    // the host offers it. Repeatable: clicking submits and leaves the button up
    // (a re-render reflects the new life / floating C, or hides it at 0 life).
    ({ button: this.channelButton, label: this.channelLabel } = this.buildButton(76, 420, 108));
    this.channelLabel.text = 'Channel: 1 life → C';
    this.channelButton.visible = false;
    this.channelButton.on('pointertap', () => {
      const offer = channelManaOffer(this.match.actions);
      if (offer && this.claimed('CHANNEL_MANA')) this.onIntent?.(offer);
    });

    // Generic fallback affordances (unclaimed offers) — a modest vertical list
    // of labeled buttons in the player column, rebuilt each sync. Empty (and
    // invisible) in normal play, where every offer type is claimed by a gesture.
    this.fallbackPanel.zIndex = Z.hud;
    this.hudLayer.addChild(this.fallbackPanel);

    this.perspectiveChip = new Text({
      text: '',
      style: new TextStyle({ fontFamily: FONT_DISPLAY, fontSize: 14, fontWeight: 'bold', fill: COLORS.goldBright }),
    });
    // above the battlefield, clear of the pane column (Cockatrice pivot)
    this.perspectiveChip.anchor.set(1, 0);
    this.perspectiveChip.position.set(1480, 8);
    this.hudLayer.addChild(this.perspectiveChip);

    this.toast.zIndex = Z.toast;
    this.gameOverOverlay.zIndex = Z.overlay + 1;
    this.consentPrompt.zIndex = Z.overlay + 3;
    this.addChild(this.toast, this.gameOverOverlay, this.consentPrompt);

    // staged-cast commit bar (below the battlefield, above the hand)
    this.confirmBar.zIndex = Z.overlay;
    this.confirmBar.onConfirm = () => {
      if (this.mode.kind === 'payMana') this.commitPayMana();
      else this.confirmTarget();
    };
    this.confirmBar.onCancel = () => this.cancelMode();
    this.confirmBar.onVisible = (v: boolean) => {
      this.targetBarOpen = v;
      // the pair occupies the pass slots — swap the pass buttons out/in
      this.passButton.visible = !v && this.passButton.visible;
      this.passTurnButton.visible = !v;
      if (!v) this.syncButtons(this.match.state, this.match.actions);
    };
    this.addChild(this.confirmBar);

    this.eventMode = 'static';
    this.hitArea = { contains: () => true };
    this.on('pointermove', e => {
      const p = this.toLocal(e.global);
      if (this.carry.pointerMove(p.x, p.y)) return;
      if (this.mode.kind === 'target') {
        if (!this.mode.stage.stagedOne) this.arrow.aim(p.x, p.y); // free-aim until staged
        return;
      }
      if (this.mode.kind === 'block') this.arrow.aim(p.x, p.y);
    });
    this.on('pointerdown', e => {
      const p = this.toLocal(e.global);
      this.carry.pointerDown(p.x, p.y); // sticky-carry placement click
    });
    const carryUp = (e: FederatedPointerEvent): void => {
      const p = this.toLocal(e.global);
      this.carry.pointerUp(p.x, p.y);
    };
    this.on('pointerup', carryUp);
    this.on('pointerupoutside', carryUp);
    this.on('pointertap', e => this.onGlobalTap(e));
    this.on('rightdown', () => this.cancelMode());
    window.addEventListener('keydown', this.keyHandler);
  }

  override destroy(options?: Parameters<Container['destroy']>[0]): void {
    window.removeEventListener('keydown', this.keyHandler);
    this.app.ticker.remove(this.redrawCombatLines, this); // every ticker.add needs its remove
    super.destroy(options);
  }

  /** Is `type` claimed by a registered gesture? Unclaimed types are handled by
   *  the fallback layer instead of their bespoke gesture (so a stripped claims
   *  set — the fallback-exercise test — drops that gesture to the fallback). */
  private claimed(type: string): boolean {
    return this.claimedSet.has(type);
  }

  /** Who-blocks-whom, visibly: a frost line per STAGED block (defender is
   *  composing), a red line per COMMITTED block (counters.blocking) — both
   *  ends of every pairing readable at a glance. Ticker-driven so lines track
   *  sprite move animations. */
  private redrawCombatLines(): void {
    const g = this.combatLines;
    g.clear();
    const line = (fromId: string, toId: string, color: number, alpha: number): void => {
      const a = this.permSprites.get(fromId);
      const b = this.permSprites.get(toId);
      if (!a || !b || a.destroyed || b.destroyed) return;
      g.moveTo(a.x, a.y - 10).lineTo(b.x, b.y + 14).stroke({ width: 3.5, color, alpha });
      g.circle(a.x, a.y - 10, 5).fill({ color, alpha });
      // arrowhead at the attacker end
      const ang = Math.atan2(b.y + 14 - (a.y - 10), b.x - a.x);
      g.poly([
        b.x, b.y + 14,
        b.x - 14 * Math.cos(ang - 0.4), b.y + 14 - 14 * Math.sin(ang - 0.4),
        b.x - 14 * Math.cos(ang + 0.4), b.y + 14 - 14 * Math.sin(ang + 0.4),
      ]).fill({ color, alpha });
    };
    for (const [blockerId, attackerId] of this.stagedBlocks) {
      line(blockerId, attackerId, COLORS.frost, 0.9);
    }
    // Staged planeswalker attacks: a line from the attacker to the targeted
    // planeswalker (attackers aimed at the player need none — the outline says so).
    for (const [attackerId, pwId] of this.attackerTargets) {
      if (this.selectedAttackers.has(attackerId)) line(attackerId, pwId, COLORS.bad, 0.85);
    }
    // committed blocks live on the permanents themselves
    const state = this.match.state;
    for (const pid of [P1, P2]) {
      for (const perm of state.fields.battlefield[pid] || []) {
        const blocking = perm.counters?.blocking;
        if (typeof blocking === 'string' && blocking !== '' && !this.stagedBlocks.has(perm.id)) {
          line(perm.id, blocking, COLORS.bad, 0.6);
        }
        // DECLARED attack objectives (batch 13): an attacker aimed at a
        // planeswalker/battle draws its line for BOTH seats until combat
        // ends — the aim is public information (CR 508.2), and the defender
        // could not see it at all before this.
        const aim = perm.counters?.attackTarget;
        if (perm.counters?.attacking === true && typeof aim === 'string' && aim !== ''
            && !this.attackerTargets.has(perm.id)) {
          line(perm.id, aim, COLORS.bad, 0.7);
        }
      }
    }
  }

  /** batch 9 K: relabel the takeback slot UNDO ⇄ REQUEST TAKEBACK per the
   *  host's canLocalUndo verdict (rides every SeatUpdate). */
  setTakebackUndoable(on: boolean): void {
    this.v2Info?.setTakebackUndoable(on);
  }

  setInputEnabled(on: boolean): void {
    this.inputEnabled = on;
    // A stale mode dies when the seat loses control — EXCEPT manual pay
    // (batch 6 C): its mana taps SUBMIT mid-mode, so input blinks off during
    // the tap's own update cycle and the held cast must survive its own
    // payment (this blink was the "tapping a land exits cast mode" report).
    if (!on && this.mode.kind !== 'payMana') this.cancelMode();
  }

  /** Networked match with consent takebacks on: surface the REQUEST TAKEBACK
   *  control (it replaces the locally-only UNDO slot in the session bar). */
  enableTakeback(onRequest: () => void): void {
    if (!this.v2Info) return;
    this.v2Info.onRequestTakeback = onRequest;
    this.v2Info.enableTakeback();
  }

  /** Priority-control readout: mode button, pass-turn button, phase stop dots. */
  setControls(mode: 'full' | 'smart', passingTurn: boolean, stopsMine: Set<string>, stopsTheirs: Set<string>, smartCast = true): void {
    // FULLY independent dials (batch 7 A, supersedes batch 6 C's coupling):
    // the PAY dial alone decides payment; priority mode alone decides passing.
    this.manualCast = !smartCast;
    this.payLabel.text = this.manualCast ? 'Pay: Manual' : 'Pay: Auto';
    this.payLabel.style.fill = this.manualCast ? COLORS.parchment : COLORS.playableGlow;
    this.modeLabel.text = mode === 'smart' ? 'Priority: Smart' : 'Priority: Full Control'; // batch 8 G
    this.modeLabel.style.fill = mode === 'smart' ? COLORS.playableGlow : COLORS.parchment;
    this.passTurnLabel.text = passingTurn ? 'Passing turn…' : 'Pass turn';
    this.passTurnLabel.style.fill = passingTurn ? COLORS.goldBright : COLORS.parchment;
    this.v2Rail?.setStops(stopsMine, stopsTheirs);
  }

  // ─── hover inspection: full card faces for anything on the table ──────────

  private queueInspect(cards: MtgCardInstance[], x: number, y: number): void {
    this.unqueueInspect();
    this.inspectTimer = setTimeout(() => {
      this.inspectTimer = null;
      this.showInspector(cards, x, y);
    }, 50); // near-instant: the sticky pane makes churn cheap (user report)
  }

  private unqueueInspect(): void {
    if (this.inspectTimer !== null) {
      clearTimeout(this.inspectTimer);
      this.inspectTimer = null;
    }
    this.hideInspector();
  }

  /** The current inspector's face sprites + args — a lazily-arriving crop
   *  rebuilds the pages (batch 13: the DFC pager's face 2 stayed procedural
   *  until the NEXT hover). */
  private inspectSprites: MtgCardSprite[] = [];
  private inspectArgs: MtgCardInstance[] | null = null;
  refreshInspectorLazyArt(): void {
    if (!this.inspectArgs) return;
    if (!this.inspectSprites.some(sp => sp.artProcedural && mtgArt.hasCrop(sp.artKey))) return;
    this.showInspector(this.inspectArgs, 0, 0);
  }

  private showInspector(cards: MtgCardInstance[], _x: number, _y: number): void {
    this.hideInspector();
    if (cards.length === 0) return;
    this.inspectArgs = cards;
    this.inspectSprites = [];
    // MDFC/transform: a lone double-faced card previews BOTH faces.
    const frontDef = cardDefOf(cards[0]!.entityId);
    const backId = cards.length === 1 ? frontDef?.backFace : undefined;
    const backDef = backId ? cardDefOf(backId) : undefined;
    // A COPY shows the base card alongside the copied form (dogfood #7): the
    // instance renders as the copy, so pair it with its retained printed identity.
    const copyOf = cards.length === 1 ? (cards[0]!.counters?.copyOf as string | undefined) : undefined;
    // A multi-part inspect (MDFC faces, a copy's base+form, or — when hovering a
    // single permanent — its attachments) becomes SEPARATE pages so each card is
    // shown individually with a pager, rather than crammed side by side.
    const attachments = cards.length === 1
      ? this.attachmentsOf(cards[0]!.id).filter(a => a.id !== cards[0]!.id)
      : [];
    const shown: MtgCardInstance[] = backId
      ? [cards[0]!, { ...cards[0]!, entityId: backId, name: backDef?.name ?? backId } as MtgCardInstance]
      : copyOf && copyOf !== cards[0]!.entityId
        ? [{ ...cards[0]!, entityId: copyOf, name: cardDefOf(copyOf)?.name ?? copyOf } as MtgCardInstance, cards[0]!]
        : [...cards, ...attachments];

    // PINNED to the Card Info pane (Cockatrice) — never floats over the table.
    // One page per card: full-scale face + its own oracle text / layers.
    const pages = shown.map(card => {
      const def = cardDefOf(card.entityId);
      // A minted pseudo-entity (deferred_trigger wrap / lifted ability) has no
      // art/name/text of its own — resolve them from its source through THE
      // shared resolver, exactly as the stack sprite does, so the hover panel
      // never renders the blank generic frame (Tishana-hover dogfood).
      const isPseudo = card.entityId === 'deferred_trigger' || artKeyFor(card.entityId) !== card.entityId;
      const pres = isPseudo ? pseudoPresentation(this.match.state, card) : null;
      const holder = new Container();
      holder.eventMode = 'none';
      holder.zIndex = Z.overlay;
      const face = new MtgCardSprite(card, def, pres?.artKey);
      this.inspectSprites.push(face);
      face.scale.set(1.6);
      holder.addChild(face);
      const layers = this.buildLayerInfo(card);
      const name = pres ? pres.name : card.name;
      let text = pres ? pres.text : def?.text;
      // Retained abilities (batch 13: a copied Thespian's Stage kept its
      // copy ability but the inspect text showed only the copied land's) —
      // surface them from the counters stamp, like the engine grants them.
      const retainedFrom = card.counters?.retainedAbilityFrom as string | undefined;
      if (retainedFrom && retainedFrom !== card.entityId) {
        const rdef = cardDefOf(retainedFrom) as (MtgCardDef & { abilities?: Record<string, { name?: string }> }) | undefined;
        const names = Object.values(rdef?.abilities ?? {}).map(a => a.name).filter(Boolean);
        if (names.length > 0) text = `${text ?? ''}\nRetained (${rdef?.name ?? retainedFrom}): ${names.join('; ')}`;
      }
      return {
        face: holder,
        meta: {
          name,
          typeLine: (def?.types ?? []).join(' '),
          ...(text !== undefined ? { text } : {}),
          ...(layers.length > 0 ? { layers } : {}),
        },
      };
    });
    this.v2Info?.setCards(pages);
  }

  /** The permanents attached to a host (equipment/auras riding it), so the
   *  inspector can page host → attachment(s) instead of hiding them in the pile. */
  private attachmentsOf(hostId: string): MtgCardInstance[] {
    const s = this.match.state;
    const out: MtgCardInstance[] = [];
    for (const pid of s.players) {
      for (const perm of s.fields.battlefield[pid] || []) {
        if ((perm.counters?.attachedTo as string | undefined) === hostId) out.push(perm);
      }
    }
    return out;
  }

  /** Itemise how a permanent got its current characteristics (dogfood #7/#12):
   *  base/copy/face-down/chosen-type, each continuous effect (from the engine's
   *  effectsOn, with sources), +1/+1 counters, then the net P/T. Returns [] for a
   *  plain vanilla permanent (nothing worth a panel). No rules logic here — the
   *  engine computes; this only formats. */
  private buildLayerInfo(card: MtgCardInstance): LayerInfo[] {
    const s = this.match.state;
    const contributors: LayerInfo[] = [];
    const copyOf = card.counters?.copyOf as string | undefined;
    if (copyOf && copyOf !== card.entityId) {
      contributors.push({ tag: 'base', label: cardDefOf(copyOf)?.name ?? copyOf });
      contributors.push({ tag: 'copy', label: `copies ${cardDefOf(card.entityId)?.name ?? card.entityId}` });
    }
    if (card.counters?.faceDown === true) contributors.push({ tag: 'face', label: 'face-down — a 2/2 creature, no abilities' });
    if (card.counters?.chosenType) contributors.push({ tag: 'type', label: `chosen type: ${String(card.counters.chosenType)}` });
    for (const e of effectsOn(s, card)) {
      const bits: string[] = [];
      const pt = this.ptContribution(e.power, e.toughness);
      if (pt) bits.push(pt);
      if (e.keywordsGranted.length) bits.push(`gains ${e.keywordsGranted.join(', ')}`);
      if (e.keywordsRemoved.length) bits.push(`loses ${e.keywordsRemoved.join(', ')}`);
      contributors.push({ tag: 'fx', label: bits.join('; ') || 'modifies', source: cardDefOf(e.sourceEntityId)?.name ?? e.sourceEntityId });
    }
    const plus1 = (card.counters?.plus1 as number | undefined) ?? 0;
    if (plus1 !== 0) contributors.push({ tag: 'cnt', label: `${plus1 > 0 ? '+' : ''}${plus1}/${plus1} counters` });
    if (contributors.length === 0) return []; // vanilla — no panel
    if (isCreatureNow(s, card)) contributors.push({ tag: 'net', label: `= ${calculatePower(s, card)}/${calculateToughness(s, card)}` });
    return contributors;
  }

  private ptContribution(p: EffectOnCard['power'], t: EffectOnCard['toughness']): string {
    if (p.set !== null || t.set !== null) return `becomes ${p.set ?? '·'}/${t.set ?? '·'}`;
    const pd = p.delta ?? 0, td = t.delta ?? 0;
    if (pd === 0 && td === 0) return '';
    const f = (n: number): string => (n >= 0 ? `+${n}` : `${n}`);
    return `${f(pd)}/${f(td)}`;
  }

  private hideInspector(): void {
    this.inspectArgs = null;
    this.inspectSprites = [];
    if (this.inspector) {
      this.inspector.destroy({ children: true });
      this.inspector = null;
    }
  }

  // ─── construction ───────────────────────────────────────────────────────────

  private buildBackground(): void {
    this.buildV2Chrome();
  }

  /** UI v2: five-column grid — phase rail (with stop popovers), player
   *  column, play zone bands, info column. Stack renders as a seam cascade
   *  inside the play zone (rules enforcement resolves it; no workspace). */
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
    g.zIndex = Z.background;
    this.addChild(g);

    this.v2Rail = new PhaseRail([
      { id: 'untap', label: 'Untap' },
      { id: 'upkeep', label: 'Upkeep' },
      { id: 'draw', label: 'Draw' },
      { id: 'main1', label: 'Main 1' },
      { id: 'combat_start', label: 'Combat' },
      { id: 'combat_attackers', label: 'Attackers' },
      { id: 'combat_blockers', label: 'Blockers' },
      { id: 'combat_damage_first', label: 'Dmg (first)' },
      { id: 'combat_damage', label: 'Damage' },
      { id: 'combat_end', label: 'End combat' },
      { id: 'main2', label: 'Main 2' },
      { id: 'end', label: 'End step' },
      { id: 'cleanup', label: 'Cleanup' },
    ]);
    this.v2Rail.onToggleStop = (phase, side) => this.onToggleStop?.(phase, side);
    this.v2Rail.zIndex = Z.background + 1;
    this.addChild(this.v2Rail);

    this.v2Info = new InfoColumn();
    // LEAVE GAME must route through the single INTENTIONAL-exit chokepoint (HS/GA
    // parity): it invalidates the resume ticket BEFORE navigating, so leaving a
    // networked match can't auto-resume back into it on the next load. The old
    // raw window.location nav skipped that and stranded the user in the match.
    this.v2Info.onLeave = () => leaveToMainMenu();
    this.v2Info.onRestart = () => this.gameOverOverlay.onRestart?.();
    this.v2Info.onUndo = () => {
      (window as unknown as { __game?: { debugUndo?: () => void } }).__game?.debugUndo?.();
    };
    this.addChild(this.v2Info);
    this.logPane = this.v2Info.log;
    this.sessionLayerReady?.(this.v2Info);

    this.v2Browser = new ZoneBrowser();
    this.addChild(this.v2Browser);

    // hovering a card name in the log previews the card
    this.logPane.onCardHover = key => {
      const def = cardDefOf(key);
      if (!def) return;
      const stub = { id: '', entityId: key, name: def.name } as MtgCardInstance;
      this.showInspector([stub], 0, 0);
    };

    // the stack as a floating, draggable window (user request) — visible
    // only while something is on the stack; position persists
    this.v2StackWin = new FloatingWindow('Stack', 400, 250, 'cgc-stackwin');
    this.v2StackWin.restorePosition(430, 300);
    this.v2StackWin.visible = false;
    this.addChild(this.v2StackWin);
  }

  /** Wired by the controller: client-side memory of revealed hidden cards. */
  seen?: import('./seenCards').SeenCards;

  /** Read-only browser over the seen-cards memory (fabricated faces — these
   *  cards are hidden again; this is what the viewer REMEMBERS). */
  private openKnownBrowser(pid: string, known: { id: string; entityId: string; name: string }[]): void {
    if (!this.v2Browser) return;
    const faces = known.map(k => {
      const f = new MtgCardSprite({ id: k.id, entityId: k.entityId, name: k.name } as MtgCardInstance, cardDefOf(k.entityId));
      f.scale.set(1.15);
      return f;
    });
    const who = pid === this.match.perspective ? 'your' : `${pid}'s`;
    this.v2Browser.show(`Known cards in ${who} hidden zones`, faces);
    commitFrame(this.app); // clickable immediately — see core/commitFrame.ts
  }

  private openZoneBrowser(pid: string, zone: 'graveyard' | 'exile'): void {
    if (!this.v2Browser) return;
    const cards = (this.match.state.fields[zone][pid] || []) as MtgCardInstance[];
    const faces = cards.map(c => {
      const f = new MtgCardSprite(c, cardDefOf(c.entityId));
      f.scale.set(1.15);
      return f;
    });
    const who = pid === this.match.perspective ? 'Your' : `${pid}'s`;
    // A browsed card becomes clickable in one of two mutually-exclusive ways,
    // BOTH derived from the host's offer list (never card-specific), so the
    // browser lights up automatically for any current or future card:
    //   • while CHOOSING A TARGET — cards here that are legal targets (Agatha's
    //     Soul Cauldron & any graveyard/exile-targeting effect);
    //   • otherwise — cards here the host offers a PLAY for (Serra Paragon /
    //     Lurrus graveyard recast, Crucible land-from-graveyard, play-from-exile
    //     / impulse). Picking routes into the SAME cast/land flow as the hand.
    let pick: { ids: Set<string>; onPick: (id: string) => void } | undefined;
    if (this.mode.kind === 'target') {
      const ids = cards.filter(c => (this.mode as { offers: Map<string, GameAction> }).offers.has(c.id)).map(c => c.id);
      if (ids.length > 0) pick = { ids: new Set(ids), onPick: (id) => this.commitTargetFromPicker(id) };
    } else if (this.mode.kind === 'none' && this.inputEnabled) {
      const ids = playOffersIn(this.match.actions, cards);
      if (ids.size > 0) pick = { ids, onPick: (id) => { const c = cards.find(x => x.id === id); if (c) this.playFromZone(c); } };
    }
    this.v2Browser.show(`${who} ${zone}`, faces, pick ? { pick } : undefined);
    commitFrame(this.app); // clickable immediately — see core/commitFrame.ts
  }

  /** Play/cast a card picked from a zone browser — a graveyard recast, a
   *  land-from-graveyard, or a play-from-exile/impulse card. The browser hid
   *  itself on the pick; route into the SAME machinery hand cards use. That
   *  machinery (group/X/payment pickers, target staging) is already zone-
   *  agnostic — it filters the host's offers by card id, not by zone — so no
   *  per-card handling is needed here. The card's `method`/`viaParagon`/payment
   *  ride the offer object and round-trip to the host untouched. */
  private playFromZone(card: MtgCardInstance): void {
    if (!this.inputEnabled || this.mode.kind !== 'none') return;
    this.activateHandCard(card, STAGE_W / 2, STAGE_H / 2);
  }

  /** When a target choice's legal targets live OFF-BOARD (in a graveyard or
   *  exile — Agatha's Soul Cauldron, reanimation, graveyard hate), the arrow
   *  has nothing on the board to hit. Pop the zone browser as a picker over
   *  exactly those legal targets. Systemic: any zone-targeting offer, not just
   *  Agatha. No-ops when every legal target is already on the board. */
  private openTargetPicker(): void {
    if (this.mode.kind !== 'target' || !this.v2Browser) return;
    const st = this.match.state;
    const offBoard: MtgCardInstance[] = [];
    for (const zone of ['graveyard', 'exile'] as const) {
      for (const pid of st.players) {
        for (const c of (st.fields[zone][pid] || []) as MtgCardInstance[]) {
          if (this.mode.offers.has(c.id)) offBoard.push(c);
        }
      }
    }
    if (offBoard.length === 0) return;
    const faces = offBoard.map(c => { const f = new MtgCardSprite(c, cardDefOf(c.entityId)); f.scale.set(1.15); return f; });
    this.v2Browser.show('Choose a target', faces, {
      pick: { ids: new Set(offBoard.map(c => c.id)), onPick: (id) => this.commitTargetFromPicker(id) },
    });
  }

  /** A single off-board target picked from the browser: stage it (TargetStage
   *  validates) and commit — no second on-board confirm needed. STAGE, not
   *  toggle: a lone legal target arrives PRE-staged (enterTargetMode), and a
   *  blind toggle would UNstage it and commit nothing. */
  private commitTargetFromPicker(id: string): void {
    if (this.mode.kind !== 'target') return;
    if (!this.mode.stage.isStaged(id)) this.mode.stage.toggle(id);
    this.confirmTarget();
  }

  private buildPlayerPanel(pid: string): void {
    const panel = new Container();
    const glow = new Sprite(glowTexture(COLORS.targetGlow));
    glow.anchor.set(0.5);
    glow.blendMode = 'add';
    glow.scale.set(1.1, 0.75);
    glow.alpha = 0;
    panel.addChild(glow);
    this.panelGlows.set(pid, glow);

    const chrome = new Graphics();
    chrome.rect(-105, -78, 210, 156).fill({ color: FLAT.panelBg });
    chrome.rect(-105, -78, 210, 156).stroke({ width: 1, color: FLAT.paneBorder });
    panel.addChild(chrome);
    panel.position.set(this.L.panelX, pid === P2 ? this.L.panelTheirsY : this.L.panelMineY);
    panel.eventMode = 'static';
    panel.cursor = 'pointer';
    panel.on('pointertap', (e: FederatedPointerEvent) => {
      this.tryCommitTarget(pid);
      e.stopPropagation();
    });
    this.playerPanels.set(pid, panel);
    this.hudLayer.addChild(panel);
  }


  private buildButton(x: number, y: number, w = 176): { button: Container; label: Text } {
    const { button, label } = flatButton('', w, 32);
    button.position.set(x, y);
    this.hudLayer.addChild(button);
    return { button, label };
  }

  // ─── sync: authoritative render of view + offers ────────────────────────────

  sync(): void {
    const { state, actions, perspective } = this.match;
    const opponent = perspective === P1 ? P2 : P1;

    // combat staging resets when the phase moves on
    if (state.turnState.phaseId !== 'combat_attackers') { this.selectedAttackers.clear(); this.attackerTargets.clear(); this.attackObjective = null; }
    if (state.turnState.phaseId !== 'combat_blockers') this.stagedBlocks.clear();

    this.perspectiveChip.text = `Acting: ${perspective}${state.turnState.activePlayerId === perspective ? ' (active player)' : ''}`;

    this.hideInspector(); // whatever it showed may be stale now
    // a pending choice supersedes any in-flight targeting: kill the aim arrow
    // (faebloom: the choice opened while the cast's arrow was still up)
    if (this.mode.kind === 'target' && state.fields.pending_choices.length > 0) this.cancelMode();
    // Group unclaimed offers by the entity they name BEFORE rendering hand /
    // battlefield, so those syncs can badge fallback subjects as they build.
    this.computeFallback(actions);
    this.syncPanels(state, perspective, opponent);
    this.syncPhases(state);
    this.syncBattlefield(state, actions, perspective, opponent);
    this.syncHand(state, actions, perspective);
    this.syncStack(state);
    this.syncButtons(state, actions);
    this.syncFallback(state);
    this.dressPayMana(); // CAST arms/grays as the floats change (batch 6 C)
  }

  /** Bucket every UNCLAIMED offer by the entity it names ('' = player-level).
   *  In normal play (all types claimed) this is empty and the fallback UI stays
   *  hidden; a stripped claims set or a brand-new action type fills it. */
  private computeFallback(actions: GameAction[]): void {
    this.fallbackBySubject.clear();
    if (!this.inputEnabled || this.mode.kind !== 'none') return;
    for (const offer of unclaimedOffers(actions, this.claims)) {
      const subject = fallbackSubjectId(offer);
      const bucket = this.fallbackBySubject.get(subject);
      if (bucket) bucket.push(offer);
      else this.fallbackBySubject.set(subject, [offer]);
    }
  }

  /** True if `id` names a visible card/permanent with unclaimed offers — the
   *  fallback badge (a green outline) the hand / battlefield syncs paint on it. */
  private isFallbackSubject(id: string): boolean {
    return id !== '' && this.fallbackBySubject.has(id);
  }

  /** Render the fallback panel: one labeled button per unclaimed-offer subject
   *  (a subject with several offers opens a picker; one submits directly). Every
   *  enumerated offer is thereby reachable and named even with no gesture — the
   *  floor the bespoke gestures sit on. */
  private syncFallback(state: MState): void {
    this.fallbackPanel.removeChildren().forEach(c => c.destroy({ children: true }));
    const subjects = [...this.fallbackBySubject.entries()];
    if (subjects.length === 0) return;
    // player-level offers (subject '') first, then carded ones by label
    subjects.sort((a, b) => (a[0] === '' ? -1 : b[0] === '' ? 1 : 0));
    let row = 0;
    for (const [subjectId, offers] of subjects) {
      if (row >= 6) break; // panel cap — carded overflow stays reachable via badges
      const label = offers.length === 1
        ? fallbackLabel(state, offers[0]!)
        : `${fallbackLabel(state, offers[0]!).split(' → ')[0]} … (${offers.length})`;
      const { button } = flatButton(label, 230, 30);
      button.position.set(264, 250 + row * 38);
      button.on('pointertap', (e: FederatedPointerEvent) => {
        e.stopPropagation();
        this.runFallback(subjectId);
      });
      this.fallbackPanel.addChild(button);
      row++;
    }
  }

  /** Fire the fallback for one subject: a single offer submits immediately; a
   *  choice of offers (e.g. a targeted prepared cast) opens the full-screen
   *  picker, each row a labeled, direct submit. */
  private runFallback(subjectId: string): void {
    const offers = this.fallbackBySubject.get(subjectId);
    if (!offers || offers.length === 0 || this.mode.kind !== 'none') return;
    if (offers.length === 1) { this.onIntent?.(offers[0]!); return; }
    this.openPicker(
      offers.map(o => ({ label: fallbackLabel(this.match.state, o), onPick: () => this.onIntent?.(o) })),
      STAGE_W / 2, STAGE_H / 2,
    );
  }

  private syncPanels(state: MState, perspective: string, opponent: string): void {
    for (const pid of [P1, P2]) {
      const panel = this.playerPanels.get(pid)!;
      panel.position.y = pid === perspective ? this.L.panelMineY : this.L.panelTheirsY;
      while (panel.children.length > 2) panel.children[panel.children.length - 1]!.destroy(); // keep glow + frame
      // Cockatrice-style utility block: name, life, zone counts, mana orbs.
      const gy = (state.fields.graveyard[pid] || []).length;
      const ex = (state.fields.exile[pid] || []).length;
      const rows: { text: string; size?: number; bold?: boolean; color?: number }[] = [
        { text: `${pid}${state.turnState.activePlayerId === pid ? '  ●' : ''}`, bold: true },
        { text: `Life  ${state.counters.health[pid] ?? 0}`, size: 20, bold: true, color: 0xff9a8a },
        { text: `Hand ${(state.fields.hand[pid] || []).length}    Lib ${(state.fields.deck[pid] || []).length}` },
      ];
      rows.forEach((row, i) => {
        const t = new Text({
          text: row.text,
          style: new TextStyle({
            fontFamily: FONT_BODY, fontSize: row.size ?? 13,
            fontWeight: row.bold ? 'bold' : 'normal', fill: row.color ?? FLAT.text,
          }),
        });
        t.anchor.set(0.5);
        t.position.set(0, -56 + i * 28);
        panel.addChild(t);
      });
      // floating mana as colored orbs (W/U/B/R/G/C + restricted with a ring)
      const orbColor: Record<string, number> = { W: 0xf5f0d8, U: 0x4a90e0, B: 0x555058, R: 0xd05a3a, G: 0x4a9a50, C: 0xb0b0b0 };
      const pool = `${(state.counters.floating_mana[pid] as string) || ''}`;
      const restricted = `${(state.counters.floating_mana_restricted[pid] as string) || ''}`;
      const symbols = [...pool.split(''), ...restricted.split('')];
      const orbLayer = new Container();
      symbols.slice(0, 12).forEach((sym, i) => {
        const orb = new Graphics();
        orb.circle(0, 0, 7).fill({ color: orbColor[sym] ?? 0x888888 });
        orb.circle(0, 0, 7).stroke({ width: 1, color: i >= pool.length ? 0xffd27a : 0x000000, alpha: 0.9 });
        orb.position.set((i - (Math.min(symbols.length, 12) - 1) / 2) * 17, 0);
        orbLayer.addChild(orb);
      });
      orbLayer.position.set(0, 60);
      panel.addChild(orbLayer);

      {
        // browseable zone chips (public zones open the zone browser; the
        // Known chip opens the seen-cards memory for this player's hidden zones)
        const known = [
          ...(this.seen?.forZone(pid, 'hand') ?? []),
          ...(this.seen?.forZone(pid, 'deck') ?? []),
        ];
        // Playable-from-zone hint: if the host offers a play for any card in a
        // zone (graveyard recast, land-from-graveyard, play-from-exile), the
        // chip glows so the buried affordance is discoverable. Offer-derived, so
        // it covers every such card without per-card wiring.
        const acts = this.match.actions;
        const gyPlayable = playOffersIn(acts, (state.fields.graveyard[pid] || []) as MtgCardInstance[]).size > 0;
        const exPlayable = playOffersIn(acts, (state.fields.exile[pid] || []) as MtgCardInstance[]).size > 0;
        // Off-board stack targets (batch 9 L — Cauldron aiming at a graveyard
        // card): the ZONE CHIP lights targeted-orange; opening it shows the
        // card (the browser dresses per offer/target as usual).
        const hot = this.stackTargetIds();
        const gyTargeted = (state.fields.graveyard[pid] || []).some(c => hot.has(c.id));
        const exTargeted = (state.fields.exile[pid] || []).some(c => hot.has(c.id));
        const chips: { label: string; count: number; playable?: boolean; targeted?: boolean; open?: () => void }[] = [
          { label: 'GY', count: gy, playable: gyPlayable, targeted: gyTargeted, open: () => this.openZoneBrowser(pid, 'graveyard') },
          { label: 'Exile', count: ex, playable: exPlayable, targeted: exTargeted, open: () => this.openZoneBrowser(pid, 'exile') },
          ...(known.length > 0
            ? [{ label: '👁', count: known.length, open: () => this.openKnownBrowser(pid, known) }]
            : []),
        ];
        chips.forEach((c, i) => {
          const chip = new Container();
          const cg = new Graphics();
          const browsable = c.count > 0;
          const playable = c.playable === true;
          const targeted = c.targeted === true; // batch 9 L: a stack target lives inside
          const w = chips.length > 2 ? 62 : 92;
          cg.rect(-w / 2, -13, w, 26).fill({ color: browsable ? FLAT.button : FLAT.panelBg });
          cg.rect(-w / 2, -13, w, 26).stroke({
            width: targeted || playable ? 2 : 1,
            color: targeted ? COLORS.selectedOutline : playable ? COLORS.playableGlow : browsable ? FLAT.buttonBorder : FLAT.paneBorder,
          });
          chip.addChild(cg);
          const ct = new Text({
            text: `${c.label}  ${c.count}${playable ? ' ▶' : ''}`,
            style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 12, fontWeight: playable ? 'bold' : 'normal', fill: playable ? COLORS.playableGlow : browsable ? FLAT.buttonText : FLAT.textDim }),
          });
          ct.anchor.set(0.5);
          chip.addChild(ct);
          chip.position.set((i - (chips.length - 1) / 2) * (chips.length > 2 ? 68 : 100), 34);
          if (browsable) {
            chip.eventMode = 'static';
            chip.cursor = 'pointer';
            chip.on('pointertap', (e: FederatedPointerEvent) => {
              e.stopPropagation(); // the panel behind is a spell target
              c.open?.();
            });
          }
          panel.addChild(chip);
        });
      }

      // Wave-10 status glyphs: poison, energy, the crown, queued extra turns.
      // Read defensively — these counters only exist once the engine ships them.
      const c = state.counters as unknown as Record<string, unknown>;
      const per = (id: string): number => ((c[id] as Record<string, number> | undefined)?.[pid]) ?? 0;
      const status: string[] = [];
      if (per('poison') > 0) status.push(`☠ ${per('poison')}`);
      if (per('energy') > 0) status.push(`⚡${per('energy')}`);
      if ((c.monarch as string | undefined) === pid) status.push('👑 monarch');
      if (per('extra_turns') > 0) status.push(`⏳ +${per('extra_turns')} turn${per('extra_turns') > 1 ? 's' : ''}`);
      if (status.length > 0) {
        const st = new Text({
          text: status.join('   '),
          style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 13, fontWeight: 'bold', fill: 0xffd27a, stroke: { color: 0x000000, width: 2 } }),
        });
        st.anchor.set(0.5);
        st.position.set(0, 84);
        panel.addChild(st);
      }
    }
  }

  private syncPhases(state: MState): void {
    const current = state.turnState.phaseId;
    this.v2Rail?.setActive(current);
  }

  /** Lay one grid line of permanents at fixed pitch (weights = pile slots). */
  private placeLine(
    cards: MtgCardInstance[], weights: number[], y: number,
    seen: Set<string>, state: MState, actions: GameAction[], perspective: string
  ): void {
    const total = weights.reduce((a, b) => a + b, 0);
    // Fixed pitch, but COMPRESS to keep a crowded row on one line (each row is a
    // semantic band now — creatures/perms/lands — so there's no spare line to
    // wrap onto). Cards tuck closer together, like a hand fan, when a row is full.
    const baseUnit = PERM_UNIT; // fits a fully TAPPED card per slot — see derivation above
    const avail = GRID.play.w - 2 * ROW_INSET;
    const unit = total * baseUnit > avail && total > 0 ? avail / total : baseUnit;
    let cum = 0;
    cards.forEach((card, i) => {
      seen.add(card.id);
      const w = weights[i]!;
      const x = this.L.rowCenterX + (cum + w / 2 - total / 2) * unit;
      cum += w;
      this.permTargets.set(card.id, { x, y }); // host destination for attachments
      let sprite = this.permSprites.get(card.id);
      if (!sprite) {
        sprite = new PermanentSprite(card);
        sprite.position.set(x, y);
        sprite.alpha = 0;
        this.bindPermanent(sprite);
        this.permSprites.set(card.id, sprite);
        this.permLayer.addChild(sprite);
        animateProps(sprite, { alpha: 1 }, { duration: 180 });
      } else {
        animateProps(sprite, { x, y }, { duration: 240, ease: easings.quadOut });
      }
      sprite.update(state, card);
      (sprite as PermanentSprite & { dressBaseZ?: number }).dressBaseZ = 0;
      this.dressPermanent(sprite, actions, perspective);
    });
  }

  /** A lazily-fetched art crop just landed: repaint any cached battlefield
   *  permanent that was showing procedural art (hand/card-info sprites are
   *  rebuilt each sync, so they upgrade on their own). */
  refreshLazyArt(): void {
    for (const sprite of this.permSprites.values()) sprite.refreshArtIfUpgraded();
  }

  private syncBattlefield(state: MState, actions: GameAction[], perspective: string, opponent: string): void {
    const seen = new Set<string>();
    this.permTargets.clear();
    const place = (cards: MtgCardInstance[], y: number, wide?: Set<string>, wrapY?: number): void => {
      // FIXED pitch, uniform grid slots (user: rows should snap like GA's) —
      // overflow WRAPS onto the band's spare line instead of compressing.
      // A card with attachments is a PILE: it reserves two slots.
      const unit = PERM_UNIT;
      const weights = cards.map(c => (wide?.has(c.id) ? 2 : 1));
      const maxSlots = Math.floor((GRID.play.w - 2 * ROW_INSET) / unit);
      // split into (at most) two lines by slot budget
      const lines: { cards: MtgCardInstance[]; weights: number[] }[] = [{ cards: [], weights: [] }];
      let used = 0;
      cards.forEach((card, i) => {
        const w = weights[i]!;
        if (wrapY !== undefined && used + w > maxSlots && lines.length === 1) {
          lines.push({ cards: [], weights: [] });
          used = 0;
        }
        const line = lines[lines.length - 1]!;
        line.cards.push(card);
        line.weights.push(w);
        used += w;
      });
      lines.forEach((line, li) => this.placeLine(line.cards, line.weights, li === 0 ? y : wrapY!, seen, state, actions, perspective));
    };

    const allPerms = new Map<string, MtgCardInstance>();
    for (const pid of [P1, P2]) {
      for (const perm of [...(state.fields.battlefield[pid] || []), ...(state.fields.command?.[pid] || [])]) allPerms.set(perm.id, perm);
    }
    const split = (pid: string): { creatures: MtgCardInstance[]; perms: MtgCardInstance[]; lands: MtgCardInstance[]; attached: MtgCardInstance[] } => {
      const creatures: MtgCardInstance[] = [];
      const perms: MtgCardInstance[] = [];
      const lands: MtgCardInstance[] = [];
      const attached: MtgCardInstance[] = [];
      for (const perm of [...(state.fields.battlefield[pid] || []), ...(state.fields.command?.[pid] || [])]) {
        const host = perm.counters?.attachedTo as string | undefined;
        if (host && allPerms.has(host)) { attached.push(perm); continue; } // auras/Roles/Equipment ride their host
        // Creature-ness wins (dynamic — a crewed Vehicle or animated land is a
        // creature NOW), then lands, then everything else in the middle.
        if (isCreatureNow(state, perm)) creatures.push(perm);
        else if (behaviorOf(perm).types.includes('land')) lands.push(perm);
        else perms.push(perm);
      }
      return { creatures, perms, lands, attached };
    };
    const own = split(perspective);
    const theirs = split(opponent);
    const piles = new Set([...own.attached, ...theirs.attached]
      .map(a => a.counters?.attachedTo as string));
    place(theirs.lands, this.L.row.oppLands, piles);
    place(theirs.perms, this.L.row.oppPerms, piles);
    place(theirs.creatures, this.L.row.oppCreatures, piles);
    place(own.creatures, this.L.row.ownCreatures, piles);
    place(own.perms, this.L.row.ownPerms, piles);
    place(own.lands, this.L.row.ownLands, piles);

    // attachments tuck behind their host, offset like a stacked pile.
    // v2 stagger: the host (top card) sits toward the bottom-left; each card
    // beneath peeks out up-and-right so its NAME strip stays readable.
    this.permLayer.sortableChildren = true;
    const pileDepth = new Map<string, number>();
    for (const perm of [...own.attached, ...theirs.attached]) {
      seen.add(perm.id);
      const hostId = perm.counters!.attachedTo as string;
      const hostSprite = this.permSprites.get(hostId);
      let sprite = this.permSprites.get(perm.id);
      if (!sprite) {
        sprite = new PermanentSprite(perm);
        sprite.alpha = 0;
        this.bindPermanent(sprite);
        this.permSprites.set(perm.id, sprite);
        this.permLayer.addChild(sprite);
        animateProps(sprite, { alpha: 1 }, { duration: 180 });
      }
      if (hostSprite) {
        const k = (pileDepth.get(hostId) ?? 0) + 1;
        pileDepth.set(hostId, k);
        // PILE z contract (batch 10 C): the host must stay on top of its pile
        // through EVERY re-dress. dressPermanent adds affordance tiers (+20
        // selectable / +30 stack-targeted / +40 staged) to a per-sprite BASE —
        // the old raw zIndex writes (host 10, attachment 10−k) lost to those
        // tiers whenever the attachment itself was actionable (Greaves' equip
        // is green ⇒ 9+20 > 10), so a row reflow flipped the equipment on top
        // of its creature. Bases now space WIDER than the largest tier (50 per
        // pile step > 40) and the host is re-dressed after its base changes.
        (hostSprite as PermanentSprite & { dressBaseZ?: number }).dressBaseZ = 100;
        (sprite as PermanentSprite & { dressBaseZ?: number }).dressBaseZ = 100 - k * 50;
        this.dressPermanent(hostSprite, actions, perspective);
        // Flatter peek (batch 8 F): mostly HORIZONTAL so tall piles stop
        // spilling across rows; -16 still exposes the name strip's line.
        const off = { x: k * 22, y: k * -16 };
        // Follow the host's DESTINATION, not its current (possibly mid-animation)
        // position — otherwise a re-laid-out host slides away and strands the
        // attachment (the Jitte-left-behind bug).
        const ht = this.permTargets.get(hostId) ?? { x: hostSprite.x, y: hostSprite.y };
        animateProps(sprite, { x: ht.x + off.x, y: ht.y + off.y }, { duration: 240, ease: easings.quadOut });
      }
      sprite.update(state, perm, !!hostSprite?.card?.counters?.tapped); // tilt with a tapped host (dogfood #6)
      this.dressPermanent(sprite, actions, perspective);
    }

    for (const [id, sprite] of this.permSprites) {
      if (!seen.has(id)) {
        this.permSprites.delete(id);
        animateProps(sprite, { alpha: 0 }, { duration: 240 }).then(() => sprite.destroy());
      }
    }
  }

  /** Outline affordances for one permanent (glows retired as too subtle):
   *  ORANGE-RED = staged/toggled; GREEN = actionable right now. */
  /** The TOP stack object's target ids — what is ABOUT TO RESOLVE is aiming
   *  at these (batch 8 M: the caster knew because they cast it; the RECEIVER
   *  had no idea which of their permanents was targeted). Empty during an
   *  active staging mode so the marker never fights the staging visuals. */
  private stackTargetIds(): Set<string> {
    if (this.mode.kind !== 'none' && this.mode.kind !== 'payMana') return new Set();
    const stack = this.match.state.fields.stack ?? [];
    const top = stack[stack.length - 1];
    const raw = (top?.counters?.targets as string | undefined) ?? '';
    return new Set(raw.split(',').filter(Boolean));
  }

  private dressPermanent(sprite: PermanentSprite, actions: GameAction[], perspective: string): void {
    void perspective;
    const id = sprite.instanceId;
    // MULTI-target staging (batch 7 F): membership in the WHOLE staged set —
    // the singular stagedOne dropped every pick after the first (Pest
    // Infestation's second target lost its orange).
    const stagedSet = this.mode.kind === 'target' ? this.mode.stage.staged : null;
    const selected = (stagedSet?.includes(id) ?? false)
      || this.selectedAttackers.has(id)
      || this.stagedBlocks.has(id);
    let selectable = false;
    if (!selected && this.inputEnabled) {
      if (this.mode.kind === 'target') {
        selectable = this.mode.offers.has(id);
      } else if (this.mode.kind === 'choicePick') {
        selectable = this.mode.ids.has(id);
      } else if (this.mode.kind === 'block') {
        const blockerId = (this.mode as { blockerId: string }).blockerId;
        selectable = blockPairs(actions).some(p => p.blockerId === blockerId && p.attackerId === id);
      } else if (this.mode.kind === 'payMana') {
        selectable = tapsFor(actions, id).length > 0; // only mana sources light up (#5)
      } else if (this.mode.kind === 'none') {
        selectable =
          tapsFor(actions, id).length > 0 ||
          abilitiesFor(actions, id).length > 0 ||
          (this.claimed('TURN_FACE_UP') && turnFaceUpFor(actions, id).length > 0) ||
          (this.claimed('CAST_PREPARED_SPELL') && preparedCastsFor(actions, id).length > 0) ||
          attackerCandidates(actions).includes(id) ||
          blockPairs(actions).some(p => p.blockerId === id) ||
          this.isFallbackSubject(id); // a battlefield permanent with unclaimed offers
      }
    }
    // Stack-target marker (batch 8 M): the affordance language already means
    // ORANGE-RED = targeted — paint the top-of-stack's targets for BOTH
    // seats, so the receiver sees exactly what the resolving object aims at.
    const stackTargeted = !selected && this.stackTargetIds().has(id);
    sprite.setOutline(selected || stackTargeted ? 'selected' : selectable ? 'select' : null);
    sprite.setGlow(null);
    // Paint order = affordance priority (batch 7 F): battlefield rows overlap
    // slightly, so a later sibling's GREEN outline painted OVER a staged
    // ORANGE one. Elevate staged above selectable above rest, RELATIVE to the
    // build-time z (attachment tuck ordering — host 10, attachments 10-k —
    // survives inside each tier).
    const dressed = sprite as PermanentSprite & { dressBaseZ?: number };
    dressed.dressBaseZ ??= sprite.zIndex;
    sprite.zIndex = dressed.dressBaseZ + (selected ? 40 : stackTargeted ? 30 : selectable ? 20 : 0);

    // Per-attacker target chip (item C redesign): a STAGED attacker shows a
    // small "→ <target>" pill, visibly a TOGGLE (matches the outline
    // affordance language), when an opposing planeswalker exists to aim at.
    // Tapping the chip cycles ONLY this attacker's target — the primary
    // per-attacker mechanism; the objective button (below) is a bulk "set all"
    // convenience only.
    if (this.match.state.turnState.phaseId === 'combat_attackers' && this.selectedAttackers.has(id)) {
      const pws = this.opposingPlaneswalkers();
      if (pws.length > 0) {
        const targetPw = this.attackerTargets.get(id);
        const pwEntity = targetPw ? findVisibleInstance(this.match.state, targetPw)?.entityId : undefined;
        const name = pwEntity ? (cardDefOf(pwEntity)?.name ?? 'Planeswalker') : 'Player';
        sprite.setTargetChip(`→ ${name}`, () => this.cycleAttackerTarget(id));
      } else {
        sprite.setTargetChip(null);
      }
    } else if (sprite.card.counters?.attacking === true
        && typeof sprite.card.counters?.attackTarget === 'string' && sprite.card.counters.attackTarget !== '') {
      // DECLARED objective (batch 13): display-only chip for BOTH seats —
      // no tap handler; the aim is committed and public (CR 508.2). Clears
      // itself when combat ends (the 'attacking' sweep).
      const aimEntity = findVisibleInstance(this.match.state, sprite.card.counters.attackTarget as string)?.entityId;
      sprite.setTargetChip(`→ ${aimEntity ? (cardDefOf(aimEntity)?.name ?? 'Planeswalker') : 'Player'}`);
    } else {
      sprite.setTargetChip(null);
    }
  }

  /** Does the acting seat have a CLAIMED way to play this hand card — a land
   *  drop, a cast, a claimed alt-play (cycle / channel / plot / foretell), or a
   *  ninjutsu return? Unclaimed plays are excluded here so they route to the
   *  fallback instead of the carry gesture (which would strand a dead click). */
  private handPlayable(card: MtgCardInstance): boolean {
    const acts = this.match.actions;
    if (landPlayFor(acts, card.id) !== undefined) return true;
    if (castsFor(acts, card.id).length > 0) return true;
    if (altPlaysFor(acts, card.id).some(a => this.claimed(a.type))) return true;
    if (this.claimed('NINJUTSU') && ninjutsuFrom(acts, card.id).length > 0) return true;
    return false;
  }

  private syncHand(state: MState, actions: GameAction[], perspective: string): void {
    for (const sprite of this.handSprites) sprite.destroy();
    this.handSprites = [];
    const hand = state.fields.hand[perspective] || [];
    const n = hand.length;
    // Fan pitch: cap at 112, else divide the band width MINUS one rendered
    // card (the end cards' halves) so the fan can never overflow the band.
    const gap = Math.min(112, n > 1 ? (GRID.play.hand.w - MTG_CARD_W * HAND_SCALE) / (n - 1) : 0);
    hand.forEach((card, i) => {
      const sprite = new MtgCardSprite(card, cardDefOf(card.entityId));
      sprite.scale.set(HAND_SCALE);
      const staging = this.mode.kind === 'target' && this.mode.castCardId === card.id;
      const paying = this.mode.kind === 'payMana' && this.mode.cardId === card.id;
      if (staging) {
        // the card being cast stays WHERE IT WAS DROPPED while its targets
        // stage (user: it snapped home and only the arrow marked the spot)
        sprite.position.set((this.mode as { fromX: number }).fromX, (this.mode as { fromY: number }).fromY);
        sprite.zIndex = 500;
        sprite.setOutline('selected');
      } else if (paying) {
        // MANUAL PAY (batch 6 C): the held cast is visibly STAGED — raised out
        // of the row with the orange staged outline — instead of silently
        // snapping home (the mode used to be invisible).
        sprite.position.set(this.L.rowCenterX + (i - (n - 1) / 2) * gap, this.L.handY - 70);
        sprite.zIndex = 500;
        sprite.setOutline('selected');
      } else {
        sprite.position.set(this.L.rowCenterX + (i - (n - 1) / 2) * gap, this.L.handY);
        sprite.zIndex = i;
      }
      const playable = this.handPlayable(card);
      const fallback = this.isFallbackSubject(card.id);
      // GREEN = actionable NOW (affordance language): in ANY engaged mode
      // (targeting, manual pay, block pick) hand cards are NOT playable — the
      // old unconditional glow lied (batch 6 C report). Non-participants also
      // dim so the engaged mode reads as a mode.
      const idle = this.mode.kind === 'none';
      sprite.setOutline((playable || fallback) && this.inputEnabled && idle ? 'select' : null);
      sprite.alpha = idle || staging || paying ? 1 : 0.55;
      sprite.eventMode = 'static';
      sprite.cursor = 'pointer';
      sprite.on('pointerdown', (e: FederatedPointerEvent) => {
        if (!this.inputEnabled) return;
        if (this.carry.carrying || this.mode.kind === 'target') {
          this.cancelMode(); // clicking back into the hand cancels the action
          e.stopPropagation();
          return;
        }
        if (this.mode.kind !== 'none' || this.carry.active) return;
        if (!playable) {
          // an unclaimed hand offer (e.g. a stripped Plot/Ninjutsu) — the card is
          // only a fallback subject; a click fires the generic fallback for it.
          if (fallback) { this.runFallback(card.id); e.stopPropagation(); }
          return;
        }
        const p = this.toLocal(e.global);
        this.carry.beginMaybe(card, sprite, p.x, p.y);
        e.stopPropagation();
      });
      sprite.on('pointerover', () => {
        if (staging || paying) return; // the held cast stays LIFTED (batch 8 I-1: hover used to drop it home)
        sprite.zIndex = 999;
        this.handLayer.sortableChildren = true;
        // unified hand hover (user): animated raise, same feel as Hearthstone
        killTweensOf(sprite);
        killTweensOf(sprite.scale);
        void animateProps(sprite, { y: this.L.handY - 30 }, { duration: 90, ease: easings.quadOut });
        void animateProps(sprite.scale as unknown as Record<string, number>, { x: 0.86, y: 0.86 }, { duration: 90, ease: easings.quadOut });
        this.queueInspect([card], sprite.x, this.L.handY - 290);
      });
      sprite.on('pointerout', () => {
        if (staging || paying) return;
        sprite.zIndex = i;
        killTweensOf(sprite);
        killTweensOf(sprite.scale);
        void animateProps(sprite, { y: this.L.handY }, { duration: 140, ease: easings.quadOut });
        void animateProps(sprite.scale as unknown as Record<string, number>, { x: 0.74, y: 0.74 }, { duration: 140, ease: easings.quadOut });
        this.unqueueInspect();
      });
      this.handSprites.push(sprite);
      this.handLayer.addChild(sprite);
    });
    this.handLayer.sortableChildren = true;
  }

  private syncStack(state: MState): void {
    for (const sprite of this.stackSprites) sprite.destroy();
    this.stackSprites = [];
    const stack = state.fields.stack || [];
    if (this.v2StackWin) {
      this.v2StackWin.visible = stack.length > 0;
      this.v2StackWin.setTitle(`Stack (${stack.length}) — top resolves first`);
    }
    const winGap = Math.min(62, stack.length > 1 ? 230 / (stack.length - 1) : 62);
    stack.forEach((obj, i) => {
      // CLASS: presentation fallback. EVERY minted ability/trigger stack object
      // borrows its SOURCE card's art — it has no crop of its own. This covers
      // BOTH the generic 'Triggered ability' (deferred_trigger) wrap AND an
      // own-minted ability whose template id is '<cardId>_<key>' style
      // (Astrologian's Planisphere, prowess, equip, …) — those have no entry in
      // assets/mtg/ under their own id. counters.source is the source INSTANCE id
      // (stamped by mintAbilityOnStack); resolve it to the source card's template
      // for art. Borrow only when the object's OWN art key has no crop (it's an
      // ability/trigger pseudo-entity) or it's the generic deferred wrap; a real
      // spell (entityId is a card that HAS art) keeps its own face. Procedural
      // frame remains the final fallback (MtgCardSprite) when the source has no
      // art either.
      // A stack object is an ability/trigger pseudo-entity when its template
      // isn't a real card of its own: either the generic deferred wrap, or a
      // lifted '<cardId>_<key>' id that baseCardKey strips to a different key
      // (artKeyFor !== entityId). A real spell keeps its own face. When it IS a
      // pseudo-entity and we can see its source, borrow the source card's art.
      const pres = pseudoPresentation(state, obj as MtgCardInstance);
      const artKey = pres.artKey;
      const sprite = new MtgCardSprite(obj as MtgCardInstance, cardDefOf(obj.entityId), artKey);
      sprite.scale.set(0.56);
      sprite.position.set(80 + i * winGap, 118); // window-local
      sprite.setGlow(i === stack.length - 1 ? COLORS.hoverGlow : null, 0.5); // top of stack
      // Targeted BY the top of stack (batch 9 L — a counterspell's victim):
      // the orange TARGETED outline reads the same on the stack as anywhere.
      if (this.stackTargetIds().has(obj.id)) sprite.setOutline('selected');
      // A deferred_trigger's frame/name is the generic "Triggered ability"; its
      // ART is the source card's (artKey) — but a cube card with no crop shows
      // procedural art, so the identity is still unclear. Banner the SOURCE name
      // above the card so you always know WHICH permanent triggered.
      if (artKey) {
        const srcName = pres.name;
        if (srcName) {
          const tag = new Text({
            text: srcName,
            style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 15, fontWeight: 'bold', fill: 0xffd27a, stroke: { color: 0x000000, width: 3 }, wordWrap: true, wordWrapWidth: MTG_CARD_W, align: 'center' }),
          });
          tag.anchor.set(0.5, 1);
          tag.position.set(0, -MTG_CARD_H / 2 - 4); // above the card face
          sprite.addChild(tag);
        }
      }
      sprite.eventMode = 'static';
      sprite.cursor = 'pointer';
      sprite.on('pointertap', (e: FederatedPointerEvent) => {
        this.tryCommitTarget(sprite.instanceId); // counterspell targets
        e.stopPropagation();
      });
      sprite.on('pointerover', () => this.queueInspect([obj as MtgCardInstance], 0, 0)); // preview pane position is fixed
      sprite.on('pointerout', () => this.unqueueInspect());
      // targeted-trigger pattern: minted awaiting its target choice
      if ((obj.counters as Record<string, unknown> | undefined)?.targetsPending === true) {
        const pending = new Text({
          text: '⌖ choosing target…',
          style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 16, fontWeight: 'bold', fill: 0xffd27a, stroke: { color: 0x000000, width: 3 } }),
        });
        pending.anchor.set(0.5, 0);
        pending.position.set(0, MTG_CARD_H / 2 + 4);
        sprite.addChild(pending);
      }
      this.stackSprites.push(sprite);
      this.v2StackWin!.content.addChild(sprite);
    });
  }

  private syncButtons(state: MState, actions: GameAction[]): void {
    const pass = passOffer(actions);
    const stackSize = (state.fields.stack || []).length;
    this.passButton.visible = pass !== undefined && this.inputEnabled && !this.targetBarOpen;
    this.passLabel.text = stackSize > 0 ? `Resolve ×${stackSize}` : 'Pass';

    // A pending declare-attackers/blockers CHOICE gates the confirm bar (not the
    // phase): while it's open the game is frozen — no pass — so the button must
    // stay live even at zero staged, where it submits the empty "decline" answer
    // ("No attacks" / "No blocks") to move combat along.
    const attackChoice = attackerChoiceId(actions) !== '';
    const blockChoice = blockerChoiceId(actions) !== '';
    let staged = 0;
    if (attackChoice) {
      staged = this.selectedAttackers.size;
      this.confirmButton.visible = this.inputEnabled;
      this.confirmLabel.text = staged > 0 ? `Attack: ${staged}` : 'No attacks';
    } else if (blockChoice) {
      staged = this.stagedBlocks.size;
      this.confirmButton.visible = this.inputEnabled;
      this.confirmLabel.text = staged > 0 ? `Defend: ${staged}` : 'No blocks';
    } else {
      this.confirmButton.visible = false;
    }
    if (attackChoice || blockChoice) {
      // Combat commit color language (item C): staged > 0 is a real CONFIRM
      // (green label + green wash) — distinct from target-chip toggling and
      // from the objective/aim-all buttons, neither of which commit anything.
      // staged === 0 is a real irreversible DECLINE ("No attacks"/"No
      // blocks") → bright red label, no wash.
      this.confirmLabel.style.fill = staged > 0 ? COLORS.confirmGreen : COLORS.declineBrightRed;
      this.confirmAccent.visible = staged > 0;
    } else {
      this.confirmAccent.visible = false;
    }
    if (this.combatCancelButton) {
      // combat staging replaces the pass buttons with confirm + cancel; cancel
      // only means something once there's a staged selection to clear
      const combatSel = this.confirmButton.visible;
      this.combatCancelButton.visible = combatSel && staged > 0;
      if (combatSel || this.targetBarOpen) {
        this.passButton.visible = false;
        this.passTurnButton.visible = false;
      } else {
        this.passTurnButton.visible = !this.targetBarOpen;
      }
    }

    // "Aim all" bulk toggle (item C redesign, was dogfood #9's sole objective
    // control): only while declaring attackers AND the defender actually has a
    // planeswalker to redirect toward, else it's noise. Labeled so it reads as
    // a CYCLER, not a commit — the per-attacker target chips are primary now.
    const pws = attackChoice ? this.opposingPlaneswalkers() : [];
    if (this.objectiveButton) {
      const show = attackChoice && this.inputEnabled && pws.length > 0;
      this.objectiveButton.visible = show;
      if (show) {
        // a stale objective (its PW died) reads as Player
        const pwEntity = this.attackObjective && pws.includes(this.attackObjective)
          ? findVisibleInstance(this.match.state, this.attackObjective)?.entityId
          : undefined;
        const name = pwEntity ? (cardDefOf(pwEntity)?.name ?? 'Planeswalker') : 'Player';
        this.objectiveLabel.text = `Aim all → ${name}`;
      }
    }

    // CHANNEL_MANA button: a player-level mana ability with no source to click.
    this.channelButton.visible =
      this.claimed('CHANNEL_MANA') && this.inputEnabled && !this.targetBarOpen
      && this.mode.kind !== 'target' && channelManaOffer(actions) !== undefined;
  }

  // ─── interactions ───────────────────────────────────────────────────────────

  /** Battlefield drop zone: the play surface (plus a little slack). */
  private inBattlefieldZone(x: number, y: number): boolean {
    return x > 390 && x < 1490 && y > 6 && y < 846;
  }


  private activateHandCard(card: MtgCardInstance, px: number, py: number): void {
    // Don't start a new cast while one is mid-flight (targeting / paying mana):
    // the current mode owns the board until it commits or cancels (#5).
    if (this.mode.kind !== 'none') return;
    const { actions } = this.match;
    const lands = landPlaysFor(actions, card.id);
    const groups = groupCasts(castsFor(actions, card.id));
    // cycling / channel / plot / foretell — fully composed; only CLAIMED types
    // (a stripped one routes to the fallback, never here).
    const alts = altPlaysFor(actions, card.id).filter(a => this.claimed(a.type));
    // ninjutsu: return an unblocked attacker to bring this ninja in attacking —
    // a combat-window hand play (claimed only during declare-blockers).
    const ninja = this.claimed('NINJUTSU') ? ninjutsuFrom(actions, card.id) : [];
    const singleAll = lands.length + groups.length + alts.length + ninja.length;
    // the common case — a plain land and nothing else: drop it instantly
    if (lands.length === 1 && singleAll === 1) {
      this.onIntent?.(lands[0]!);
      return;
    }
    if (singleAll === 0) return;
    // X and payment composition ride BETWEEN group choice and targeting
    const proceed = (g: CastGroup) =>
      this.askCastX(card, g, gx =>
        this.askCastPayment(card, gx, gp => this.enterCastGroup(gp, px, py - 40)));
    if (groups.length === 1 && singleAll === 1) {
      proceed(groups[0]!);
      return;
    }
    if (ninja.length > 0 && singleAll === ninja.length) {
      this.enterNinjutsu(card, ninja, px, py);
      return;
    }
    // several shapes (methods / options / faces / cycle / channel / ninjutsu):
    // pick one. A lone alt (cycle-only card) still opens the picker so the
    // DISCARD is deliberate — never auto-fired on a drop meant to cast.
    const landLabel = (a: GameAction): string => {
      const isBack = (a.payload as { face?: string } | undefined)?.face === 'back';
      const backName = behaviorOf(card).backFace ? cardDefOf(behaviorOf(card).backFace!)?.name : undefined;
      return isBack ? `Play ${backName ?? 'the back face'} (land side)` : `Play ${card.name} (land)`;
    };
    this.openPicker([
      ...lands.map(a => ({ label: landLabel(a), onPick: () => this.onIntent?.(a) })),
      ...groups.map(g => ({ label: this.castGroupLabel(card, g), onPick: () => proceed(g) })),
      ...alts.map(a => ({ label: this.altPlayLabel(card, a), onPick: () => this.onIntent?.(a) })),
      ...(ninja.length > 0 ? [{ label: 'Ninjutsu — return an attacker', onPick: () => this.enterNinjutsu(card, ninja, px, py) }] : []),
    ], px, py - 150);
  }

  /** Ninjutsu (CR 702.49): the ninja waits in hand while the player picks which
   *  unblocked attacker to return. The returnable attackers are the offers'
   *  returnIds — stage over them (green outline), CONFIRM submits the matching
   *  NINJUTSU `{ cardId, returnId }`. Reuses the cast target machine: offers is
   *  returnId → the composed NINJUTSU action. */
  private enterNinjutsu(card: MtgCardInstance, offers: GameAction[], px: number, py: number): void {
    const byReturn = new Map<string, GameAction>();
    for (const o of offers) {
      const rid = (o.payload as { returnId?: string } | undefined)?.returnId;
      if (typeof rid === 'string') byReturn.set(rid, o);
    }
    if (byReturn.size === 0) return;
    this.castingCardId = card.id; // the ninja stays at the drop point while staging
    this.enterTargetMode(byReturn, undefined, px, py - 40);
    this.sync();
  }

  /** Printed label for a cycling / channel / plot / foretell play in the drop
   *  picker. */
  private altPlayLabel(card: MtgCardInstance, a: GameAction): string {
    const b = behaviorOf(card);
    if (a.type === 'PLOT_CARD') {
      const cost = b.plot?.cost ? ` {${b.plot.cost}}` : '';
      return `Plot${cost} — exile, cast free later`;
    }
    if (a.type === 'FORETELL_CARD') {
      const cost = b.foretell?.exileCost ? ` {${b.foretell.exileCost}}` : '';
      return `Foretell${cost} — exile face down`;
    }
    // Channel's cost can be DYNAMIC (a function) — don't try to print it.
    if (a.type === 'CHANNEL_CARD') return 'Channel';
    const cyc = b.cycling;
    const sub = cyc?.search?.subtypes?.[0];
    const cost = cyc?.cost ? ` {${cyc.cost}}` : '';
    return sub ? `${sub}cycling${cost} — search a ${sub}` : `Cycling${cost} — draw a card`;
  }

  /** Printed names for a cast shape: method (alternateCosts), optional costs,
   *  the phyrexian all-life arm. */
  private castGroupLabel(card: MtgCardInstance, g: CastGroup): string {
    const behavior = behaviorOf(card);
    const parts: string[] = [];
    if (g.method !== '') parts.push(behavior.alternateCosts?.[g.method]?.name ?? g.method);
    else if (typeof (g.payment as { phyrexianLife?: unknown } | undefined)?.phyrexianLife === 'number') {
      parts.push(`pay ${(g.payment as { phyrexianLife: number }).phyrexianLife * 2} life (Phyrexian)`);
    }
    if (g.optionKey !== '') parts.push(behavior.optionalCosts?.options?.[g.optionKey]?.name ?? g.optionKey);
    return parts.length ? `Cast — ${parts.join(' + ')}` : 'Cast';
  }

  // ─── X composition (probe-driven: the guard is the cost oracle) ────────────

  private askCastX(card: MtgCardInstance, group: CastGroup, then: (g: CastGroup) => void): void {
    if (!/X/.test(behaviorOf(card).manaCost ?? '')) {
      then(group);
      return;
    }
    const values = this.feasibleXValues(group);
    if (values.length === 0) { then(group); return; } // guard will explain
    if (values.length === 1) { then(this.withCastX(group, values[0]!)); return; }
    this.openPicker(
      values.map(x => ({ label: `X = ${x}`, onPick: () => then(this.withCastX(group, x)) })),
      STAGE_W / 2, STAGE_H / 2
    );
  }

  /** Affordable X values, found by probing — payability after auto-tap is the
   *  guard's call, never re-derived client-side. Monotone: stop at the first
   *  rejection past a legal value. */
  private feasibleXValues(group: CastGroup): number[] {
    const rep = group.untargeted ?? [...group.byTarget.values()][0];
    if (!rep) return [];
    const out: number[] = [];
    for (let x = 0; x <= 20; x++) {
      const legal = this.match.probe({ ...rep, payload: { ...(rep.payload ?? {}), x } }) === null;
      if (legal) out.push(x);
      else if (out.length > 0) break;
    }
    return out;
  }

  private withCastX(group: CastGroup, x: number): CastGroup {
    const stamp = (a: GameAction): GameAction => ({ ...a, payload: { ...(a.payload ?? {}), x } });
    return {
      ...group,
      untargeted: group.untargeted ? stamp(group.untargeted) : undefined,
      byTarget: new Map([...group.byTarget].map(([t, a]) => [t, stamp(a)])),
    };
  }

  // ─── Payment composition (probe-validated, any count) ─────────────────────

  /** CR 601.2f-h: the PLAYER chooses which cards/permanents pay a spell's
   *  non-mana cost (pitch, sacrifice, discard, exile-from-yard, …), not just the
   *  engine's representative first-matching pick. Same probe-driven composer the
   *  ability path uses (shared ABILITY_PAY / swap-into-representative element
   *  test), now for casts and for ANY count — pick one at a time until the
   *  composed payment validates, then re-stamp the group. When there's no real
   *  choice (exactly as many legal candidates as the cost needs), keep the
   *  representative and skip the prompt. */
  private askCastPayment(card: MtgCardInstance, group: CastGroup, then: (g: CastGroup) => void): void {
    const payment = group.payment;
    if (!payment) { then(group); return; }
    const kind = MtgTable.CHOSEN_ID_KINDS.find(k => Array.isArray(payment[k]));
    const spec = kind ? MtgTable.ABILITY_PAY[kind] : undefined;
    if (!kind || !spec) { then(group); return; }
    const rep = payment[kind] as string[];
    const base = group.untargeted ?? [...group.byTarget.values()][0];
    if (!base) { then(group); return; }
    const stampProbe = (ids: string[]): GameAction =>
      ({ ...base, payload: { ...(base.payload ?? {}), payment: { ...payment, [kind]: ids } } });
    // A candidate is a legal ELEMENT if swapping it into the representative set
    // still validates — count- and filter-agnostic; the engine guard is the oracle.
    const legalElement = (id: string): boolean =>
      this.match.probe(stampProbe([id, ...rep.filter(r => r !== id)].slice(0, Math.max(1, rep.length)))) === null;
    const candidatePool = (): MtgCardInstance[] => (this.match.state.fields[spec.zone]?.[this.match.perspective] || [])
      .filter(c => c.id !== card.id && c.entityId !== '');
    // No meaningful choice (as many legal candidates as the cost consumes) →
    // keep the engine's representative, exactly as the old single-count path did.
    if (candidatePool().filter(c => legalElement(c.id)).length <= rep.length) { then(group); return; }
    const picked: string[] = [];
    const step = (): void => {
      if (picked.length > 0 && this.match.probe(stampProbe(picked)) === null) {
        then(this.withCastPayment(group, { ...payment, [kind]: picked }));
        return;
      }
      const pool = candidatePool().filter(c => !picked.includes(c.id) && legalElement(c.id));
      if (pool.length === 0) { then(group); return; } // nothing composable — safe fallback
      this.openPicker(
        pool.map(c => ({ label: `${spec.verb} ${c.name}`, card: c, onPick: () => { picked.push(c.id); step(); } })),
        STAGE_W / 2, STAGE_H / 2,
      );
    };
    step();
  }

  private withCastPayment(group: CastGroup, payment: Record<string, unknown>): CastGroup {
    const stamp = (a: GameAction): GameAction => ({ ...a, payload: { ...(a.payload ?? {}), payment } });
    return {
      ...group, payment,
      untargeted: group.untargeted ? stamp(group.untargeted) : undefined,
      byTarget: new Map([...group.byTarget].map(([t, a]) => [t, stamp(a)])),
    };
  }

  private enterCastGroup(group: ReturnType<typeof groupCasts>[number], fromX: number, fromY: number): void {
    const anyOffer = group.untargeted ?? [...group.byTarget.values()][0];
    this.castingCardId = ((anyOffer?.payload as { cardId?: string } | undefined)?.cardId) ?? null;
    if (group.targets.length === 0) {
      if (group.untargeted) this.submitCast(group.untargeted); // immediate (or pay-mana in full control)
      return;
    }
    this.enterTargetMode(group.byTarget, group.untargeted, fromX, fromY);
    // re-sync NOW so the casting card holds its drop point (the staging
    // branch in syncHand) instead of snapping home until the next update
    this.sync();
  }

  /** Targeted activation: clicks STAGE a target; CONFIRM commits. A spell
   *  that may also go untargeted confirms as such while nothing is staged. */
  private castingCardId: string | null = null;

  private enterTargetMode(offers: Map<string, GameAction>, untargeted: GameAction | undefined, fromX: number, fromY: number): void {
    // CLASS: false error feedback (Issue C) + auto-compose-never-auto-submit
    // (user decision 2026-07-10, see CLAUDE.md "UI language"). When the target
    // space has exactly ONE legal composition and there is no untargeted
    // alternative, COMPOSE it by PRE-STAGING the lone target — arrow aimed,
    // orange staged outline, CONFIRM enabled — but the player still commits it
    // explicitly. The host only ever sees the fully-composed action (no
    // reject-then-retry flash), and no cast ever fires without the human's
    // CONFIRM (an earlier revision auto-submitted here; that silently resolved
    // e.g. a pitched Force of Will the moment its payment was picked).
    const lone = offers.size === 1 && !untargeted ? [...offers.keys()][0]! : null;
    // Multi-target arity (dogfood batch 3 — Pest Infestation X=2 staged one):
    // enumerated offers stay SINGLES; `maxTargets` on them declares the spell's
    // arity ('x' resolves against the cast's chosen X riding the same payload).
    // TargetStage already models multi (min/max) — it was just never wired.
    const anyOffer = [...offers.values()][0]?.payload as { maxTargets?: number | 'x' | 'any'; minTargets?: number; x?: number } | undefined;
    const max = anyOffer?.maxTargets === 'x' ? Math.max(1, anyOffer?.x ?? 1)
        : anyOffer?.maxTargets === 'any' ? Math.max(1, offers.size) // "any number of targets" — every legal target may join
        : typeof anyOffer?.maxTargets === 'number' ? Math.max(1, anyOffer.maxTargets) : 1;
    // minTargets: exactly-two flows (Goblin Welder, "creature and planeswalker")
    // keep CONFIRM disabled until the full set is staged.
    const min = Math.min(Math.max(1, anyOffer?.minTargets ?? 1), max);
    const stage = new TargetStage({ validTargets: [...offers.keys()], min, max, onChange: () => this.dressTargetStage() });
    this.mode = {
      kind: 'target', offers, stage, ...(untargeted ? { untargeted } : {}), fromX, fromY,
      ...(this.castingCardId ? { castCardId: this.castingCardId } : {}),
    };
    this.castingCardId = null;
    this.arrow.show(fromX, fromY);
    this.confirmBar.show();
    if (lone) stage.toggle(lone); // pre-stage → dressTargetStage aims the arrow + enables CONFIRM
    this.refreshDress();
    this.dressTargetStage();
    // If the legal targets live off-board (graveyard/exile), the board has
    // nothing to click — surface them in a picker dialog.
    this.openTargetPicker();
  }

  private targetPosition(id: string): { x: number; y: number } | null {
    const perm = this.permSprites.get(id);
    if (perm) return { x: perm.x, y: perm.y };
    const panel = this.playerPanels.get(id);
    if (panel) return { x: panel.x, y: panel.position.y };
    const stackSprite = this.stackSprites.find(s => s.instanceId === id);
    if (stackSprite) {
      const lp = this.toLocal(stackSprite.getGlobalPosition());
      return { x: lp.x, y: lp.y };
    }
    return null;
  }

  private dressTargetStage(): void {
    if (this.mode.kind !== 'target') return;
    this.refreshDress(); // outlines track the staged id
    const stagedAll = this.mode.stage.staged;
    const staged = stagedAll[stagedAll.length - 1] ?? null; // arrow tracks the latest pick
    if (staged) {
      const pos = this.targetPosition(staged);
      if (pos) this.arrow.aim(pos.x, pos.y);
      // Multi-target spells label the running count so "up to X" reads as an
      // invitation to keep picking; CONFIRM commits at any n ≥ 1.
      const max = this.mode.stage.maxTargets;
      const label = max > 1 ? `CONFIRM (${stagedAll.length}/${max})` : 'CONFIRM';
      this.confirmBar.setConfirm(this.mode.stage.canConfirm, label);
    } else if (this.mode.untargeted) {
      this.confirmBar.setConfirm(true, 'CAST — NO TARGET');
    } else {
      this.confirmBar.setConfirm(false, 'CONFIRM');
    }
  }

  private confirmTarget(): void {
    if (this.mode.kind !== 'target') return;
    const { offers, stage, untargeted } = this.mode;
    const stagedAll = stage.staged;
    // Multi-target: compose the REAL declaration from any staged offer's base
    // payload with the full staged target list (the enumeration contract —
    // offers are singles, the client composes; the guard validates).
    const base = stagedAll.length > 0 ? offers.get(stagedAll[0]!) : untargeted;
    const intent = base && stagedAll.length > 1
        ? { ...base, payload: { ...(base.payload as Record<string, unknown>), targets: [...stagedAll] } } as GameAction
        : base;
    this.cancelMode();
    if (intent) this.submitCast(intent);
  }

  /** The single chokepoint for firing a composed cast/activation. In FULL
   *  control a CAST_SPELL is NOT auto-submitted (dogfood #5): it's held while the
   *  player taps their own mana sources, then committed by an explicit CAST. In
   *  smart mode (and for non-cast intents) it submits immediately, as before. */
  private submitCast(action: GameAction): void {
    if (this.manualCast && action.type === 'CAST_SPELL') { this.beginPayMana(action); return; }
    this.onIntent?.(action);
  }

  /** Enter manual pay-mana: stage the cast and swap in the CAST / CANCEL rail.
   *  Battlefield taps float mana while this is up; CANCEL leaves any mana floated
   *  (real MTG — mana in the pool stays), CAST fires the held action. */
  private beginPayMana(action: GameAction): void {
    // NO AUTOCAST in manual payment (batch 6 C): the held action is stamped
    // `poolsOnly`, so the ENGINE itself refuses to tap sources for it — CAST
    // arms (probe passes) only once the floating pools cover the cost. The
    // engine stays the affordability authority (restricted pools, hybrids).
    const cardId = (action.payload as { cardId?: string } | undefined)?.cardId;
    const manual = { ...action, payload: { ...(action.payload as Record<string, unknown> ?? {}), poolsOnly: true } } as GameAction;
    this.mode = { kind: 'payMana', action: manual, ...(cardId !== undefined ? { cardId } : {}) };
    const card = cardId ? findVisibleInstance(this.match.state, cardId) : null;
    const cost = card ? (cardDefOf(card.entityId)?.manaCost ?? '') : '';
    this.confirmBar.show();
    this.toast.show('Manual pay'); // batch 8 H — floating DURING the cast is supported, the long text was wrong
    this.sync(); // re-dress: hand glow off, staged card marked, CAST armed-or-gray
  }

  /** CAST arms only when the engine accepts the pools-only cast (batch 6 C —
   *  the disabled-until-armed language from the choice overlays, same rule). */
  private dressPayMana(): void {
    if (this.mode.kind !== 'payMana') return;
    const payable = this.match.probe(this.mode.action) === null;
    this.confirmBar.setConfirm(payable, 'CAST');
  }

  private commitPayMana(): void {
    if (this.mode.kind !== 'payMana') return;
    const action = this.mode.action;
    this.cancelMode(true); // committing — teardown only, no "cancelled" toast (batch 10 D)
    this.onIntent?.(action); // engine spends the floated mana first (CR 601.2g-h)
  }

  private bindPermanent(sprite: PermanentSprite): void {
    sprite.eventMode = 'static';
    sprite.cursor = 'pointer';
    sprite.on('pointerover', () => {
      const { state } = this.match;
      const card = sprite.card;
      // Hovering ANY member of an attachment pile inspects the WHOLE pile,
      // host first (batch 9 D: hovering an attachment used to show only
      // [attachment, host] — the SIBLING attachments were missing, so a
      // 2-attachment creature read (1/2) instead of (1/3)).
      const rootId = (card.counters?.attachedTo as string | undefined) || card.id;
      let root = card;
      for (const pid of [P1, P2]) {
        const h = (state.fields.battlefield[pid] || []).find(c => c.id === rootId);
        if (h) { root = h; break; }
      }
      const group: MtgCardInstance[] = [root];
      for (const pid of [P1, P2]) {
        for (const perm of state.fields.battlefield[pid] || []) {
          if (perm.counters?.attachedTo === root.id) group.push(perm);
        }
      }
      this.queueInspect(group, sprite.x, sprite.y < 380 ? sprite.y + 200 : sprite.y - 200);
    });
    sprite.on('pointerout', () => this.unqueueInspect());
    sprite.on('pointertap', (e: FederatedPointerEvent) => {
      e.stopPropagation();
      if (!this.inputEnabled) return;
      if (this.mode.kind === 'choicePick') {
        if (this.mode.ids.has(sprite.instanceId)) {
          const cb = this.mode.onPick;
          this.mode = { kind: 'none' };
          this.refreshDress();
          cb(sprite.instanceId);
        }
        return;
      }
      if (this.mode.kind === 'target') {
        this.tryCommitTarget(sprite.instanceId);
        return;
      }
      if (this.mode.kind === 'block') {
        const pair = blockPairs(this.match.actions).find(
          p => p.blockerId === (this.mode as { blockerId: string }).blockerId && p.attackerId === sprite.instanceId
        );
        if (pair) {
          this.stagedBlocks.set(pair.blockerId, pair.attackerId);
          this.cancelMode();
          this.sync();
        }
        return;
      }
      this.onPermanentTap(sprite);
    });
  }

  /** Arm select-from-battlefield for a pending choice: candidates outline
   *  green; a click hands the id back to the choice UI. Esc/right-click
   *  cancels back into the choice overlay. */
  enterChoiceFieldPick(ids: string[], onPick: (id: string) => void, onCancel: () => void): void {
    this.mode = { kind: 'choicePick', ids: new Set(ids), onPick, onCancel };
    this.refreshDress();
  }

  /** Opposing planeswalkers an attacker may be aimed at (CR 508.1): the
   *  defending player's planeswalkers on the battlefield, in board order.
   *  Empty ⇒ the attacker click handler is a plain attack-the-player toggle. */
  private opposingPlaneswalkers(): string[] {
    const defender = this.match.perspective === P1 ? P2 : P1;
    return (this.match.state.fields.battlefield[defender] || [])
      .filter(c => cardDefOf(c.entityId)?.types?.includes('planeswalker'))
      .map(c => c.id);
  }

  /** Aim one staged attacker at the current objective (validated to a PW still
   *  on board; falls back to the player if it left). */
  private aimAttacker(id: string): void {
    if (this.attackObjective && this.opposingPlaneswalkers().includes(this.attackObjective)) {
      this.attackerTargets.set(id, this.attackObjective);
    } else {
      this.attackerTargets.delete(id); // aim at the defending player
    }
  }

  /** "Aim all" bulk convenience (item C redesign, was the sole objective
   *  toggle — dogfood #9): cycle the shared objective through Player → each
   *  opposing planeswalker → Player, and RE-AIM every staged attacker at it.
   *  The PRIMARY per-attacker mechanism is now each attacker's own target chip
   *  (cycleAttackerTarget) — this button is only a fast way to set them all at
   *  once; a subsequent per-attacker chip click still overrides just that one. */
  private cycleAttackObjective(): void {
    const pws = this.opposingPlaneswalkers();
    if (pws.length === 0) { this.attackObjective = null; return; }
    const order: (string | null)[] = [null, ...pws];
    const idx = order.indexOf(this.attackObjective);
    this.attackObjective = order[(idx + 1) % order.length] ?? null;
    for (const aid of this.selectedAttackers) this.aimAttacker(aid);
    this.sync();
  }

  /** Per-attacker target toggle (item C redesign): cycle ONE staged
   *  attacker's target through {defending player, each opposing planeswalker}
   *  independently of every other attacker. This is the PRIMARY way to aim
   *  multiple attackers at different planeswalkers — driven by the target
   *  chip rendered on the attacker itself (dressPermanent → setTargetChip). */
  private cycleAttackerTarget(id: string): void {
    const pws = this.opposingPlaneswalkers();
    if (pws.length === 0) return;
    const order: (string | null)[] = [null, ...pws];
    const current = this.attackerTargets.get(id) ?? null;
    const idx = order.indexOf(current);
    const next = order[(idx + 1) % order.length] ?? null;
    if (next) this.attackerTargets.set(id, next);
    else this.attackerTargets.delete(id);
    this.sync();
  }

  private onPermanentTap(sprite: PermanentSprite): void {
    const { state, actions } = this.match;
    const id = sprite.instanceId;

    // manual pay-mana (dogfood #5): while a cast waits on the CAST rail, a click
    // on one of your sources TAPS it for mana (float it into the pool). One mana
    // option → tap; several (a dual land) → pick the colour. Nothing else on the
    // board is interactive in this mode — CAST / CANCEL live on the rail.
    if (this.mode.kind === 'payMana') {
      const taps = tapsFor(actions, id);
      if (taps.length === 1) this.onIntent?.(taps[0]!);
      else if (taps.length > 1) {
        this.openPicker(taps.map(t => {
          const key = (t.payload as Record<string, unknown>).abilityKey;
          return { label: typeof key === 'string' && key ? `Tap: ${key}` : 'Tap for mana', onPick: () => this.onIntent?.(t) };
        }), sprite.x, sprite.y - 90);
      }
      return;
    }

    // combat first: toggling beats tapping during the combat decision phases.
    // A click on the CARD BODY simply STAGES / UNSTAGES the attacker; it
    // starts out aimed at whatever the bulk "aim all" objective is (the
    // defending player by default). Once staged, its own target chip
    // (dressPermanent → setTargetChip → cycleAttackerTarget) lets it be
    // re-aimed independently of every other attacker (item C redesign).
    if (state.turnState.phaseId === 'combat_attackers' && attackerCandidates(actions).includes(id)) {
      if (this.selectedAttackers.has(id)) {
        this.selectedAttackers.delete(id);
        this.attackerTargets.delete(id);
      } else {
        this.selectedAttackers.add(id);
        this.aimAttacker(id);
      }
      this.sync();
      return;
    }
    if (state.turnState.phaseId === 'combat_blockers' && blockPairs(actions).some(p => p.blockerId === id)) {
      if (this.stagedBlocks.has(id)) {
        this.stagedBlocks.delete(id); // unstage on second tap
        this.sync();
        return;
      }
      this.mode = { kind: 'block', blockerId: id };
      this.arrow.show(sprite.x, sprite.y);
      this.refreshDress();
      return;
    }

    const taps = tapsFor(actions, id);
    const abilities = abilitiesFor(actions, id);
    const options: { label: string; onPick: () => void; dead?: boolean }[] = [];
    for (const tap of taps) {
      const key = (tap.payload as Record<string, unknown>).abilityKey;
      // Agatha grafts mana abilities onto counter-bearing creatures under keys
      // like `graft_<donor>_<k>` — those have no readable name, so keep them
      // generic rather than dumping the raw key.
      const granted = typeof key === 'string' && key.startsWith('graft_');
      options.push({ label: granted ? 'Tap for mana (granted)' : key ? `Tap: ${key}` : 'Tap for mana', onPick: () => this.onIntent?.(tap) });
    }
    // Group ability offers (targeted ones arm the arrow). A GRANTED ability
    // (Agatha's Soul Cauldron) rides on the recipient creature but its template
    // lives under the DONOR card — payload.grantedFrom — so group and name it by
    // the donor, not this permanent's own entityId.
    const byKey = new Map<string, { key: string; grantedFrom?: string; offers: GameAction[] }>();
    for (const offer of abilities) {
      const p = offer.payload as Record<string, unknown>;
      const key = String(p.abilityKey);
      const grantedFrom = typeof p.grantedFrom === 'string' ? p.grantedFrom : undefined;
      const groupId = `${grantedFrom ?? ''} ${key}`;
      const group = byKey.get(groupId) ?? { key, grantedFrom, offers: [] };
      group.offers.push(offer);
      byKey.set(groupId, group);
    }
    for (const { key, grantedFrom, offers } of byKey.values()) {
      const template = this.abilityTemplate(sprite.card, key, grantedFrom);
      const name = template?.name ?? key;
      options.push({
        label: grantedFrom ? `${name} (granted)` : name,
        onPick: () => {
          // A chosen-id ability cost (sacrifice / discard / tap creatures or
          // permanents / exile-from-graveyard): CR 601.2 — the PLAYER announces
          // which permanents or cards pay it. The engine offers a representative
          // payment; make the player compose the real one, THEN aim. Costs with
          // no such choice (mana, life, remove-a-counter, or none) activate
          // straight away.
          const cc = template?.costComponents as Record<string, unknown> | undefined;
          if (cc && MtgTable.CHOSEN_ID_KINDS.some(k => cc[k] !== undefined)) {
            this.composeAbilityPayment(offers, cc, sprite.x, sprite.y);
          } else {
            this.activateAbility(offers, sprite.x, sprite.y);
          }
        },
      });
    }
    // TURN_FACE_UP (CR 708.9): a face-down creature permanent may be turned up
    // by paying its real mana cost (self-contained — the engine auto-pays).
    const faceUp = this.claimed('TURN_FACE_UP') ? turnFaceUpFor(actions, id) : [];
    if (faceUp.length > 0) {
      const real = behaviorOf(sprite.card);
      const cost = real.manaCost ? ` — {${real.manaCost}}` : '';
      options.push({ label: `Turn face up${cost}`, onPick: () => this.onIntent?.(faceUp[0]!) });
    }
    // CAST_PREPARED_SPELL (MH3 prepare): a prepared permanent casts a copy of its
    // back-face spell. CAST_SPELL-shaped payload → the normal target/cast flow.
    const prepared = this.claimed('CAST_PREPARED_SPELL') ? preparedCastsFor(actions, id) : [];
    if (prepared.length > 0) {
      const spellName = cardDefOf(`${sprite.card.entityId}_spell`)?.name ?? 'prepared spell';
      options.push({ label: `Cast ${spellName}`, onPick: () => this.castPrepared(prepared, sprite.x, sprite.y) });
    }

    // abilities the permanent HAS but the host doesn't offer right now — show
    // them anyway so the tap-lands-then-activate flow is discoverable. OWN
    // permanents only: a click on an opponent's creature outside a targeting
    // mode must be silent (it used to auto-fire the can't-pay toast).
    const mine = [...(state.fields.battlefield[this.match.perspective] || []), ...(state.fields.command?.[this.match.perspective] || [])].some(c => c.id === id);
    const behavior = behaviorOf(sprite.card);
    if (mine) {
      // A permanent's OWN ability the host is already offering as a live row.
      // (byKey groups by `${grantedFrom ?? ''} ${key}` — own abilities have no
      // grantedFrom, so their offers live under the ` ${key}` group.)
      const offeredOwnKeys = new Set(
        [...byKey.values()].filter(g => g.grantedFrom === undefined).map(g => g.key));
      for (const [key, inline] of Object.entries(behavior.abilities ?? {})) {
        if (inline.activated === false || offeredOwnKeys.has(key)) continue;
        const template = this.abilityTemplate(sprite.card, key);
        const cost = template?.manaCost ? ` — {${template.manaCost}}` : '';
        options.push({
          dead: true,
          label: `✕ ${template?.name ?? key}${cost}`,
          onPick: () => this.toast.show(
            template?.manaCost
              ? `Can't pay {${template.manaCost}} right now (floating mana + untapped sources).`
              : 'Not activatable right now.'
          ),
        });
      }
    }
    const real = options.filter(o => !o.dead);
    if (real.length === 1 && options.length === 1) real[0]!.onPick();       // one live action: commit
    else if (options.length > 0) this.openPicker(options, sprite.x, sprite.y - 90); // menu (incl. ✕ teaching rows)
    else if (this.isFallbackSubject(id)) this.runFallback(id); // unclaimed offers on this permanent
  }

  /** Cast a prepared permanent's back-face spell (CAST_PREPARED_SPELL). The
   *  offers are CAST_SPELL-shaped (`{ sourceId, targets }`) — one shape, one
   *  group — so the normal target/cast flow drives them. Submits directly (the
   *  copy pays its own mana; no manual-pay staging). */
  private castPrepared(offers: GameAction[], fromX: number, fromY: number): void {
    const groups = groupCasts(offers);
    if (groups.length > 0) this.enterCastGroup(groups[0]!, fromX, fromY);
  }

  // Chosen-id ability-cost kinds the player must compose (CR 601.2), each with
  // the zone its candidates come from and the menu verb. mana / life /
  // removeSourceCounter are auto-paid and never appear here.
  private static readonly CHOSEN_ID_KINDS = ['tapCreatures', 'tapPermanents', 'sacrifice', 'returnToHand', 'discard', 'exileFromHand', 'exileFromGraveyard'] as const;
  private static readonly ABILITY_PAY: Record<string, { zone: 'battlefield' | 'hand' | 'graveyard'; verb: string }> = {
    tapCreatures: { zone: 'battlefield', verb: 'Tap' },
    tapPermanents: { zone: 'battlefield', verb: 'Tap' },
    sacrifice: { zone: 'battlefield', verb: 'Sacrifice' },
    returnToHand: { zone: 'battlefield', verb: 'Return' },
    discard: { zone: 'hand', verb: 'Discard' },
    exileFromHand: { zone: 'hand', verb: 'Exile' },
    exileFromGraveyard: { zone: 'graveyard', verb: 'Exile' },
  };

  /** CR 601.2: the PLAYER chooses which permanents/cards pay a chosen-id ability
   *  cost (which creatures to sacrifice / cards to discard / crew a Vehicle with
   *  / cards to exile from the yard). Probe-driven so the engine's guard stays
   *  the sole authority on legality (types, counts, crew power, source
   *  exclusion): offer legal candidates from the cost's zone, accumulate picks,
   *  and the moment the composed payment makes the ability submittable, re-stamp
   *  every target offer with it and hand off to aiming (or fire, if untargeted).
   *  Reuses openPicker — cancelling the menu abandons the whole activation with
   *  nothing submitted, no bespoke staging mode. */
  private composeAbilityPayment(offers: GameAction[], cc: Record<string, unknown>, fromX: number, fromY: number): void {
    const kind = MtgTable.CHOSEN_ID_KINDS.find(k => cc[k] !== undefined);
    if (!kind) { this.activateAbility(offers, fromX, fromY); return; }
    const { zone, verb } = MtgTable.ABILITY_PAY[kind]!;
    const source = String((offers[0]!.payload as Record<string, unknown>).sourceId ?? '');
    // Probe against an offer that already carries a legal target (if the ability
    // targets), so target legality never masks the payment question.
    const base = offers.find(o => ((o.payload as Record<string, unknown>).targets as string[] | undefined)?.length) ?? offers[0]!;
    const rep = (((base.payload as Record<string, unknown>).payment as Record<string, string[]> | undefined)?.[kind] ?? []);
    const stamp = (a: GameAction, ids: string[]): GameAction => ({
      ...a,
      payload: { ...(a.payload ?? {}), payment: { ...((a.payload as Record<string, unknown>)?.payment as Record<string, unknown> ?? {}), [kind]: ids } },
    });
    const picked: string[] = [];
    // A candidate is a legal ELEMENT if swapping it into the engine's
    // representative set still validates — count- and filter-agnostic. Crew is a
    // power THRESHOLD (any untapped creature qualifies); skip the swap there and
    // let the running total decide when the cost is paid.
    const legalElement = (id: string): boolean => {
      if (kind === 'tapCreatures') return true;
      const trial = [id, ...rep.filter(r => r !== id)].slice(0, Math.max(1, rep.length));
      return this.match.probe(stamp(base, trial)) === null;
    };
    const step = (): void => {
      if (picked.length > 0 && this.match.probe(stamp(base, picked)) === null) {
        this.activateAbility(offers.map(o => stamp(o, picked)), fromX, fromY);
        return;
      }
      const state = this.match.state;
      let pool = (state.fields[zone]?.[this.match.perspective] || [])
        .filter(c => c.entityId !== '' && c.id !== source && !picked.includes(c.id));
      pool = kind === 'tapCreatures'
        ? pool.filter(c => isCreatureNow(state, c) && !c.counters?.tapped)
        : pool.filter(c => legalElement(c.id));
      if (pool.length === 0) { this.toast.show('No legal way to pay this cost right now.'); return; }
      this.openPicker(
        pool.map(c => ({
          label: kind === 'tapCreatures' ? `Tap ${c.name} (${calculatePower(state, c)})` : `${verb} ${c.name}`,
          card: c,
          onPick: () => { picked.push(c.id); step(); },
        })),
        fromX, fromY,
      );
    };
    step();
  }

  /** Fire an ability from its (already payment-stamped) offers: aim with the
   *  arrow if it targets, else submit the bare offer. */
  private activateAbility(offers: GameAction[], fromX: number, fromY: number): void {
    const targeted = offers.filter(o =>
      Array.isArray((o.payload as Record<string, unknown>).targets)
      && ((o.payload as Record<string, unknown>).targets as string[]).length > 0);
    if (targeted.length === 0) { this.onIntent?.(offers[0]!); return; }
    const byTarget = new Map<string, GameAction>();
    for (const o of targeted) byTarget.set(((o.payload as Record<string, unknown>).targets as string[])[0]!, o);
    this.enterTargetMode(byTarget, undefined, fromX, fromY);
  }

  private abilityTemplate(card: MtgCardInstance, key: string, grantedFrom?: string): MtgCardDef | undefined {
    // A granted ability's lifted template lives under the DONOR card
    // (grantedFrom), not the permanent that currently wears it.
    return cardDefOf(`${grantedFrom ?? card.entityId}_${key}`);
  }

  private confirmCombat(): void {
    const { perspective, actions } = this.match;
    // Answer the combat pending choice via SUBMIT_CHOICE (empty set = decline).
    const attackId = attackerChoiceId(actions);
    const blockId = blockerChoiceId(actions);
    if (attackId) {
      // Per-attacker planeswalker objectives (attackers absent from the map hit
      // the defending player). Filter to still-staged attackers aimed at a
      // planeswalker that's still on the board, so a stale aim can't reach the guard.
      const pws = new Set(this.opposingPlaneswalkers());
      const attackTargets: Record<string, string> = {};
      for (const [aid, pwId] of this.attackerTargets) {
        if (this.selectedAttackers.has(aid) && pws.has(pwId)) attackTargets[aid] = pwId;
      }
      const answer = Object.keys(attackTargets).length > 0
        ? { attackerIds: [...this.selectedAttackers], attackTargets }
        : { attackerIds: [...this.selectedAttackers] };
      this.onIntent?.({ type: 'SUBMIT_CHOICE', playerId: perspective, payload: { choiceId: attackId, answer } });
      this.selectedAttackers.clear();
      this.attackerTargets.clear();
      this.attackObjective = null;
    } else if (blockId) {
      const blocks = [...this.stagedBlocks.entries()].map(([blockerId, attackerId]) => ({ blockerId, attackerId }));
      this.onIntent?.({ type: 'SUBMIT_CHOICE', playerId: perspective, payload: { choiceId: blockId, answer: { blocks } } });
      this.stagedBlocks.clear();
    }
  }

  /** A target click while a targeting mode is armed: STAGE it (no commit —
   *  the ConfirmBar owns the commit). */
  private tryCommitTarget(targetId: string): void {
    if (this.mode.kind !== 'target') return;
    this.mode.stage.toggle(targetId); // ignores illegal ids
  }

  /** HS-style combat lunge: the source permanent jabs toward its victim
   *  (a blocker, or the player panel for face damage) and recoils. Driven by
   *  DAMAGE_TARGET deltas -- non-battlefield sources no-op naturally. */
  combatLunge(sourceId: string, targetId: string, delayMs = 0): void {
    const src = this.permSprites.get(sourceId);
    if (!src || src.destroyed) return;
    const to = this.targetPosition(targetId);
    if (!to) return;
    const dx = to.x - src.x;
    const dy = to.y - src.y;
    const dist = Math.hypot(dx, dy) || 1;
    const mag = Math.min(0.45 * dist, 120);
    src.lunge((dx / dist) * mag, (dy / dist) * mag, delayMs, () => {
      if (!src.destroyed) this.fx.impactDust(to.x, to.y);
    });
  }

  private onGlobalTap(_e: FederatedPointerEvent): void {
    // picker dismissal lives on the dim's own pointerdown (same-click hazard)
  }

  private cancelMode(committing = false): void {
    if (this.mode.kind === 'choicePick') {
      const cb = this.mode.onCancel;
      this.mode = { kind: 'none' };
      this.refreshDress();
      cb();
      return;
    }
    // A targeted CAST parked its card at the drop point via syncHand's staging
    // branch (mode.castCardId). Once the mode clears, that card must be re-laid
    // into the hand fan — otherwise it strands in the playzone (dogfood: cancel
    // with Esc/right-click left the card on the board). Abilities stage no hand
    // card (castCardId undefined), so they need no re-sync.
    const wasStagingCast = this.mode.kind === 'target' && this.mode.castCardId !== undefined;
    const wasPaying = this.mode.kind === 'payMana';
    // Cancelling a manual cast keeps any floated mana IN THE POOL (real MTG —
    // the taps were real mana abilities); the cast alone is retracted. SAY so
    // (batch 8 I-4: silent kept-floats read as "my lands are stuck tapped") —
    // but NOT when the mode is being torn down by a successful CAST commit,
    // which is about to SPEND that mana (batch 10 D: the cancel toast fired
    // after every manual-pay cast).
    if (!committing && wasPaying && (this.match.state.counters.floating_mana[this.match.perspective] ?? '') !== '') {
      this.toast.show('Cast cancelled — floated mana stays in your pool');
    }
    this.carry.cancel(); // delegate syncs the hand fan back
    this.mode = { kind: 'none' };
    this.arrow.hide();
    this.confirmBar.hide();
    this.closePicker();
    this.hideInspector();
    this.refreshDress();
    // Re-lay the hand whenever the mode owned hand presentation: a parked
    // staging card returns home; a manual-pay cancel restores the dimmed +
    // input-locked hand (batch 8 I-3 — the dim used to stick).
    if (wasStagingCast || wasPaying) this.sync();
  }

  private refreshDress(): void {
    this.dressPayMana(); // CAST arms/grays as floats change (batch 6 C)
    for (const sprite of this.permSprites.values()) {
      this.dressPermanent(sprite, this.match.actions, this.match.perspective);
    }
    // player panels + stack thumbs as targets
    const stackTargets = this.stackTargetIds();
    for (const [pid, glow] of this.panelGlows) {
      glow.alpha = (this.mode.kind === 'target' && this.mode.offers.has(pid)) || stackTargets.has(pid) ? 0.6 : 0;
    }
    for (const sprite of this.stackSprites) {
      if (this.mode.kind === 'target' && this.mode.offers.has(sprite.instanceId)) {
        sprite.setGlow(COLORS.targetGlow, 0.8);
      }
    }
  }

  // ─── transient option picker ───────────────────────────────────────────────

  /** FULL-SCREEN mode picker (docs/interactions.md pattern 3): large option
   *  panels, a click SELECTS, the confirm pill below commits. `x`/`y` are
   *  ignored (kept for call-site stability). */
  // `card` on an option renders the actual card FACE above the label (payment
  // picks — crew taps, pitch exiles — are decisions about cards; a name-only
  // row hides the one thing the player is deciding about. Dogfood batch 3).
  private openPicker(options: { label: string; onPick: () => void; card?: MtgCardInstance }[], _x: number, _y: number): void {
    this.closePicker();
    this.hideInspector();
    this.unqueueInspect();
    const layer = new Container();
    const dim = new Graphics();
    dim.rect(0, 0, STAGE_W, STAGE_H).fill({ color: 0x030608, alpha: 0.6 });
    dim.eventMode = 'static';
    // Close on a FRESH press, not on tap: the click that OPENED the picker
    // (activation pointer-down) would otherwise deliver its tail tap to the
    // dim and instantly close it (same-click hazard).
    dim.on('pointerdown', (e: FederatedPointerEvent) => {
      e.stopPropagation();
      this.closePicker();
    });
    layer.addChild(dim);

    const title = new Text({
      text: 'Choose one',
      style: new TextStyle({ fontFamily: FONT_DISPLAY, fontSize: 26, fontWeight: 'bold', fill: COLORS.gold, letterSpacing: 2, stroke: { color: 0x000000, width: 4 } }),
    });
    title.anchor.set(0.5);
    title.position.set(STAGE_W / 2, 230);
    layer.addChild(title);

    let selected = -1;
    const hasFaces = options.some(o => o.card);
    const cardW = 250;
    const cardH = hasFaces ? 330 : 150;
    const gap = Math.min(290, (STAGE_W - 300) / Math.max(1, options.length));
    const frames: Graphics[] = [];

    // confirm pill (disabled until an option is selected)
    const confirm = new Container();
    const confirmBg = new Graphics();
    const drawConfirmBg = (enabled: boolean): void => {
      confirmBg.clear();
      confirmBg.rect(-115, -18, 230, 36).fill({ color: enabled ? 0x2e4a2e : FLAT.button });
      confirmBg.rect(-115, -18, 230, 36).stroke({ width: 1, color: enabled ? 0x58e06a : FLAT.buttonBorder });
    };
    drawConfirmBg(false);
    const confirmLabel = new Text({
      text: 'CONFIRM',
      style: new TextStyle({ fontFamily: FONT_DISPLAY, fontSize: 17, fontWeight: 'bold', fill: 0x9ef29b, letterSpacing: 2 }),
    });
    confirmLabel.anchor.set(0.5);
    const drawConfirm = (enabled: boolean): void => {
      drawConfirmBg(enabled);
      confirmLabel.style.fill = enabled ? 0x9ef29b : 0x9a9484;
      confirm.alpha = enabled ? 1 : 0.7;
      confirm.cursor = enabled ? 'pointer' : 'default';
    };
    confirm.addChild(confirmBg, confirmLabel);
    confirm.position.set(STAGE_W / 2, STAGE_H - 56); // reserved CONFIRM slot (batch 8 B+C+D)
    confirm.eventMode = 'static';
    confirm.on('pointerdown', (e: FederatedPointerEvent) => e.stopPropagation());
    confirm.on('pointertap', (e: FederatedPointerEvent) => {
      e.stopPropagation();
      if (selected < 0) return;
      const pick = options[selected]!;
      this.closePicker();
      pick.onPick();
    });
    drawConfirm(false);

    options.forEach((opt, i) => {
      const panel = new Container();
      const chrome = new Graphics();
      chrome.rect(-cardW / 2, -cardH / 2, cardW, cardH).fill({ color: FLAT.panelBg });
      chrome.rect(-cardW / 2, -cardH / 2, cardW, cardH).stroke({ width: 1, color: FLAT.buttonBorder });
      panel.addChild(chrome);
      const frame = new Graphics(); // selection stroke overlay
      frames.push(frame);
      const draw = (on: boolean): void => {
        frame.clear();
        if (on) frame.roundRect(-cardW / 2 - 3, -cardH / 2 - 3, cardW + 6, cardH + 6, 14).stroke({ width: 4, color: COLORS.selectedOutline });
      };
      draw(false);
      const t = new Text({
        text: opt.label,
        style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 16, fontWeight: 'bold', fill: COLORS.parchment, wordWrap: true, wordWrapWidth: cardW - 28, align: 'center' }),
      });
      t.anchor.set(0.5);
      if (opt.card) {
        const face = new MtgCardSprite(opt.card, cardDefOf(opt.card.entityId));
        face.scale.set(235 / MTG_CARD_H);
        face.position.set(0, -34);
        face.eventMode = 'none'; // panel owns the tap
        panel.addChild(face);
        t.position.set(0, cardH / 2 - 26);
      }
      panel.addChild(frame, t);
      panel.position.set(STAGE_W / 2 + (i - (options.length - 1) / 2) * gap, STAGE_H / 2 - 10);
      panel.eventMode = 'static';
      panel.cursor = 'pointer';
      panel.on('pointertap', (e: FederatedPointerEvent) => {
        e.stopPropagation();
        selected = i;
        frames.forEach((f, j) => {
          f.clear();
          if (j === i) f.roundRect(-cardW / 2 - 3, -cardH / 2 - 3, cardW + 6, cardH + 6, 14).stroke({ width: 4, color: COLORS.selectedOutline });
        });
        drawConfirm(true);
      });
      layer.addChild(panel);
    });

    // explicit CANCEL beside CONFIRM (dogfood #6): the dim-click dismissal is
    // undiscoverable, so an optional ability read as "confirm-only". Backs out
    // of the menu without committing anything.
    const cancel = new Container();
    const cancelBg = new Graphics();
    cancelBg.rect(-115, -18, 230, 36).fill({ color: FLAT.button });
    cancelBg.rect(-115, -18, 230, 36).stroke({ width: 1, color: FLAT.buttonBorder });
    const cancelLabel = new Text({
      text: 'CANCEL',
      style: new TextStyle({ fontFamily: FONT_DISPLAY, fontSize: 17, fontWeight: 'bold', fill: COLORS.parchment, letterSpacing: 2 }),
    });
    cancelLabel.anchor.set(0.5);
    cancel.addChild(cancelBg, cancelLabel);
    cancel.position.set(STAGE_W / 2 - 320, STAGE_H - 56); // reserved CANCEL slot
    cancel.eventMode = 'static';
    cancel.cursor = 'pointer';
    cancel.on('pointerdown', (e: FederatedPointerEvent) => e.stopPropagation());
    cancel.on('pointertap', (e: FederatedPointerEvent) => { e.stopPropagation(); this.closePicker(); });

    layer.addChild(confirm, cancel);
    this.pickerLayer.addChild(layer);
    // Fresh picker must be clickable IMMEDIATELY — see core/commitFrame.ts
    // (batch 6 A root-cause; this popup was the historic cast-dialog flake).
    commitFrame(this.app);
  }

  private closePicker(): void {
    this.pickerLayer.removeChildren().forEach(c => c.destroy({ children: true }));
  }
}
