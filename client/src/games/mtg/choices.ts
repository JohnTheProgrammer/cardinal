// ─── MTG pending-choice overlay ──────────────────────────────────────────────
// The engine freezes the game on a pending choice; this host renders a
// per-template UI that builds an `answer` payload, probes it, and submits.
// Templates are the DSL's choice vocabulary — anything unknown falls back to
// a best-effort decline so the game can't wedge (the totality law guarantees
// a satisfiable answer exists).

import { Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import type { EventMode } from 'pixi.js';
import { COLORS, FONT_BODY, FONT_DISPLAY, STAGE_H, STAGE_W } from '../../theme';
import { animateProps } from '../../core/tween';
import { MtgCardSprite } from './cardSprite';
import { mtgArt } from './art';
import type { MState, MtgCardInstance } from './engine';
import {
  behaviorOf, calculatePower, calculateToughness, cardDefOf, chooserOf, findVisibleInstance, hasKeyword,
  pseudoPresentation,
} from './engine';
import { MTG_CARD_H, MTG_CARD_W } from './cardSprite';
import { modalCardScale, bumpModalCardScale } from '../../ui/v2/uiPrefs';
import {
  MTG_CHOICE_FAMILIES,
  type OrderedPickSpec, type FixedSpec, type PartitionSpec, type DistributeSpec,
  type PaletteSpec, type NameSpec, type PickCount,
} from './choiceFamilies';

type Answer = Record<string, unknown>;

/** Staging bridge for the search family: grids report their legal sprites via
 *  `register` and route taps to `stage` instead of submitting; the family
 *  repaints outlines (green actionable → orange staged) and owns CONFIRM. */
type PoolMode = {
  staged: () => string | null;
  register: (id: string, apply: (o: 'select' | 'selected') => void) => void;
  stage: (card: MtgCardInstance, answer: Answer) => void;
};

/** The button-language color for a label (user ruling 2026-07-10, codified in
 *  client/CLAUDE.md "UI language"): CONFIRM = green, CANCEL (reversible undo) =
 *  dull red, DECLINE (irreversible choice) = bright red. Any other label keeps
 *  the neutral parchment fill. Centralizing it here means every button in this
 *  overlay obeys the language without per-call-site color threading. */
function verbColor(label: string): number {
  const v = label.trim().toUpperCase();
  if (v.startsWith('CONFIRM')) return COLORS.confirmGreen;
  if (v.startsWith('CANCEL')) return COLORS.cancelDullRed;
  if (v.startsWith('DECLINE')) return COLORS.declineBrightRed;
  return COLORS.parchment;
}

export class MtgChoiceOverlay extends Container {
  /** Wired by the controller: probe returns the engine's rejection or null. */
  onSubmit?: (answer: Answer) => void;
  probe?: (answer: Answer) => string | null;
  onToast?: (message: string) => void;

  private shownChoiceId: string | null = null;
  private shownSig: string | null = null;
  private selected = new Set<string>();
  /** In-progress selections PER CHOICE ID (batch 9 A): any update-driven
   *  overlay rebuild (an opponent's simultaneous-mulligan answer landing, a
   *  reconnect resync) must not wipe the picks a player is mid-way through —
   *  restore them whenever the SAME choice re-renders. Pruned on hide when
   *  the choice is no longer pending. */
  private selectionsByChoice = new Map<string, Set<string>>();
  /** Bridge to the table: arm select-from-battlefield for a choice (live-zone
   *  selection — no dim, no overlay picker). Wired by the controller. */
  onFieldPick?: (ids: string[], onPick: (id: string) => void, onCancel: () => void) => void;
  private lastState: MState | null = null;
  private lastChoice: MtgCardInstance | null = null;
  private lastOffers: Answer[] = [];
  /** Every card sprite the current overlay drew — the lazy-art refresh scans
   *  these for procedural faces whose real crop has since landed. */
  private builtSprites: MtgCardSprite[] = [];

  constructor() {
    super();
    this.visible = false;
    this.eventMode = 'static';
    this.zIndex = 900;
  }

  /** Deck-scoped preload misses opponent-zone cards (a networked match only
   *  preloads OUR deck) — their crops lazy-load AFTER the overlay drew its
   *  procedural fallback, and showChoice's same-signature short-circuit then
   *  kept the fallback forever (dogfood batch 12: Thoughtseize showing the
   *  opponent's hand artless). When a texture lands, rebuild the overlay iff
   *  any drawn face was procedural and its crop now exists. */
  refreshLazyArt(): void {
    if (!this.visible || !this.lastState || !this.lastChoice) return;
    if (!this.builtSprites.some(sp => sp.artProcedural && mtgArt.hasCrop(sp.artKey))) return;
    this.shownSig = ''; // bust the same-signature short-circuit
    this.showChoice(this.lastState, this.lastChoice, this.lastOffers);
  }

  hideChoice(): void {
    this.visible = false;
    this.builtSprites = [];
    this.alpha = 1; // clear any held peek fade (dogfood #13)
    this.eventMode = 'static'; // clear any peek pass-through so the next overlay blocks again
    this.shownChoiceId = null;
    this.shownSig = null;
    // drag-arrange registers overlay-level listeners; drop them with the UI
    this.removeAllListeners('pointermove');
    this.removeAllListeners('pointerup');
    this.removeAllListeners('pointerupoutside');
    this.removeAllListeners('wheel');
    if (this.gridKeyHandler) {
      window.removeEventListener('keydown', this.gridKeyHandler);
      this.gridKeyHandler = null;
    }
    this.removeChildren().forEach(c => c.destroy({ children: true }));
  }

  /** Dispose can destroy the overlay without a hideChoice() first (controller
   *  teardown); drop the window-level keydown listener so it can't fire on a
   *  dead overlay or pin its captured closure across a restart. */
  override destroy(options?: Parameters<Container['destroy']>[0]): void {
    if (this.gridKeyHandler) {
      window.removeEventListener('keydown', this.gridKeyHandler);
      this.gridKeyHandler = null;
    }
    super.destroy(options);
  }

  private gridKeyHandler: ((e: KeyboardEvent) => void) | null = null;

  /** Render (or keep) the UI for the head choice. `offers` are the engine-
   *  enumerated answers (may be empty — compose-style templates enumerate
   *  nothing). Idempotent while the choice AND its offer set are unchanged;
   *  re-renders when the offers grow/change (a first frame with no offers
   *  followed by the real enumerated answers, or a reveal-then-pick pool that
   *  fills step by step) so the UI can never lock to a stale empty fallback. */
  /** Sequential mulligans (batch 11 G — CR 103.4 turn order): the seat whose
   *  opening decision is QUEUED behind the starting player's sees an explicit
   *  waiting prompt with their own hand fanned for reading — not a dead table.
   *  Same dedup contract as showChoice (keyed on the waited-on choice id). */
  showMulliganWait(state: MState, waitingOn: MtgCardInstance, perspective: string): void {
    const sig = `wait|${waitingOn.id}`;
    if (this.shownChoiceId === waitingOn.id && this.shownSig === sig) return;
    this.hideChoice();
    this.shownChoiceId = waitingOn.id;
    this.shownSig = sig;
    this.visible = true;
    const dim = new Graphics();
    dim.rect(0, 0, STAGE_W, STAGE_H).fill({ color: 0x030608, alpha: 0.62 });
    this.addChild(dim);
    this.title('Opponent is choosing their opening hand');
    this.hintText('Mulligans go in turn order — you decide second. Your opening hand:');
    // Inert fan of the waiting seat's own hand (hover-to-front reading works;
    // nothing is tappable — there is no decision yet).
    this.cardRow(state.fields.hand[perspective] ?? [], STAGE_H / 2 + 30);
  }

  showChoice(state: MState, choice: MtgCardInstance, offers: Answer[] = []): void {
    const sig = `${choice.id}|${offers.map(o => JSON.stringify(o)).join(',')}`;
    if (this.shownChoiceId === choice.id && this.shownSig === sig) return;
    this.hideChoice();
    this.shownChoiceId = choice.id;
    this.shownSig = sig;
    // restore (or start) THIS choice's in-progress selection (batch 9 A)
    this.selected = this.selectionsByChoice.get(choice.id) ?? new Set();
    this.selectionsByChoice.set(choice.id, this.selected);
    // prune selections whose choices are gone (resolved/cancelled)
    const live = new Set((state.fields.pending_choices ?? []).map(c => c.id));
    for (const id of [...this.selectionsByChoice.keys()]) {
      if (!live.has(id)) this.selectionsByChoice.delete(id);
    }
    this.visible = true;
    this.lastState = state;
    this.lastChoice = choice;
    this.lastOffers = offers;

    const chooser = chooserOf(choice);
    const counters = (choice.counters ?? {}) as Record<string, unknown>;
    const template = choice.entityId;

    // PAY-OR-DECLINE (pattern 8): the effect stays visible on the stack; no
    // dim, no centered modal — accept/decline sit where the priority-pass
    // buttons live, replacing them for the duration of the decision.
    if (template === 'spell_stutter_pay') {
      this.button('Pay {2}', STAGE_W / 2 - 180, MtgChoiceOverlay.OPTION_BAND_Y, () => this.submit({ pay: true }), true);
      this.button("Don't pay\n(spell is countered)", STAGE_W / 2 + 180, MtgChoiceOverlay.OPTION_BAND_Y, () => this.submit({ pay: false }), true);
      return;
    }

    // choices answered by clicking LIVE battlefield entities keep the board
    // visible — the dim is only for non-live selections (hand/deck/graveyard)
    const dimmed = template !== 'manifold_mouse_combat_mode';
    if (dimmed) {
      const dim = new Graphics();
      dim.rect(0, 0, STAGE_W, STAGE_H).fill({ color: 0x030608, alpha: 0.62 });
      this.addChild(dim);
    }

    this.title(choice.name ?? choice.entityId);

    if (template === 'mulligan') this.renderMulligan(state, chooser);
    else if (template === 'opt_scry') this.renderScry(state, chooser);
    else if (template === 'sleight_of_hand_pick') this.renderPick(state, counters);
    else if (template === 'cleanup_discard') this.renderDiscard(state, chooser, (counters.excess as number) ?? 1);
    else if (template === 'order_triggers') this.renderOrderTriggers(counters);
    else if (template === 'screaming_nemesis_reflect') this.renderNemesis(state, chooser);
    else if (template === 'agathas_soul_cauldron_grant_target') this.renderGrantTarget(state, chooser);
    else if (template === 'manifold_mouse_combat_mode') this.renderManifold(state, chooser);
    else if (template === 'assign_combat_damage') this.renderAssignDamage(state, counters);
    else if (template === 'frantic_search_churn') this.renderFranticSearch(state, chooser);
    else if (template === 'ajani_nacatl_avenger_spare') this.renderAjaniSpare(state, chooser);
    else if (MTG_CHOICE_FAMILIES[template]) {
      const spec = MTG_CHOICE_FAMILIES[template]!;
      // Header source-art (dogfood: forest-typecycling / tutor search rendered a
      // text-only header with no art). A family renderer draws only its POOL; the
      // WHAT-is-searching card lives in the choice's source counter — surface it
      // through the same source-art resolution the stack sprites use. No-op when
      // the choice carries no source (renderSourceTag resolves nothing).
      this.renderSourceTag(state, counters);
      // Button-only families still show the cards the decision is ABOUT
      // (batch 9 E: the Bauble acknowledge posted a bare OK button — the
      // params-named revealed card never rendered; the context resolver only
      // ran on the GENERIC branch). Card-rendering families (orderedPick /
      // partition / distribute) draw their own subjects — no double-draw.
      if (spec.family === 'fixed' || spec.family === 'name' || spec.family === 'palette') {
        this.renderContextCards(state, choice, chooser);
      }
      if (spec.family === 'orderedPick') this.renderOrderedPick(state, chooser, counters, spec);
      else if (spec.family === 'fixed') this.renderFixed(state, chooser, counters, spec);
      else if (spec.family === 'partition') this.renderPartition(state, chooser, counters, spec);
      else if (spec.family === 'distribute') this.renderDistribute(state, chooser, counters, spec);
      else if (spec.family === 'palette') this.renderPalette(counters, spec);
      else if (spec.family === 'name') this.renderName(spec);
    }
    else {
      // Generic confirm/decline choices (Master of Death "pay 1 life?", etc.)
      // otherwise show no card — surface the SOURCE so the player sees what
      // triggered without hunting the graveyard (dogfood #14).
      this.renderSourceTag(state, counters);
      // …and the cards the decision is ABOUT: an entity the params name by id
      // (shockland's `land`) or a deck-top reveal opened to the chooser (surveil).
      // But ONLY when the offers themselves render no card grid — otherwise the
      // subject IS one of the offer cards and the context row double-draws it,
      // overlapping the grid (the Tishana "ability listed twice, once labeled,
      // once not" report). When the picker renders target CARDS, they are the
      // subjects; the context row is for the button-only families (surveil,
      // shockland pay-2-life) that render no pool of their own.
      const offersRenderCards = offers.some(o => this.answerCard(state, o) !== null);
      if (!offersRenderCards) this.renderContextCards(state, choice, chooser);
      this.renderGeneric(state, offers, chooser, cardDefOf(template)?.answerShape?.kind === 'find');
    }

    // PEEK (dogfood #13): a hold-to-peek control on any board-hiding choice, so
    // you can reference the field mid-decision without cancelling. Added last so
    // it sits above the dim + the choice's own widgets; releasing restores.
    if (dimmed) { this.addPeek(); this.addSizeControls(); }
  }

  /** Re-render the CURRENT choice at the live card-size pref (dogfood #8) — the
   *  overlay's card grids read modalCardScale(), so busting the dedup + replaying
   *  showChoice re-lays them out at the new size. */
  rescale(): void {
    if (!this.visible || !this.lastChoice || !this.lastState) return;
    const st = this.lastState, ch = this.lastChoice, of = this.lastOffers;
    this.shownChoiceId = null;
    this.shownSig = null;
    this.showChoice(st, ch, of);
  }

  /** Visible A− / A+ card-size control on the choice overlay (dogfood #8): the
   *  cards a choice shows are the modal-backdrop displays the resize is FOR, so
   *  surface the control right here (not only in the zone browser). Each tap
   *  bumps the persisted pref and re-lays the overlay out. */
  private addSizeControls(): void {
    const y = 44;
    const pct = new Text({
      text: `Cards ${Math.round(modalCardScale() * 100)}%`,
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 13, fontWeight: 'bold', fill: COLORS.parchment }),
    });
    pct.anchor.set(0.5);
    pct.position.set(170, y);
    this.addChild(pct);
    const mk = (label: string, x: number, delta: number): void => {
      const c = new Container();
      const g = new Graphics();
      g.rect(-20, -15, 40, 30).fill({ color: 0x3b3b41 });
      g.rect(-20, -15, 40, 30).stroke({ width: 1, color: 0x77777d });
      const t = new Text({ text: label, style: new TextStyle({ fontFamily: FONT_DISPLAY, fontSize: 16, fontWeight: 'bold', fill: COLORS.parchment }) });
      t.anchor.set(0.5);
      c.addChild(g, t);
      c.position.set(x, y);
      c.eventMode = 'static';
      c.cursor = 'pointer';
      c.on('pointertap', () => { bumpModalCardScale(delta); this.rescale(); });
      this.addChild(c);
    };
    mk('A−', 100, -0.15);
    mk('A+', 240, 0.15);
  }

  /** Toggle-to-peek (dogfood #13): click Peek to make the overlay SEE-THROUGH
   *  AND CLICK-THROUGH, so the board beneath is fully inspectable mid-decision —
   *  hover any field card for its full face, open the graveyard/exile/known
   *  chips to read hidden zones. Those board handlers were never input-gated;
   *  the overlay was simply eating their pointer events. While peeking we silence
   *  every overlay widget (alpha + eventMode 'none') EXCEPT the Peek button and
   *  set the overlay itself 'passive' — Pixi then hit-tests only the still-lit
   *  button and lets everything else fall through to the table container behind.
   *  Click Peek again to restore. Play actions stay governed by the table's own
   *  input gate, so peeking never lets you act out of turn. */
  private addPeek(): void {
    let peeking = false;
    const btn = this.button('👁 Peek', STAGE_W - 140, 44, () => {});
    btn.removeAllListeners('pointertap');
    btn.removeAllListeners('pointerover');
    btn.removeAllListeners('pointerout');
    const savedMode = new Map<Container, EventMode | undefined>();
    const apply = (): void => {
      for (const c of this.children) {
        if (c === btn) continue;
        if (peeking) {
          if (!savedMode.has(c)) savedMode.set(c, c.eventMode);
          c.alpha = 0.06;
          c.eventMode = 'none';
        } else {
          c.alpha = 1;
          c.eventMode = savedMode.get(c) ?? c.eventMode;
        }
      }
      if (!peeking) savedMode.clear();
      this.eventMode = peeking ? 'passive' : 'static';
      btn.alpha = 1;
    };
    btn.on('pointertap', e => { e.stopPropagation(); peeking = !peeking; apply(); });
  }

  // ─── shared bits ────────────────────────────────────────────────────────────

  private title(text: string): void {
    const t = new Text({
      text,
      style: new TextStyle({
        fontFamily: FONT_DISPLAY, fontSize: 26, fontWeight: 'bold', fill: COLORS.gold,
        letterSpacing: 2, stroke: { color: 0x000000, width: 4 }, wordWrap: true, wordWrapWidth: 1100, align: 'center',
      }),
    });
    t.anchor.set(0.5);
    t.position.set(STAGE_W / 2, 140);
    this.addChild(t);
  }

  private submit(answer: Answer): void {
    const rejection = this.probe?.(answer) ?? null;
    if (rejection) {
      this.onToast?.(rejection);
      return;
    }
    this.onSubmit?.(answer);
  }

  // THE VERB SLOTS (batch 5 C, enforced in EVERY pattern since batch 8 B+C+D):
  // CONFIRM / CANCEL / DECLINE sit at the SAME reserved positions in every
  // choice-modal pattern; OPTION arms live in the band ABOVE. One constant
  // set — a renderer inventing its own verb position is a bug.
  static readonly VERB_Y = STAGE_H - 56;
  static readonly SLOT_CONFIRM = STAGE_W / 2;
  static readonly SLOT_CANCEL = STAGE_W / 2 - 320;
  static readonly SLOT_DECLINE = STAGE_W / 2 + 320;
  static readonly OPTION_BAND_Y = STAGE_H - 110;

  /** The reserved slot X for a verb-labeled button, or null for option arms. */
  static verbSlotX(label: string): number | null {
    const l = label.trim();
    return /^confirm\b/i.test(l) ? MtgChoiceOverlay.SLOT_CONFIRM
      : /^cancel\b/i.test(l) ? MtgChoiceOverlay.SLOT_CANCEL
      : /^decline\b/i.test(l) ? MtgChoiceOverlay.SLOT_DECLINE : null;
  }

  private button(label: string, x: number, y: number, onTap: () => void, wide = false, labelColor?: number): Container {
    return this.verbButton(label, x, y, onTap, wide, labelColor).node;
  }

  /** A button with a DISABLED state (batch 6 B — closed-language rule: on
   *  every staged pattern the committing verb is visible FROM FIRST RENDER;
   *  before a valid selection it renders GRAYED and inert, never absent, so
   *  the user always knows the selection tap is not the executor). */
  private verbButton(label: string, x: number, y: number, onTap: () => void, wide = false, labelColor?: number):
    { node: Container; setEnabled: (on: boolean) => void; setLabel: (s: string) => void } {
    // STACKING TIERS (batch 5 — the fan's sortableChildren flipped the overlay
    // from insertion-order to zIndex-order and z0 buttons fell UNDER fan
    // cards, eating clicks; probe-proven on the mulligan KEEP): cards 0..n,
    // hovered card 450, BUTTONS 500 — a button always wins its own hit-test.
    const c = new Container();
    c.zIndex = 500;
    const w = wide ? 320 : 220;
    const g = new Graphics();
    const t = new Text({
      text: label,
      style: new TextStyle({ fontFamily: FONT_DISPLAY, fontSize: 16, fontWeight: 'bold', fill: labelColor ?? verbColor(label), wordWrap: true, wordWrapWidth: w - 24, align: 'center' }),
    });
    t.anchor.set(0.5);
    const paint = (enabled: boolean): void => {
      g.clear();
      g.rect(-w / 2, -17, w, 34).fill({ color: enabled ? 0x3b3b41 : 0x2a2a2e });
      g.rect(-w / 2, -17, w, 34).stroke({ width: 1, color: enabled ? 0x77777d : 0x48484d });
      t.style.fill = enabled ? (labelColor ?? verbColor(t.text)) : 0x6a6a70;
      c.eventMode = enabled ? 'static' : 'none';
      c.cursor = enabled ? 'pointer' : 'default';
      c.alpha = enabled ? 1 : 0.85;
      if (!enabled) c.scale.set(1); // never stuck mid-hover
    };
    c.addChild(g, t);
    c.position.set(x, y);
    c.on('pointertap', onTap);
    c.on('pointerover', () => c.scale.set(1.05));
    c.on('pointerout', () => c.scale.set(1));
    paint(true);
    this.addChild(c);
    return { node: c, setEnabled: paint, setLabel: (s: string) => { t.text = s; } };
  }

  private renderButtons(options: { label: string; answer: Answer }[]): void {
    // Verb-labeled arms take their RESERVED slots; everything else is an
    // OPTION arm in the band above (batch 8 B+C+D — this row used to float at
    // mid-stage and overlapped card bottoms on two-card picks).
    const verbs = options.filter(o => MtgChoiceOverlay.verbSlotX(o.label) !== null);
    const arms = options.filter(o => MtgChoiceOverlay.verbSlotX(o.label) === null);
    verbs.forEach(opt => this.button(opt.label, MtgChoiceOverlay.verbSlotX(opt.label)!, MtgChoiceOverlay.VERB_Y, () => this.submit(opt.answer), true));
    arms.forEach((opt, i) => {
      const x = STAGE_W / 2 + (i - (arms.length - 1) / 2) * 360;
      this.button(opt.label, x, MtgChoiceOverlay.OPTION_BAND_Y, () => this.submit(opt.answer), true);
    });
  }

  /** Art-key override for a card face: a minted pseudo-entity (a deferred_trigger
   *  / ability offered as a target — Tishana's "counter target ability") borrows
   *  its SOURCE card's art through THE shared resolver, so a target-picker entry
   *  never renders the blank generic ability frame. Real cards return undefined
   *  (own face). */
  private faceArt(card: MtgCardInstance): string | undefined {
    return this.lastState ? pseudoPresentation(this.lastState, card).artKey : undefined;
  }

  private cardRow(cards: MtgCardInstance[], y: number, onTap?: (card: MtgCardInstance, sprite: MtgCardSprite) => void): MtgCardSprite[] {
    const n = cards.length;
    // OVERLAP, DON'T SHRINK (batch 4 B — the UI pattern the earlier width-fit
    // sizing kept fighting): the row keeps a READABLE card size and, when the
    // row is width-bound, cards FAN with overlap — hover floats one to the
    // front (zIndex + scale bump below). The gap may squeeze to 28% of the
    // card width before we ever consider shrinking.
    // The row must never intrude into the button band (~y 906+): oversized
    // tappable cards EAT the buttons' clicks (batch 4 — the mulligan KEEP
    // button went dead under the fan). Height caps the scale; width only fans.
    const maxByBand = Math.max(0.6, (906 - y) / (MTG_CARD_H / 2 + 8));
    const scale = Math.min(Math.max(1, modalCardScale()), maxByBand);
    const cardW = MTG_CARD_W * scale;
    const fullGap = 170 * scale;
    const minGap = 0.28 * cardW;
    const gap = n > 1 ? Math.max(minGap, Math.min(fullGap, (1460 - cardW) / (n - 1))) : 0; // wide spread (batch 5 A)
    return cards.map((card, i) => {
      const sprite = new MtgCardSprite(card, cardDefOf(card.entityId), this.faceArt(card));
      this.builtSprites.push(sprite);
      sprite.scale.set(scale);
      sprite.position.set(STAGE_W / 2 + (i - (n - 1) / 2) * gap, y);
      sprite.zIndex = i; // fan order: later cards overlap earlier ones
      sprite.alpha = 0;
      animateProps(sprite, { alpha: 1 }, { duration: 200, delay: i * 40 });
      this.sortableChildren = true;
      // Hover-to-front is the fan's READING mechanic — every row gets it,
      // display-only included (batch 6 A: gating it on onTap was a batch-4
      // over-fix that killed mulligan hover). The batch-4 click-eater this
      // gate guarded against is dead twice over: the band cap keeps rows out
      // of the button band, and the STACKING TIERS (buttons 500 > hover 450)
      // make buttons win every hit-test regardless (scenario F guards it).
      sprite.eventMode = 'static';
      sprite.on('pointerover', () => { sprite.zIndex = 450; sprite.scale.set(scale * 1.08); });
      sprite.on('pointerout', () => { sprite.zIndex = i; sprite.scale.set(scale); });
      if (onTap) {
        sprite.cursor = 'pointer';
        sprite.on('pointertap', () => onTap(card, sprite));
      }
      this.addChild(sprite);
      return sprite;
    });
  }

  // ─── per-template UIs ───────────────────────────────────────────────────────

  private renderMulligan(state: MState, chooser: string): void {
    const hand = state.fields.hand[chooser] || [];
    const bottomCount = (state.counters.mulligans_taken?.[chooser] as number | undefined) ?? 0;
    const needBottom = bottomCount > 0;

    // London rule made explicit: after N mulligans, keeping means choosing N
    // cards to put on the bottom — say so, and count the picks live
    if (needBottom) {
      const hint = new Text({
        text: `London mulligan ×${bottomCount}: CLICK ${bottomCount} card(s) to put on the BOTTOM of your library, then Keep.`,
        style: new TextStyle({
          fontFamily: FONT_BODY, fontSize: 17, fontWeight: 'bold', fill: 0xffd27a,
          stroke: { color: 0x000000, width: 3 }, wordWrap: true, wordWrapWidth: 1000, align: 'center',
        }),
      });
      hint.anchor.set(0.5);
      hint.position.set(STAGE_W / 2, 190);
      this.addChild(hint);
    }

    const keepLabel = (): string =>
      needBottom ? `Keep (${this.selected.size}/${bottomCount} to bottom)` : 'Keep this hand';

    this.cardRow(hand, STAGE_H / 2 - 40, needBottom ? (card, sprite) => {
      if (this.selected.has(card.id)) {
        this.selected.delete(card.id);
        sprite.setOutline(null);
      } else if (this.selected.size < bottomCount) {
        this.selected.add(card.id);
        sprite.setOutline('selected'); // orange-red = staged (outline language)
      } else {
        this.onToast?.(`Already ${bottomCount} selected — unselect one first.`);
      }
      refreshKeep();
    } : undefined);

    const keepButton = this.verbButton(keepLabel(), MtgChoiceOverlay.SLOT_CONFIRM, MtgChoiceOverlay.VERB_Y, () => {
      if (needBottom && this.selected.size !== bottomCount) {
        this.onToast?.(`Select ${bottomCount} card(s) to put on the bottom first.`);
        return;
      }
      this.submit({ keep: true, bottom: [...this.selected] });
    }, true);
    // London bottoming: Keep is visible but GRAYED until N cards are chosen
    // (batch 6 B); a plain keep (no bottoming) is enabled from the start.
    keepButton.setEnabled(!needBottom);
    const refreshKeep = (): void => {
      keepButton.setLabel(keepLabel());
      keepButton.setEnabled(!needBottom || this.selected.size === bottomCount);
    };
    this.button('Mulligan (redraw 7)', MtgChoiceOverlay.SLOT_CONFIRM, MtgChoiceOverlay.OPTION_BAND_Y, () => this.submit({ mulligan: true }), true);
  }

  private renderScry(state: MState, chooser: string): void {
    // the scried card is revealed to the chooser — it's the visible deck top
    const top = (state.fields.deck[chooser] || [])[0];
    if (top && top.entityId !== '') this.cardRow([top], STAGE_H / 2 - 40);
    this.renderButtons([
      { label: 'Keep on top', answer: { toBottom: false } },
      { label: 'Put on the bottom', answer: { toBottom: true } },
    ]);
  }

  private renderPick(state: MState, counters: Record<string, unknown>): void {
    const ids = [counters.first, counters.second].filter((v): v is string => typeof v === 'string');
    const chooser = chooserOf({ counters } as unknown as MtgCardInstance);
    const cards = ids
      .map(id => (state.fields.deck[chooser] || []).find(c => c.id === id))
      .filter((c): c is MtgCardInstance => c !== undefined && c.entityId !== '');
    if (cards.length > 0) {
      this.stageCardRow(cards, STAGE_H / 2 - 40, card => ({ toHand: card.id }));
      return;
    }
    // cards not visible (shouldn't happen — they're revealed); offer by id
    this.renderButtons(ids.map(id => ({ label: `Take ${id}`, answer: { toHand: id } })));
  }

  private renderDiscard(state: MState, chooser: string, excess: number): void {
    const hand = state.fields.hand[chooser] || [];
    this.cardRow(hand, STAGE_H / 2 - 40, (card, sprite) => {
      if (this.selected.has(card.id)) {
        this.selected.delete(card.id);
        sprite.setOutline(null);
      } else if (this.selected.size < excess) {
        this.selected.add(card.id);
        sprite.setOutline('selected'); // orange-red = staged (outline language)
      }
    });
    this.button(`Discard ${excess} selected`, MtgChoiceOverlay.SLOT_CONFIRM, MtgChoiceOverlay.VERB_Y, () => {
      if (this.selected.size !== excess) {
        this.onToast?.(`Select exactly ${excess} card(s).`);
        return;
      }
      this.submit({ discard: [...this.selected] });
    }, true);
  }

  private renderOrderTriggers(counters: Record<string, unknown>): void {
    type TriggerAction = { type: string; payload?: Record<string, unknown> };
    let groups: TriggerAction[][] = [];
    try {
      groups = JSON.parse((counters.groups as string) ?? '[]') as TriggerAction[][];
    } catch {
      groups = [];
    }
    if (groups.length === 0) {
      this.renderButtons([{ label: 'Confirm', answer: { order: [] } }]);
      return;
    }

    // Best-effort label from a group's first action: name whatever card the
    // payload references, else show the raw action type.
    const nameOf = (id: unknown): string | null => {
      if (typeof id !== 'string') return null;
      const direct = cardDefOf(id)?.name;
      if (direct) return direct;
      // instance ids often embed the template ('<template>_..._<n>')
      const parts = id.split('_');
      for (let cut = parts.length; cut >= 1; cut--) {
        const def = cardDefOf(parts.slice(0, cut).join('_'));
        if (def) return def.name;
      }
      return null;
    };
    // Resolve a SOURCE INSTANCE id (e.g. 'p1_main_card_5') to its card name via
    // the live state — instance ids don't embed the template, so nameOf's split
    // heuristic can't. Mirrors the stack sprite's findVisibleInstance resolution.
    const nameOfInstance = (id: unknown): string | null => {
      if (typeof id !== 'string' || !this.lastState) return null;
      const inst = findVisibleInstance(this.lastState, id);
      return inst ? (cardDefOf(inst.entityId)?.name ?? null) : null;
    };
    // Humanise a raw trigger key ('etb_bottom' → 'Etb bottom') — a last-resort
    // descriptor when a trigger carries no authored label or ability name.
    const humanizeKey = (k: unknown): string | null => {
      if (typeof k !== 'string' || !k) return null;
      const s = k.replace(/_/g, ' ').trim();
      return s ? s.charAt(0).toUpperCase() + s.slice(1) : null;
    };
    const labelOf = (group: TriggerAction[], i: number): string => {
      // Every group mints a stack object (a deferred_trigger wrap, or its own
      // ability) that stamps counters.source = the SOURCE instance. Find the
      // stack-placed entity (as the engine's firingMintsOwnStackObject does),
      // not just group[0], so a firing with pre-mint actions still labels right.
      const stackPlace = group.find(a => a.type === 'PLACE_ENTITY'
        && (a.payload as { toField?: string } | undefined)?.toField === 'stack');
      const ent = (stackPlace?.payload as { entity?: { entityId?: string; counters?: Record<string, unknown> } } | undefined)?.entity;
      const sourceName = nameOfInstance(ent?.counters?.source); // "Endurance"
      // WHICH of the source's triggers this is: an own-minted ability names
      // itself (its def name); a deferred wrap carries the engine-stamped
      // authored label, else the humanised trigger key. Pair it with the source
      // so two triggers of one card read distinctly instead of "Endurance" ×2.
      const ownName = ent?.entityId && ent.entityId !== 'deferred_trigger'
        ? cardDefOf(ent.entityId)?.name : undefined;
      const desc = ownName
        ?? (ent?.counters?.triggerLabel as string | undefined)
        ?? humanizeKey(ent?.counters?.triggerKey);
      if (sourceName && desc) {
        // avoid "Endurance — Endurance: …" when the descriptor already names the card
        return desc.toLowerCase().includes(sourceName.toLowerCase()) ? desc : `${sourceName} — ${desc}`;
      }
      if (sourceName) return sourceName;
      if (desc) return desc;
      const a = group[0];
      if (!a) return `Trigger ${i + 1}`;
      const p = a.payload ?? {};
      return nameOf(p.sourceTemplateId) ?? nameOf(p.entityId) ?? nameOf(p.cardId)
        ?? nameOf(ent?.entityId) ?? a.type;
    };

    // DRAG-ARRANGE (pattern 5): drag the triggers into position. RIGHTMOST
    // resolves FIRST (it goes on top of the stack), leftmost last.
    const hint = new Text({
      text: '⟵ resolves last        drag to arrange        resolves first ⟶',
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 15, fill: COLORS.parchment, align: 'center' }),
    });
    hint.anchor.set(0.5);
    hint.position.set(STAGE_W / 2, 200);
    this.addChild(hint);

    // arrangement[k] = group index sitting in slot k (slot 0 = leftmost).
    // Submit order = arrangement as-is: order[0] is enqueued first → bottom
    // of the stack → resolves LAST, exactly the leftmost slot's promise.
    const arrangement: number[] = groups.map((_, i) => i);
    const slotW = Math.min(320, (STAGE_W - 400) / Math.max(1, groups.length - 1) || 320);
    const baseX = STAGE_W / 2 - ((groups.length - 1) / 2) * slotW;
    const rowY = STAGE_H / 2 - 20;
    const slotX = (k: number): number => baseX + k * slotW;

    const panels = groups.map((g, i) => {
      const panel = new Container();
      const frame = new Graphics();
      frame.roundRect(-130, -55, 260, 110, 12).fill({ color: 0x181524, alpha: 0.98 });
      frame.roundRect(-130, -55, 260, 110, 12).stroke({ width: 2, color: COLORS.gold, alpha: 0.7 });
      const t = new Text({
        text: labelOf(g, i),
        style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 15, fontWeight: 'bold', fill: COLORS.parchment, wordWrap: true, wordWrapWidth: 232, align: 'center' }),
      });
      t.anchor.set(0.5);
      panel.addChild(frame, t);
      panel.position.set(slotX(arrangement.indexOf(i)), rowY);
      panel.eventMode = 'static';
      panel.cursor = 'grab';
      this.addChild(panel);
      return panel;
    });

    const settle = (except?: number): void => {
      arrangement.forEach((groupIdx, k) => {
        if (groupIdx === except) return;
        animateProps(panels[groupIdx]!, { x: slotX(k), y: rowY }, { duration: 160 });
      });
    };

    let dragging: number | null = null;
    panels.forEach((panel, i) => {
      panel.on('pointerdown', (e) => {
        e.stopPropagation();
        dragging = i;
        panel.zIndex = 10;
        this.sortableChildren = true;
      });
    });
    this.on('pointermove', e => {
      if (dragging === null) return;
      const p = this.toLocal(e.global);
      const panel = panels[dragging]!;
      panel.position.set(p.x, rowY - 14);
      // reorder live: the dragged panel claims the nearest slot
      const want = Math.max(0, Math.min(groups.length - 1, Math.round((p.x - baseX) / slotW)));
      const at = arrangement.indexOf(dragging);
      if (want !== at) {
        arrangement.splice(at, 1);
        arrangement.splice(want, 0, dragging);
        settle(dragging);
      }
    });
    const drop = (): void => {
      if (dragging === null) return;
      const panel = panels[dragging]!;
      panel.zIndex = 0;
      dragging = null;
      settle();
      void panel;
    };
    this.on('pointerup', drop);
    this.on('pointerupoutside', drop);

    this.button('CONFIRM ORDER', MtgChoiceOverlay.SLOT_CONFIRM, MtgChoiceOverlay.VERB_Y,
      () => this.submit({ order: arrangement }), true);
  }

  private renderNemesis(state: MState, chooser: string): void {
    // "deals that much damage to any OTHER target" — offer players + creatures
    const options: { label: string; answer: Answer }[] = state.players.map(pid => ({
      label: pid === chooser ? `${pid} (you)` : pid,
      answer: { target: pid },
    }));
    this.renderButtons(options.slice(0, 3));
    // creatures as a clickable row (probe rejects illegal ones)
    const creatures: MtgCardInstance[] = [];
    for (const pid of state.players) {
      for (const perm of state.fields.battlefield[pid] || []) {
        if (behaviorOf(perm).types.includes('creature')) creatures.push(perm);
      }
    }
    if (creatures.length > 0) {
      this.stageCardRow(creatures.slice(0, 8), STAGE_H / 2 - 40, card => ({ target: card.id }));
    }
  }

  /** Agatha's Soul Cauldron reflexive counter: "put a +1/+1 counter on target
   *  creature you control." No enumerated answers (a stamped-target reflexive,
   *  like Faebloom's snap), so the client drives the pick: click one of your
   *  creatures on the battlefield, submit `{ target }`. Auto-answers when the
   *  only legal target is forced; falls back to a card row without the bridge. */
  private renderGrantTarget(state: MState, chooser: string): void {
    const mine = (state.fields.battlefield[chooser] || []).filter(perm => behaviorOf(perm).types.includes('creature'));
    if (mine.length === 0) return; // totality law guarantees one exists when posted
    // A single legal target AUTO-COMPOSES but never auto-submits (user decision
    // 2026-07-10, revising the earlier auto-submit): stage the forced pick and
    // require an explicit CONFIRM, so the player always sees + commits the target
    // themselves. We compose only when the pick probes clean (an internal
    // auto-attempt must never toast — Issue C); otherwise fall through to manual.
    if (mine.length === 1 && (this.probe?.({ target: mine[0]!.id }) ?? null) === null) {
      this.stageForcedTarget(mine[0]!, { target: mine[0]!.id }, 'Put a +1/+1 counter — confirm the target');
      return;
    }
    if (this.onFieldPick) {
      this.removeChildren().forEach(c => c.destroy({ children: true }));
      this.title('Put a +1/+1 counter — click a creature you control');
      this.onFieldPick(
        mine.map(m => m.id),
        id => {
          const card = mine.find(m => m.id === id);
          if (card) this.stageForcedTarget(card, { target: id }, 'Put a +1/+1 counter — confirm the target');
          else this.submit({ target: id });
        },
        () => { if (this.lastState && this.lastChoice) this.showChoice(this.lastState, this.lastChoice); },
      );
    } else {
      this.stageCardRow(mine.slice(0, 8), STAGE_H / 2 - 40, card => ({ target: card.id }));
    }
  }

  /** Auto-COMPOSE-but-STAGE a single forced pick (user decision 2026-07-10): the
   *  one legal target is shown STAGED (orange, the staging-outline language) with
   *  an explicit green CONFIRM — never auto-submitted. This is the reusable
   *  "one legal option, but the human still commits it" surface. */
  private stageForcedTarget(card: MtgCardInstance, answer: Answer, titleText = 'Confirm the target'): void {
    this.removeChildren().forEach(c => c.destroy({ children: true }));
    this.title(titleText);
    const [sprite] = this.cardRow([card], STAGE_H / 2 - 40, () => this.submit(answer));
    // Mark the lone candidate as STAGED (orange 'selected' outline), matching the
    // affordance language (orange-red = part of a staged target set).
    sprite?.setOutline('selected');
    this.button('CONFIRM', MtgChoiceOverlay.SLOT_CONFIRM, MtgChoiceOverlay.VERB_Y, () => this.submit(answer), true, COLORS.confirmGreen);
  }

  /** Tap-to-STAGE card row + green CONFIRM (batch 5 D — the confirmation is
   *  the ONLY executor, never the target select): taps toggle the staged card
   *  (orange outline), CONFIRM commits. Every pick-a-card family that used to
   *  submit on first tap routes through here. */
  private stageCardRow(cards: MtgCardInstance[], y: number, answerOf: (card: MtgCardInstance) => Answer): void {
    let staged: MtgCardInstance | null = null;
    // CONFIRM visible from FIRST RENDER, disabled until a card is staged
    // (batch 6 B — a late-appearing confirm reads as "my tap commits").
    const confirm = this.verbButton('CONFIRM', STAGE_W / 2, STAGE_H - 56,
      () => { if (staged) this.submit(answerOf(staged)); }, true);
    confirm.setEnabled(false);
    const sprites: MtgCardSprite[] = this.cardRow(cards, y, (card, sprite) => {
      staged = staged?.id === card.id ? null : card;
      sprites.forEach(sp => { if (!sp.destroyed) sp.setOutline(null); });
      if (staged) sprite.setOutline('selected');
      confirm.setEnabled(staged !== null);
    });
  }

  /** Manifold Mouse: pick the MODE from buttons, then the Mouse by clicking
   *  it ON THE BATTLEFIELD (select-from-live-zone — candidates outline green,
   *  no dim, no name lists). Falls back to labeled buttons if the field-pick
   *  bridge isn't wired. */
  private renderManifold(state: MState, chooser: string): void {
    const mice = (state.fields.battlefield[chooser] || []).filter(perm =>
      (behaviorOf(perm).subtypes ?? []).includes('Mouse'));
    const pickEntity = (mode: 'doubleStrike' | 'trample'): void => {
      if (mice.length === 1) {
        // One legal Mouse: auto-COMPOSE the (mode, target) but STAGE + require an
        // explicit CONFIRM — never auto-submit (user decision 2026-07-10).
        this.stageForcedTarget(mice[0]!, { mode, target: mice[0]!.id },
          `${mode === 'doubleStrike' ? 'Double strike' : 'Trample'} — confirm the target`);
        return;
      }
      if (!this.onFieldPick) {
        // no bridge (shouldn't happen) — legacy labeled buttons
        mice.slice(0, 4).forEach((mouse, i) => {
          this.button(`${mode} → ${mouse.name}`, STAGE_W / 2 + (i - 1.5) * 300, STAGE_H / 2 + 120,
            () => this.submit({ mode, target: mouse.id }), true);
        });
        return;
      }
      // swap the buttons for an instruction line; the board does the rest
      this.removeChildren().forEach(c => c.destroy({ children: true }));
      this.title(`${mode === 'doubleStrike' ? 'Double strike' : 'Trample'} — click a Mouse on the battlefield (Esc to change mode)`);
      this.onFieldPick(
        mice.map(m => m.id),
        id => {
          const mouse = mice.find(m => m.id === id);
          if (mouse) this.stageForcedTarget(mouse, { mode, target: id }, `${mode === 'doubleStrike' ? 'Double strike' : 'Trample'} — confirm the target`);
          else this.submit({ mode, target: id });
        },
        () => {
          // cancelled — back to the mode buttons
          this.shownChoiceId = null;
          if (this.lastState && this.lastChoice) this.showChoice(this.lastState, this.lastChoice);
        }
      );
    };
    this.button('Double strike', STAGE_W / 2 - 180, MtgChoiceOverlay.OPTION_BAND_Y, () => pickEntity('doubleStrike'), true);
    this.button('Trample', STAGE_W / 2 + 180, MtgChoiceOverlay.OPTION_BAND_Y, () => pickEntity('trample'), true);
  }

  private renderAssignDamage(state: MState, counters: Record<string, unknown>): void {
    // Manual division with an auto-filled default (lethal to each blocker in
    // order, spill per trample rules — the golden driver's policy). Steppers
    // move points between recipients; the engine validates the final answer
    // (exact power total, lethal-before-trample) like any other.
    const step = ((counters.step as string) ?? 'regular') as 'first' | 'regular';
    const active = state.turnState.activePlayerId!;
    const defender = state.players.find(p => p !== active)!;
    const dBoard = state.fields.battlefield[defender] || [];

    interface Need { attacker: MtgCardInstance; power: number; targets: { id: string; name: string }[] }
    const needs: Need[] = [];
    const assignments: Record<string, Record<string, number>> = {};
    for (const attacker of state.fields.battlefield[active] || []) {
      if (!(attacker.counters as Record<string, unknown> | undefined)?.attacking) continue;
      const blockers = dBoard.filter(b => (b.counters as Record<string, unknown> | undefined)?.blocking === attacker.id);
      const trample = hasKeyword(state, attacker, 'trample');
      if (!(blockers.length >= 2 || (blockers.length >= 1 && trample))) continue;
      const fs = hasKeyword(state, attacker, 'firstStrike');
      const ds = hasKeyword(state, attacker, 'doubleStrike');
      if (!(step === 'first' ? (fs || ds) : (!fs || ds))) continue;
      let remaining = calculatePower(state, attacker);
      const division: Record<string, number> = {};
      for (const blocker of blockers) {
        const lethal = Math.max(0, calculateToughness(state, blocker) - (((blocker.counters as Record<string, unknown> | undefined)?.damage as number) ?? 0));
        const give = Math.min(remaining, lethal);
        division[blocker.id] = give;
        remaining -= give;
      }
      if (remaining > 0) {
        if (trample) division[defender] = remaining;
        else division[blockers[blockers.length - 1]!.id] = (division[blockers[blockers.length - 1]!.id] ?? 0) + remaining;
      }
      assignments[attacker.id] = division;
      const targets = blockers.map(b => ({ id: b.id, name: b.name ?? b.entityId }));
      if (trample) targets.push({ id: defender, name: `${defender} (trample)` });
      needs.push({ attacker, power: calculatePower(state, attacker), targets });
    }

    // Snapshot the pristine auto-assignment BEFORE steppers mutate `assignments`.
    // (showChoice already rendered the choice's own title.)
    const autoAssignments = JSON.parse(JSON.stringify(assignments)) as typeof assignments;
    // Per attacker: a row of [− n +] steppers, one per recipient, live total.
    needs.forEach((need, row) => {
      const y = 270 + row * 120;
      const header = new Text({
        text: '',
        style: new TextStyle({ fontFamily: FONT_DISPLAY, fontSize: 19, fontWeight: 'bold', fill: COLORS.goldBright, stroke: { color: 0x000000, width: 3 } }),
      });
      header.anchor.set(0.5);
      header.position.set(STAGE_W / 2, y);
      this.addChild(header);
      const division = assignments[need.attacker.id]!;
      const refreshHeader = (): void => {
        const total = Object.values(division).reduce((a, b) => a + b, 0);
        header.text = `${need.attacker.name} — assign ${need.power} damage (${total}/${need.power})`;
        header.style.fill = total === need.power ? COLORS.goldBright : 0xff8a7a;
      };
      refreshHeader();
      need.targets.forEach((t, i) => {
        const cx = STAGE_W / 2 + (i - (need.targets.length - 1) / 2) * 320;
        const cy = y + 58;
        const nameText = new Text({
          text: t.name,
          style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 14, fontWeight: 'bold', fill: COLORS.parchment, align: 'center', wordWrap: true, wordWrapWidth: 180 }),
        });
        nameText.anchor.set(0.5);
        nameText.position.set(cx, cy - 30);
        this.addChild(nameText);
        const value = new Text({
          text: String(division[t.id] ?? 0),
          style: new TextStyle({ fontFamily: FONT_DISPLAY, fontSize: 26, fontWeight: 'bold', fill: 0xffffff, stroke: { color: 0x000000, width: 3 } }),
        });
        value.anchor.set(0.5);
        value.position.set(cx, cy);
        const stepBtn = (dx: number, delta: number, glyph: string): void => {
          const b = new Graphics();
          b.roundRect(-18, -18, 36, 36, 8).fill({ color: 0x24313b });
          b.roundRect(-18, -18, 36, 36, 8).stroke({ width: 2, color: COLORS.gold, alpha: 0.7 });
          const gl = new Text({ text: glyph, style: new TextStyle({ fontFamily: FONT_DISPLAY, fontSize: 22, fontWeight: 'bold', fill: COLORS.parchment }) });
          gl.anchor.set(0.5);
          const c = new Container();
          c.addChild(b, gl);
          c.position.set(cx + dx, cy);
          c.eventMode = 'static';
          c.cursor = 'pointer';
          c.on('pointertap', () => {
            const next = (division[t.id] ?? 0) + delta;
            if (next < 0) return;
            const total = Object.values(division).reduce((a, s) => a + s, 0) + delta;
            if (total > need.power) return; // never over-assign
            division[t.id] = next;
            value.text = String(next);
            refreshHeader();
          });
          this.addChild(c);
        };
        stepBtn(-60, -1, '−');
        stepBtn(60, +1, '+');
        this.addChild(value);
      });
    });

    this.button('CONFIRM', MtgChoiceOverlay.SLOT_CONFIRM, MtgChoiceOverlay.VERB_Y, () => this.submit({ assignments }), true);
    this.button('Auto (lethal in order)', MtgChoiceOverlay.SLOT_CONFIRM, MtgChoiceOverlay.OPTION_BAND_Y, () => this.submit({ assignments: autoAssignments }), true);
  }

  // ─── family renderer (pattern: ordered pick / arrange) ──────────────────────
  // One mechanism covers scry, reorder-top-N and put-back-N: click cards in
  // the order they should sit (numbered badges); the unpicked rest is the
  // other bucket. The per-template shape lives in choiceFamilies.ts.

  private pickOrder: string[] = [];

  /** A pick count collapses to a [min,max] window over the pool. A short pool
   *  clamps both ends so a numeric/exact pick can't hard-lock: confirm enables
   *  at max-available and probe() surfaces the engine's real rejection instead
   *  of a canned "pick N" the player can never satisfy. */
  private normalizePick(pick: PickCount, len: number): { min: number; max: number } {
    if (pick === 'all') return { min: len, max: len };
    if (pick === 'any') return { min: 0, max: len };
    if (typeof pick === 'number') { const n = Math.min(pick, len); return { min: n, max: n }; }
    if ('exactly' in pick) { const n = Math.min(pick.exactly, len); return { min: n, max: n }; }
    return { min: 0, max: Math.min(pick.upTo, len) };
  }

  private renderOrderedPick(state: MState, chooser: string, counters: Record<string, unknown>, spec: OrderedPickSpec): void {
    this.pickOrder = [];
    const cards = spec.pool(state, chooser, counters);
    // Per-card eligibility (filtered digs): ineligible cards stay visible as
    // context but can't be staged, and the pick bounds clamp to the eligible
    // set — a whiff means CONFIRM-with-none is immediately live.
    const canPick = (card: MtgCardInstance): boolean => spec.eligible?.(card, state, counters as Parameters<NonNullable<OrderedPickSpec['eligible']>>[2]) ?? true;
    const eligibleCount = cards.filter(canPick).length;
    // `take`-style templates (Flow State) size the pick from the choice counters.
    const raw = typeof spec.pick === 'function' ? spec.pick(counters) : spec.pick;
    const { min, max } = this.normalizePick(raw, Math.min(cards.length, spec.eligible ? eligibleCount : cards.length));
    if (cards.length === 0) {
      this.renderButtons([{ label: 'Confirm', answer: spec.build([], []) }]);
      return;
    }

    this.hintText(spec.hint);
    const label = (): string => max === 0 ? 'CONFIRM'
      : min === max ? `CONFIRM (${this.pickOrder.length}/${max})`
      : `CONFIRM (${this.pickOrder.length} · ${min}–${max})`;
    let refreshConfirm: () => void = () => {};

    const badges = new Map<string, Text>();
    const sprites = this.cardRow(cards, STAGE_H / 2 - 60, (card) => {
      if (!canPick(card)) return; // context card — visible but inert
      const at = this.pickOrder.indexOf(card.id);
      if (at >= 0) this.pickOrder.splice(at, 1);
      else if (this.pickOrder.length >= max) {
        this.onToast?.(`Already ${max} picked — unpick one first.`);
      } else {
        this.pickOrder.push(card.id);
      }
      cards.forEach((c, i) => {
        const idx = this.pickOrder.indexOf(c.id);
        badges.get(c.id)!.text = idx >= 0 ? String(idx + 1) : '';
        sprites[i]!.setOutline(idx >= 0 ? 'selected' : null);
      });
      refreshConfirm();
    });
    cards.forEach((c, i) => {
      if (!canPick(c)) { sprites[i]!.alpha = 0.45; sprites[i]!.setOutline(null); }
      const badge = new Text({
        text: '',
        style: new TextStyle({ fontFamily: FONT_DISPLAY, fontSize: 34, fontWeight: 'bold', fill: 0xffd27a, stroke: { color: 0x000000, width: 5 } }),
      });
      badge.anchor.set(0.5);
      badge.position.set(sprites[i]!.x, sprites[i]!.y - MTG_CARD_H / 2 - 26);
      this.addChild(badge);
      badges.set(c.id, badge);
    });

    const hasAlts = (spec.alternatives?.length ?? 0) > 0;
    const confirm = this.verbButton(label(), MtgChoiceOverlay.SLOT_CONFIRM, MtgChoiceOverlay.VERB_Y, () => {
      if (this.pickOrder.length < min || this.pickOrder.length > max) {
        this.onToast?.(min === max ? `Pick ${min} card(s) first.` : `Pick ${min}–${max} card(s) first.`);
        return;
      }
      const rest = cards.map(c => c.id).filter(id => !this.pickOrder.includes(id));
      this.submit(spec.build([...this.pickOrder], rest)); // probe is the authority on a short pool
    }, true);
    // visible from first render, GRAYED until the pick window is satisfied
    // (batch 6 B); the toast above stays as a belt for raced taps.
    refreshConfirm = () => {
      confirm.setLabel(label());
      confirm.setEnabled(this.pickOrder.length >= min && this.pickOrder.length <= max);
    };
    refreshConfirm();
    spec.alternatives?.forEach((alt, i) =>
      this.button(alt.label, STAGE_W / 2 + (i - ((spec.alternatives?.length ?? 1) - 1) / 2) * 340, MtgChoiceOverlay.OPTION_BAND_Y, () => this.submit(alt.answer), true));
  }

  // ─── fixed / partition / distribute / palette / name family renderers ───────

  /** Client-enumerated discrete answers: render the spec's options, cards with
   *  a cardId as a clickable grid and the rest as labeled buttons. */
  private renderFixed(state: MState, chooser: string, counters: Record<string, unknown>, spec: FixedSpec): void {
    this.hintText(spec.hint);
    const options = spec.options(state, chooser, counters);
    const cardOpts: { card: MtgCardInstance; answer: Answer }[] = [];
    const buttons: { label: string; answer: Answer }[] = [];
    for (const opt of options) {
      const card = opt.cardId ? findVisibleInstance(state, opt.cardId) : null;
      if (card) cardOpts.push({ card, answer: opt.answer });
      else buttons.push({ label: opt.label, answer: opt.answer });
    }
    if (cardOpts.length > 0) this.renderCardGrid(cardOpts);
    buttons.forEach((opt, i) => {
      const x = STAGE_W / 2 + (i - (buttons.length - 1) / 2) * 360;
      this.button(opt.label, x, cardOpts.length > 0 ? MtgChoiceOverlay.OPTION_BAND_Y : STAGE_H / 2, () => this.submit(opt.answer), true);
    });
  }

  /** Assign each revealed card to one of several bins (Expressive Iteration):
   *  each card shows a bin selector; click a card to cycle it through the bins. */
  private renderPartition(state: MState, chooser: string, counters: Record<string, unknown>, spec: PartitionSpec): void {
    this.hintText(spec.hint);
    const cards = spec.pool(state, chooser, counters);
    const assign = new Map<string, number>(); // cardId -> bin index (default 0)
    cards.forEach(c => assign.set(c.id, 0));
    const tags = new Map<string, Text>();
    const paint = (): void => cards.forEach(c => { tags.get(c.id)!.text = spec.bins[assign.get(c.id)!]!.label; });
    const sprites = this.cardRow(cards, STAGE_H / 2 - 40, (card) => {
      assign.set(card.id, (assign.get(card.id)! + 1) % spec.bins.length);
      paint();
    });
    cards.forEach((c, i) => {
      const tag = new Text({
        text: '',
        style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 18, fontWeight: 'bold', fill: 0xffd27a, stroke: { color: 0x000000, width: 4 } }),
      });
      tag.anchor.set(0.5);
      tag.position.set(sprites[i]!.x, sprites[i]!.y + MTG_CARD_H / 2 + 22);
      this.addChild(tag);
      tags.set(c.id, tag);
    });
    paint();
    this.button('CONFIRM', MtgChoiceOverlay.SLOT_CONFIRM, MtgChoiceOverlay.VERB_Y, () => {
      const assignment: Record<string, string> = {};
      assign.forEach((binIdx, id) => { assignment[id] = spec.bins[binIdx]!.key; });
      this.submit(spec.build(assignment));
    }, true);
  }

  /** Divide N points among targets: each target has −/+ steppers; confirm when
   *  the running total equals the required amount. */
  private renderDistribute(state: MState, chooser: string, counters: Record<string, unknown>, spec: DistributeSpec): void {
    const total = spec.amount(state, chooser, counters);
    const targets = spec.targets(state, chooser, counters);
    this.hintText(`${spec.hint} (${total} to divide)`);
    const alloc = new Map<string, number>();
    targets.forEach(t => alloc.set(t.id, 0));
    let refreshTotal: () => void = () => {};
    const amtTexts = new Map<string, Text>();
    const sprites = this.cardRow(targets, STAGE_H / 2 - 60, () => {});
    targets.forEach((t, i) => {
      const sx = sprites[i]!.x;
      const y = sprites[i]!.y + MTG_CARD_H / 2 + 30;
      const amt = new Text({ text: '0', style: new TextStyle({ fontFamily: FONT_DISPLAY, fontSize: 28, fontWeight: 'bold', fill: 0xffd27a, stroke: { color: 0x000000, width: 4 } }) });
      amt.anchor.set(0.5); amt.position.set(sx, y); this.addChild(amt); amtTexts.set(t.id, amt);
      const step = (d: number): void => {
        const sum = [...alloc.values()].reduce((a, b) => a + b, 0);
        const next = Math.max(0, alloc.get(t.id)! + d);
        if (d > 0 && sum >= total) { this.onToast?.(`Only ${total} to divide.`); return; }
        alloc.set(t.id, next);
        amt.text = String(next);
        refreshTotal();
      };
      this.button('−', sx - 44, y, () => step(-1), true);
      this.button('+', sx + 44, y, () => step(1), true);
    });
    const confirm = this.verbButton('CONFIRM (0/' + total + ')', MtgChoiceOverlay.SLOT_CONFIRM, MtgChoiceOverlay.VERB_Y, () => {
      const sum = [...alloc.values()].reduce((a, b) => a + b, 0);
      if (sum !== total) { this.onToast?.(`Assign all ${total} (currently ${sum}).`); return; }
      const division: Record<string, number> = {};
      alloc.forEach((v, id) => { if (v > 0) division[id] = v; });
      this.submit(spec.build(division));
    }, true);
    refreshTotal = () => { // grayed until the full amount is divided (batch 6 B)
      const sum = [...alloc.values()].reduce((a, b) => a + b, 0);
      confirm.setLabel(`CONFIRM (${sum}/${total})`);
      confirm.setEnabled(sum === total);
    };
    refreshTotal();
  }

  /** Pick `count` symbols from a fixed palette, repeats allowed. */
  private renderPalette(counters: Record<string, unknown>, spec: PaletteSpec): void {
    const count = spec.count(counters);
    this.hintText(`${spec.hint} (choose ${count})`);
    const picked: string[] = [];
    const readout = new Text({ text: '', style: new TextStyle({ fontFamily: FONT_DISPLAY, fontSize: 40, fontWeight: 'bold', fill: 0xffffff, stroke: { color: 0x000000, width: 5 } }) });
    readout.anchor.set(0.5); readout.position.set(STAGE_W / 2, STAGE_H / 2 - 90); this.addChild(readout);
    // paint refreshes the readout AND the confirm's armed state (batch 6 B —
    // grayed until the exact count is chosen). Declared before confirm via
    // forward reference so the symbol/undo buttons share one refresher.
    let paintConfirm: () => void = () => {};
    const paint = (): void => { readout.text = picked.join(' '); paintConfirm(); };
    spec.symbols.forEach((sym, i) => {
      const x = STAGE_W / 2 + (i - (spec.symbols.length - 1) / 2) * 120;
      this.button(sym.label, x, STAGE_H / 2, () => {
        if (picked.length >= count) { this.onToast?.(`Already chose ${count} — undo first.`); return; }
        picked.push(sym.key); paint();
      }, true);
    });
    this.button('Undo', MtgChoiceOverlay.SLOT_CANCEL, MtgChoiceOverlay.VERB_Y, () => { picked.pop(); paint(); }, true);
    const confirm = this.verbButton('CONFIRM', MtgChoiceOverlay.SLOT_CONFIRM, MtgChoiceOverlay.VERB_Y, () => {
      if (picked.length !== count) { this.onToast?.(`Choose exactly ${count}.`); return; }
      this.submit(spec.build([...picked]));
    }, true);
    paintConfirm = () => confirm.setEnabled(picked.length === count);
    paintConfirm();
  }

  /** Type-to-search a name from the candidate list; submit the exact match. */
  private renderName(spec: NameSpec): void {
    this.hintText(spec.hint);
    const names = spec.candidates();
    let query = '';
    const field = new Text({ text: '', style: new TextStyle({ fontFamily: FONT_DISPLAY, fontSize: 30, fontWeight: 'bold', fill: 0xffffff, stroke: { color: 0x000000, width: 4 } }) });
    field.anchor.set(0.5); field.position.set(STAGE_W / 2, 260); this.addChild(field);
    const matchList = new Text({ text: '', style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 20, fill: 0xffd27a, align: 'center', wordWrap: true, wordWrapWidth: 900 }) });
    matchList.anchor.set(0.5, 0); matchList.position.set(STAGE_W / 2, 300); this.addChild(matchList);
    let matches: string[] = [];
    const paint = (): void => {
      field.text = query ? `“${query}”` : '(type a card name)';
      matches = query.length >= 2 ? names.filter(n => n.toLowerCase().includes(query.toLowerCase())).slice(0, 12) : [];
      matchList.text = matches.map((n, i) => `${i + 1}. ${n}`).join('\n');
    };
    paint();
    this.gridKeyHandler = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Backspace') { query = query.slice(0, -1); paint(); }
      else if (e.key === 'Enter' && matches.length > 0) this.submit(spec.build(matches[0]!));
      else if (e.key.length === 1 && /[a-z0-9 ',-]/i.test(e.key)) { query += e.key; paint(); }
    };
    window.addEventListener('keydown', this.gridKeyHandler);
    this.button('Name it (Enter — top match)', MtgChoiceOverlay.SLOT_CONFIRM, MtgChoiceOverlay.VERB_Y, () => {
      if (matches.length > 0) this.submit(spec.build(matches[0]!));
      else this.onToast?.('Type at least two letters of a card name.');
    }, true);
  }

  // ─── bespoke: compound answers that don't fit a single family ───────────────

  /** Frantic Search: discard exactly 2 from hand, then untap up to 3 lands.
   *  The untap is pure upside (it's how the card is "free"), so it's applied
   *  automatically to your tapped lands rather than asked for. */
  private renderFranticSearch(state: MState, chooser: string): void {
    this.hintText('Click 2 cards to discard. Up to three of your tapped lands untap automatically.');
    const cards = state.fields.hand[chooser] || [];
    const need = Math.min(2, cards.length);
    const picked: string[] = [];
    const badges = new Map<string, Text>();
    let refresh: () => void = () => {};
    const sprites = this.cardRow(cards, STAGE_H / 2 - 60, (card) => {
      const at = picked.indexOf(card.id);
      if (at >= 0) picked.splice(at, 1);
      else if (picked.length >= need) this.onToast?.(`Already ${need} picked — unpick one first.`);
      else picked.push(card.id);
      cards.forEach((c, i) => { badges.get(c.id)!.text = picked.includes(c.id) ? '✓' : ''; sprites[i]!.setOutline(picked.includes(c.id) ? 'selected' : null); });
      refresh();
    });
    cards.forEach((c, i) => {
      const badge = new Text({ text: '', style: new TextStyle({ fontFamily: FONT_DISPLAY, fontSize: 34, fontWeight: 'bold', fill: 0xffd27a, stroke: { color: 0x000000, width: 5 } }) });
      badge.anchor.set(0.5); badge.position.set(sprites[i]!.x, sprites[i]!.y - MTG_CARD_H / 2 - 26); this.addChild(badge); badges.set(c.id, badge);
    });
    const confirm = this.verbButton(`CONFIRM (0/${need})`, MtgChoiceOverlay.SLOT_CONFIRM, MtgChoiceOverlay.VERB_Y, () => {
      if (picked.length !== need) { this.onToast?.(`Pick ${need} card(s) first.`); return; }
      const untap = (state.fields.battlefield[chooser] || [])
        .filter(p => p.counters?.tapped && behaviorOf(p).types.includes('land')).slice(0, 3).map(p => p.id);
      this.submit({ discard: [...picked], untap });
    }, true);
    refresh = () => { // grayed until the exact count is picked (batch 6 B)
      confirm.setLabel(`CONFIRM (${picked.length}/${need})`);
      confirm.setEnabled(picked.length === need);
    };
    refresh();
  }

  /** Ajani, Nacatl Avenger: keep exactly one nonland permanent of EACH type you
   *  control (artifact/creature/enchantment/planeswalker); the rest are
   *  destroyed. One clickable row per populated type. */
  private renderAjaniSpare(state: MState, chooser: string): void {
    this.hintText('For each type, click one nonland permanent to KEEP; the rest are destroyed.');
    const nonland = (state.fields.battlefield[chooser] || []).filter(c => !behaviorOf(c).types.includes('land'));
    const TYPES = ['artifact', 'creature', 'enchantment', 'planeswalker'];
    const rows = TYPES.map(t => ({ type: t, cards: nonland.filter(c => behaviorOf(c).types.includes(t)) })).filter(r => r.cards.length > 0);
    const keep = new Map<string, string>(); // type -> kept id
    const outlines = new Map<string, MtgCardSprite>();
    let refresh: () => void = () => {};
    const rowH = Math.min(MTG_CARD_H * 0.62 + 40, (STAGE_H - 360) / Math.max(1, rows.length));
    rows.forEach((row, ri) => {
      const y = 300 + ri * rowH;
      const lbl = new Text({ text: row.type.toUpperCase(), style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 16, fontWeight: 'bold', fill: 0xffd27a }) });
      lbl.anchor.set(0.5); lbl.position.set(120, y); this.addChild(lbl);
      row.cards.forEach((card, ci) => {
        const sprite = new MtgCardSprite(card, cardDefOf(card.entityId));
        this.builtSprites.push(sprite); // lazy-art refresh tracking (EVERY construction site)
        sprite.scale.set(0.55);
        sprite.position.set(280 + ci * (MTG_CARD_W * 0.55 + 16), y);
        sprite.eventMode = 'static'; sprite.cursor = 'pointer';
        sprite.on('pointertap', () => {
          keep.set(row.type, card.id);
          row.cards.forEach(c => outlines.get(c.id)!.setOutline(c.id === card.id ? 'selected' : null));
          refresh();
        });
        this.addChild(sprite); outlines.set(card.id, sprite);
      });
    });
    const confirm = this.verbButton('CONFIRM (0/' + rows.length + ')', MtgChoiceOverlay.SLOT_CONFIRM, MtgChoiceOverlay.VERB_Y, () => {
      if (keep.size !== rows.length) { this.onToast?.('Choose one to keep for each type.'); return; }
      const answer: Record<string, string> = {};
      keep.forEach((id, type) => { answer[type] = id; });
      this.submit({ keep: answer });
    }, true);
    refresh = () => { // grayed until every type has a keeper (batch 6 B)
      confirm.setLabel(`CONFIRM (${keep.size}/${rows.length})`);
      confirm.setEnabled(keep.size === rows.length);
    };
    refresh();
  }

  private hintText(text: string): void {
    const hint = new Text({
      text,
      style: new TextStyle({
        fontFamily: FONT_BODY, fontSize: 17, fontWeight: 'bold', fill: 0xffd27a,
        stroke: { color: 0x000000, width: 3 }, wordWrap: true, wordWrapWidth: 1000, align: 'center',
      }),
    });
    hint.anchor.set(0.5);
    hint.position.set(STAGE_W / 2, 190);
    this.addChild(hint);
  }

  /** Show the choice's SOURCE card (dogfood #14): a generic confirm/decline
   *  choice carries no card grid, so the player can't see what triggered. The
   *  source instance rides the choice counters under one of a few conventional
   *  keys (no per-card knowledge) — render the first that resolves to a visible
   *  card, off to the left where it won't collide with the title or the buttons. */
  private renderSourceTag(state: MState, counters: Record<string, unknown>): void {
    const id = ['source', 'card', 'sourceId', 'permanent']
      .map(k => counters[k])
      .find((v): v is string => typeof v === 'string');
    const inst = id ? findVisibleInstance(state, id) : null;
    if (inst) this.previewCardAt(inst, 200, '⚡ Triggered by');
    // Many decisions are ABOUT a card the choice references (Black Widow / Ragavan
    // exile-and-maybe-cast) — surface it too, on the right, so you can SEE the
    // exiled card you may cast instead of guessing. Conventional counter keys, no
    // per-card knowledge.
    const featuredId = ['nonland', 'exiled', 'castable']
      .map(k => counters[k])
      .find((v): v is string => typeof v === 'string');
    const featured = featuredId ? findVisibleInstance(state, featuredId) : null;
    if (featured) this.previewCardAt(featured, STAGE_W - 200, '⤷ you may cast');
  }

  /** Counter keys renderSourceTag already surfaces (as labeled left/right
   *  previews) — the context resolver skips these so a card is never drawn twice. */
  private static readonly SOURCE_TAG_KEYS = new Set([
    'source', 'card', 'sourceId', 'permanent', 'nonland', 'exiled', 'castable',
  ]);
  /** Counter keys that are NEVER an entity id (bookkeeping the resolver must not
   *  try to resolve — the chooser is a player id, the rest are scalars). */
  private static readonly NON_ENTITY_KEYS = new Set([
    'chooser', 'controller', 'life', 'amount', 'excess', 'step', 'n', 'take', 'count',
  ]);

  /** THE shared context-card resolver (dogfood: surveil card invisible / shockland
   *  gap). A choice whose family renders no pool of its own still often decides
   *  ABOUT specific cards the chooser can SEE — surface them so the dialog never
   *  leaves an empty slot where a card belongs. The SUBJECT set is EXACTLY the
   *  entity ids the choice's own params name (shockland's `land`, surveil's
   *  `cardId`) resolved against the chooser's ALREADY-REDACTED seat view.
   *
   *  It is DELIBERATELY *not* `state.reveals`: reveals ACCUMULATE across a game
   *  (Urza's Bauble peeks, impulse-exile reveals, prior surveils) so a blanket
   *  reveals loop leaks unrelated cards into later, unrelated dialogs (the
   *  recurring phantom-context bug — a Breeding Pool shock showing a hand
   *  Undercity Sewers, a Tinker dialog showing a graveyard Urza's Bauble). The
   *  DSL convention now NAMES a choice's subjects in its params (surveilLand
   *  posts `{ cardId: top.id }` alongside the revealEntity that makes it
   *  visible), so the params ARE the authoritative subject set. If a params-named
   *  id is face-hidden to the chooser that is an engine reveal bug — report it,
   *  don't paper over it by scraping reveals here.
   *
   *  Rendered with the shared cardRow (captioned SUBJECT) in the dialog's
   *  reserved middle band. Skips ids renderSourceTag already shows (labeled
   *  previews) so nothing double-draws. */
  private renderContextCards(state: MState, choice: MtgCardInstance, chooser: string): void {
    const cards = this.contextCards(state, choice, chooser);
    if (cards.length === 0) return;
    // Caption the subject row so it reads distinctly from the SOURCE preview
    // (renderSourceTag's "⚡ Triggered by") — same feedback that surfaced surveil
    // showing both source and subject with no way to tell which was which.
    const caption = new Text({
      text: cards.length > 1 ? 'CARDS THIS DECISION IS ABOUT' : 'THIS DECISION IS ABOUT',
      style: new TextStyle({
        fontFamily: FONT_BODY, fontSize: 13, fontWeight: 'bold', fill: COLORS.parchment,
        letterSpacing: 2, stroke: { color: 0x000000, width: 3 },
      }),
    });
    caption.anchor.set(0.5, 1);
    caption.position.set(STAGE_W / 2, STAGE_H / 2 - 40 - MTG_CARD_H * 0.55 - 6);
    this.addChild(caption);
    this.cardRow(cards, STAGE_H / 2 - 40);
  }

  /** The visible cards {@link renderContextCards} draws — exposed as a pure
   *  resolver so the headless/e2e guards can assert EXACTNESS (the row equals the
   *  params-named visible set, and a stale unrelated reveal does NOT leak in)
   *  without a pixi stage. */
  contextCards(state: MState, choice: MtgCardInstance, _chooser: string): MtgCardInstance[] {
    const out: MtgCardInstance[] = [];
    const seen = new Set<string>();
    const add = (inst: MtgCardInstance | null): void => {
      if (inst && inst.entityId !== '' && !seen.has(inst.id)) { seen.add(inst.id); out.push(inst); }
    };
    // ONLY param-referenced entity ids visible to the chooser (the authoritative
    // subject set — see renderContextCards for why reveals are excluded).
    const counters = (choice.counters ?? {}) as Record<string, unknown>;
    for (const [key, value] of Object.entries(counters)) {
      if (typeof value !== 'string') continue;
      if (MtgChoiceOverlay.SOURCE_TAG_KEYS.has(key)) continue; // renderSourceTag owns these
      if (MtgChoiceOverlay.NON_ENTITY_KEYS.has(key)) continue; // player ids / scalars
      add(findVisibleInstance(state, value));
    }
    return out;
  }

  /** Render one card face at (cx, mid) with a small gold tag above it. Shared by
   *  the source tag and the featured-card (exiled/castable) preview. */
  private previewCardAt(inst: MtgCardInstance, cx: number, label: string): void {
    const cy = STAGE_H / 2 + 20;
    const sprite = new MtgCardSprite(inst, cardDefOf(inst.entityId));
    this.builtSprites.push(sprite); // lazy-art refresh tracking (EVERY construction site)
    sprite.scale.set(0.95);
    sprite.position.set(cx, cy);
    this.addChild(sprite);
    const tag = new Text({
      text: label,
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 14, fontWeight: 'bold', fill: COLORS.gold }),
    });
    tag.anchor.set(0.5, 1);
    tag.position.set(cx, cy - (MTG_CARD_H * 0.95) / 2 - 8);
    this.addChild(tag);
  }

  // ─── generic renderer (pattern: enumerated pick-one) ────────────────────────
  // Any template without a bespoke UI renders from its enumerated offers: an
  // offer whose single value resolves to a visible card becomes a clickable
  // card in a grid; everything else becomes a labeled button. No template-id
  // knowledge — the engine's enumerateAnswers IS the UI contract.

  private renderGeneric(state: MState, offers: Answer[], chooser?: string, declaredFind = false): void {
    if (offers.length === 0) {
      // unenumerated template: try the empty answer; the toast reports rejections
      this.renderButtons([{ label: 'Confirm (default answer)', answer: {} }]);
      return;
    }

    // (a) dedup by full-answer identity — the engine sometimes enumerates the
    // same answer twice (or a card twice via distinct-but-equal offers), and a
    // picker that lists a target twice is a dogfood bug (Tishana / Agatha's
    // ability appearing twice). Exact-JSON identity never collapses a genuinely
    // distinct arm (a different mode/target stays separate).
    const uniqueOffers: Answer[] = [];
    const seenAnswer = new Set<string>();
    for (const answer of offers) {
      const key = JSON.stringify(answer);
      if (!seenAnswer.has(key)) { seenAnswer.add(key); uniqueOffers.push(answer); }
    }

    const cardPicks: { card: MtgCardInstance; answer: Answer }[] = [];
    const buttons: { label: string; answer: Answer }[] = [];
    for (const answer of uniqueOffers) {
      // (c) route ANY answer that names a visible entity to the card-render
      // family — even multi-key answers (Force of Will's {mode,card} pitch/mode
      // choice) which the old single-key gate printed as raw-id button TEXT.
      const card = this.answerCard(state, answer);
      if (card) cardPicks.push({ card, answer });
      else buttons.push({ label: this.labelForAnswer(answer), answer }); // (d) non-entity arm → styled button
    }

    // (a, cont.) a subject card reachable by two offer arms renders one sprite;
    // the first arm wins (identical target ids, e.g. a mode-less duplicate).
    const seenCard = new Set<string>();
    const dedupPicks = cardPicks.filter(p => (seenCard.has(p.card.id) ? false : (seenCard.add(p.card.id), true)));

    dedupPicks.sort((a, b) => (a.card.name ?? '').localeCompare(b.card.name ?? ''));
    // SEARCH-PICK family (fetch / tutor / typecycling — every searchAnswerHooks
    // user): all card arms are single-key {cardId}. Render the WHOLE revealed
    // deck pool — legal picks upfront with the green actionable outline, the
    // rest dulled and inert — and STAGE + CONFIRM instead of submit-on-tap;
    // the decline arm is a bright-red DECLINE (irreversible). Dogfood batch 3:
    // batch 2's grid rendered legal-only and committed on first tap.
    // STAGE + CONFIRM for every single-id-key card pick (user directive,
    // batch 4 C: "the confirmation is what executes, never the target
    // select"). `cardId` templates get the whole-deck search pool; other keys
    // ({card: …} — Stoneforge's drop) stage over just their legal picks.
    const pickKey = dedupPicks.length > 0 ? Object.keys(dedupPicks[0]!.answer)[0] : null;
    const searchPick = pickKey !== null && dedupPicks.every(p => {
      const keys = Object.keys(p.answer);
      return keys.length === 1 && keys[0] === pickKey && typeof p.answer[pickKey] === 'string';
    });
    // SEARCH detection is DECLARATION-FIRST (batch 10 F): a template stamped
    // with the protocol's 'find' shape always gets the search-pool view — the
    // zero-find case included (batch 10 B: mountaincycling with no Mountains
    // rendered only a decline button, unverifiable). The raw-key duck-typing
    // below survives ONLY as a fallback for undeclared single-id pickers; the
    // engine's answer-key distinctness lint reserves `cardId` for 'find', so
    // the two paths can never disagree.
    const searchDecline = declaredFind || (dedupPicks.length === 0
      && uniqueOffers.some(o => 'cardId' in o && (o as { cardId?: unknown }).cardId === null));
    if (searchPick || searchDecline) {
      // Duress-family picks (counters.victim — Thoughtseize/Duress/IoK/Grief/
      // Collective Brutality): the pool is the VICTIM'S revealed hand, not a
      // library. Unlike own-zone picks, that hand has no on-table view — the
      // choice overlay is its only window — so render the WHOLE hand with the
      // non-qualifying cards (lands under a 'nonland' filter) visible but
      // dulled and inert, exactly the search-with-restrictions pattern
      // (dogfood batch 12).
      const victim = (this.lastChoice?.counters as Record<string, unknown> | undefined)?.victim as string | undefined;
      const victimHand = victim && state.players.includes(victim)
        ? (state.fields.hand[victim] ?? []).filter(c => c.entityId !== '')
        : undefined;
      this.renderSearchPick(state, dedupPicks, buttons, declaredFind || searchDecline || pickKey === 'cardId', chooser,
        victimHand && victimHand.length > 0 ? victimHand : undefined);
      return;
    }
    // DECLARATION-DRIVEN pick-N floor (batch 13): a template whose declared
    // shape is pick-n but which has no family entry renders as a synthesized
    // stage-N pool (ids harvested from the enumerated answers) instead of
    // raw permutation buttons — any future pick-n template lands here
    // playable by construction.
    if (this.lastChoice) {
      const declared = (cardDefOf(this.lastChoice.entityId) as (Record<string, unknown> & { answerShape?: { kind?: string; answerKeys?: string[]; min?: number; max?: number | 'dynamic' } }) | undefined)?.answerShape;
      if (declared?.kind === 'pick-n' && declared.answerKeys?.length === 1 && uniqueOffers.length > 0) {
        const key = declared.answerKeys[0]!;
        const ids: string[] = [];
        for (const o of uniqueOffers) {
          const v = (o as Record<string, unknown>)[key];
          for (const id of Array.isArray(v) ? v : []) {
            if (typeof id === 'string' && !ids.includes(id) && findVisibleInstance(state, id)) ids.push(id);
          }
        }
        if (ids.length > 0) {
          const cards = ids.map(id => findVisibleInstance(state, id)!);
          const maxN = typeof declared.max === 'number' ? declared.max : ids.length;
          const minN = declared.min ?? 0;
          this.renderOrderedPick(state, chooser ?? '', (this.lastChoice.counters ?? {}) as Record<string, unknown>, {
            family: 'orderedPick',
            pool: () => cards,
            pick: minN === maxN ? { exactly: maxN } : { upTo: maxN },
            build: picked => ({ [key]: picked }),
            hint: `Pick ${minN === maxN ? maxN : `up to ${maxN}`} — then CONFIRM.`,
          } as OrderedPickSpec);
          return;
        }
      }
    }
    if (dedupPicks.length > 0) this.renderCardGrid(dedupPicks);
    // BUTTON CLASSES (batch 5 C): the three VERBS (CONFIRM/CANCEL/DECLINE)
    // own reserved, positionally-distinct slots in the bottom band; OPTION
    // buttons (modes, booleans, per-card verbs) render in their own wrap band
    // ABOVE and never occupy the verb slots.
    const verbSlot = (label: string): number | null => MtgChoiceOverlay.verbSlotX(label);
    const verbs = buttons.filter(b => verbSlot(b.label) !== null);
    const options = buttons.filter(b => verbSlot(b.label) === null);
    verbs.forEach(opt => this.button(opt.label, verbSlot(opt.label)!, MtgChoiceOverlay.VERB_Y, () => this.submit(opt.answer), true));
    const perRow = Math.max(1, Math.floor((STAGE_W - 200) / 360));
    options.forEach((opt, i) => {
      const row = Math.floor(i / perRow);
      const col = i % perRow;
      const inRow = Math.min(perRow, options.length - row * perRow);
      const x = STAGE_W / 2 + (col - (inRow - 1) / 2) * 360;
      const y = STAGE_H - 110 - (Math.ceil(options.length / perRow) - 1 - row) * 46;
      this.button(this.resolveIdsInLabel(this.lastState, opt.label), x, y, () => this.submit(opt.answer), true);
    });
  }

  /** Search family: the whole revealed deck as one pile — legal finds first
   *  (green, clickable), non-matching cards visible but dulled/inert (the
   *  player sees what they're shuffling back). Tap a legal card to STAGE it
   *  (orange) — an explicit green CONFIRM commits; DECLINE (bright red) is the
   *  fail-to-find arm. One family for every searchAnswerHooks template. */
  private renderSearchPick(
    state: MState,
    picks: { card: MtgCardInstance; answer: Answer }[],
    buttons: { label: string; answer: Answer }[],
    withDeckPool = true,
    chooser?: string,
    /** Explicit pool (a victim's revealed hand): render ALL of these, legal
     *  picks outlined, the rest dulled + inert. Overrides the deck pool. */
    poolOverride?: MtgCardInstance[]
  ): void {
    const legal = new Map(picks.map(p => [p.card.id, p.answer] as const));
    // Library searches show the WHOLE revealed deck (dulled illegals); other
    // pick-one-card choices (hand/graveyard subjects) stage over their legal
    // picks only — the zone context is already visible on the table. With NO
    // legal picks (a zero-find search) the pool owner falls back to the
    // chooser — the deck must still render so the player can VERIFY the miss.
    const ownerId = withDeckPool && !poolOverride
      ? (picks.length > 0
        ? state.players.find(pid => (state.fields.deck[pid] ?? []).some(c => c.id === picks[0]!.card.id))
        : chooser)
      : undefined;
    const poolSource = poolOverride ?? (ownerId ? state.fields.deck[ownerId] ?? [] : []).filter(c => c.entityId !== '');
    const pool: { card: MtgCardInstance; answer: Answer | null }[] = [
      ...poolSource.filter(c => legal.has(c.id)).map(c => ({ card: c, answer: legal.get(c.id)! })),
      ...poolSource.filter(c => !legal.has(c.id)).map(c => ({ card: c, answer: null })),
    ];
    // an offer referencing a card outside the deck field still renders (defensive)
    for (const p of picks) if (!pool.some(e => e.card.id === p.card.id)) pool.unshift(p);

    if (legal.size === 0 && pool.length > 0) {
      this.hintText(poolOverride
        ? 'Nothing here qualifies — their whole hand is shown; DECLINE to continue.'
        : 'No matching cards in your library — this is everything; DECLINE shuffles it back.');
    }

    let stagedId: string | null = null;
    let stagedAnswer: Answer | null = null;
    // CONFIRM visible from FIRST RENDER, disabled until a card is staged
    // (batch 6 B — a late-appearing confirm reads as "my tap commits").
    const confirm = this.verbButton('CONFIRM', STAGE_W / 2, STAGE_H - 56,
      () => { if (stagedAnswer) this.submit(stagedAnswer); }, true);
    confirm.setEnabled(false);
    const appliers = new Map<string, (o: 'select' | 'selected') => void>();
    const poolMode: PoolMode = {
      staged: () => stagedId,
      register: (id, apply) => { appliers.set(id, apply); },
      stage: (card, answer) => {
        stagedId = card.id;
        stagedAnswer = answer;
        for (const [id, apply] of appliers) apply(id === stagedId ? 'selected' : 'select');
        confirm.setEnabled(true);
      },
    };
    this.renderCardGrid(pool, poolMode);
    buttons.forEach((opt, i) => {
      const isDecline = opt.answer && Object.values(opt.answer).every(v => v == null);
      // DECLINE owns its reserved slot (batch 5 C); stray non-verb arms go to
      // the option band above.
      if (isDecline) this.button('DECLINE', STAGE_W / 2 + 320, STAGE_H - 56, () => this.submit(opt.answer), true);
      else this.button(opt.label, STAGE_W / 2 + (i - (buttons.length - 1) / 2) * 340, STAGE_H - 110, () => this.submit(opt.answer), true);
    });
  }

  /** The entity an answer is ABOUT: the first string value that resolves to a
   *  card VISIBLE to the chooser. Routes entity-id answers — single-key OR
   *  multi-key (Force of Will's {mode:'pitch', card:'<id>'}) — to the card
   *  render family instead of printing the raw id as button text. Null when no
   *  value is a visible entity (a true non-card arm → button). Only ids in the
   *  offers pass through here, so knowledge/seen cards never leak in. */
  private answerCard(state: MState, answer: Answer): MtgCardInstance | null {
    for (const v of Object.values(answer)) {
      if (typeof v !== 'string') continue;
      const card = findVisibleInstance(state, v);
      if (card) return card;
    }
    return null;
  }

  /** Resolve raw entity ids inside an answer label to card names (batch 13:
   *  the lotus fallback printed "sacrifice: player_1_main_card9, …"). */
  private resolveIdsInLabel(state: MState | null, label: string): string {
    if (!state) return label;
    return label.replace(/[a-z0-9_]{6,}/gi, tok => {
      const inst = findVisibleInstance(state, tok);
      return inst?.name ? inst.name : tok;
    });
  }

  private labelForAnswer(answer: Answer): string {
    const entries = Object.entries(answer);
    const words = (k: string) => k.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
    const one = ([key, value]: [string, unknown]): string => {
      if (value === null) return 'Decline';
      if (value === true) return words(key);
      if (value === false) return `don't ${words(key)}`;
      return `${words(key)}: ${String(value)}`;
    };
    if (entries.length === 0) return 'Confirm';         // the empty {} answer
    if (entries.length === 1) return one(entries[0]!);
    return entries.map(one).join(', ');                 // multi-key → readable, never raw JSON
  }

  /** Clickable cards in centered rows, scaled down as the pool grows (a full
   *  library search shows every legal find at once). Large pools switch to a
   *  scrolling, type-to-filter view. `answer: null` entries are context cards
   *  (dulled, inert — the illegal remainder of a search pool). With a
   *  `PoolMode`, legal taps STAGE (green→orange outline) instead of submitting. */
  private renderCardGrid(picks: { card: MtgCardInstance; answer: Answer | null }[], pool?: PoolMode): void {
    // Big pools, OR any request to ENLARGE (card-size pref > 1), go to the
    // scrolling grid — a fixed grid can't grow cards without overlapping, but the
    // scroll view fits fewer per row and scrolls (dogfood #8).
    if (picks.length > 24 || modalCardScale() > 1) {
      this.renderScrollGrid(picks, pool);
      return;
    }
    const n = picks.length;
    // HEIGHT-FIRST sizing + WIDTH-OVERLAP (batch 4 B — third iteration, the
    // actual want): the scale is chosen so the rows fill the modal's card band
    // VERTICALLY; horizontal pressure never shrinks the cards — the row FANS
    // (gap squeezes to 28% of card width, hover floats a card to front). Width
    // only affects scale below the overlap floor.
    const availW = STAGE_W - 140; // wide spread (batch 5 A)
    const availH = STAGE_H - 250 - 170; // below the title, above the buttons
    let perRow = n;
    let best = 0;
    for (let rows = 1; rows <= 4; rows++) {
      const cols = Math.ceil(n / rows);
      const sH = availH / (rows * (MTG_CARD_H + 16));
      // the widest a card may be such that cols cards AT MAX OVERLAP still fit
      const sWFloor = availW / (MTG_CARD_W + (cols - 1) * 0.28 * MTG_CARD_W);
      const s = Math.min(sH, sWFloor, 1.25);
      if (s > best) { best = s; perRow = cols; }
    }
    const rowCount = Math.ceil(n / perRow);
    const scale = best * modalCardScale();
    const rowGap = MTG_CARD_H * scale + 16;
    const topY = 250 + (MTG_CARD_H * scale) / 2;

    picks.forEach((pick, i) => {
      const row = Math.floor(i / perRow);
      const col = i % perRow;
      const inRow = Math.min(perRow, n - row * perRow);
      // width pressure fans the row (min gap 28% of card width) — never shrinks
      const gap = Math.max(0.28 * MTG_CARD_W * scale,
        Math.min(170 * scale + 10, (1460 - MTG_CARD_W * scale) / Math.max(1, inRow - 1 || 1))); // wide spread (batch 5 A)
      const sprite = new MtgCardSprite(pick.card, cardDefOf(pick.card.entityId), this.faceArt(pick.card));
      this.builtSprites.push(sprite); // lazy-art refresh tracking (EVERY construction site)
      sprite.scale.set(scale);
      sprite.zIndex = i; // fan order; hover (wirePick) floats to front
      sprite.position.set(STAGE_W / 2 + (col - (inRow - 1) / 2) * gap, topY + row * rowGap);
      sprite.alpha = 0;
      animateProps(sprite, { alpha: 1 }, { duration: 200, delay: Math.min(i * 25, 500) }); // context cards stay FULL-FACE (batch 8 E: dull means SPENT, not "not a choice")
      this.wirePick(sprite, pick, scale, pool);
      this.addChild(sprite);
    });
    this.sortableChildren = true;
  }

  /** Shared per-sprite interaction wiring for both grids: null-answer context
   *  cards stay inert; pool mode stages (green actionable → orange staged);
   *  plain mode submits on tap. */
  private wirePick(
    sprite: MtgCardSprite,
    pick: { card: MtgCardInstance; answer: Answer | null },
    scale: number,
    pool?: PoolMode
  ): void {
    // Hover-to-front for EVERY card, context (inert) cards included — it's the
    // fan's READING mechanic, not an action affordance (batch 6 A: the early
    // null-answer return also skipped hover, so overlapped context cards
    // couldn't be read).
    sprite.eventMode = 'static';
    const baseZ = sprite.zIndex; // fan position — restored after hover-to-front
    sprite.on('pointerover', () => { sprite.scale.set(scale * 1.12); sprite.zIndex = 450; });
    sprite.on('pointerout', () => { sprite.scale.set(scale); sprite.zIndex = baseZ; });
    if (pick.answer === null) return; // context card — readable, never actionable
    sprite.cursor = 'pointer';
    if (!pool) sprite.setOutline('select'); // valid pick = GREEN (batch 8 E); pool mode paints below
    if (pool) {
      const apply = (o: 'select' | 'selected'): void => { if (!sprite.destroyed) sprite.setOutline(o); };
      apply(pool.staged() === pick.card.id ? 'selected' : 'select');
      pool.register(pick.card.id, apply);
      sprite.on('pointertap', () => pool.stage(pick.card, pick.answer!));
    } else {
      sprite.on('pointertap', () => this.submit(pick.answer!));
    }
  }

  /** 25+ card pools (full-library tutors): masked viewport, wheel scroll,
   *  type-to-filter by card name (Backspace erases; Ctrl-chords pass through). */
  private renderScrollGrid(picks: { card: MtgCardInstance; answer: Answer | null }[], pool?: PoolMode): void {
    // FILL-THE-VIEWPORT default (dogfood batch 3): size cards so the pool
    // roughly fills the scroll viewport's AREA (a 15-card pool gets big cards;
    // a 60-card deck shrinks toward the floor), then apply the taste pref. The
    // masked viewport absorbs overflow rows, so no size ever overlaps.
    const availW0 = STAGE_W - 360;
    const availH0 = STAGE_H - 246 - 126;
    const fill = Math.sqrt((availW0 * availH0) / (Math.max(1, picks.length) * (MTG_CARD_W + 12) * (MTG_CARD_H + 14)));
    const scale = Math.min(1.2, Math.max(0.55, fill)) * modalCardScale();
    const gapX = MTG_CARD_W * scale + 12;
    const perRow = Math.max(1, Math.floor((STAGE_W - 360) / gapX));
    const rowGap = MTG_CARD_H * scale + 14;
    const viewTop = 246;
    const viewH = STAGE_H - viewTop - 126;

    const hint = new Text({
      text: '',
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 17, fontWeight: 'bold', fill: 0xffd27a, stroke: { color: 0x000000, width: 3 } }),
    });
    hint.anchor.set(0.5);
    hint.position.set(STAGE_W / 2, 218);
    this.addChild(hint);

    const viewport = new Container();
    const maskG = new Graphics();
    maskG.rect(180, viewTop, STAGE_W - 360, viewH).fill(0xffffff);
    viewport.mask = maskG;
    this.addChild(viewport, maskG);
    const content = new Container();
    viewport.addChild(content);

    let filter = '';
    let contentH = 0;
    const rebuild = (): void => {
      content.removeChildren().forEach(ch => ch.destroy({ children: true }));
      content.y = 0;
      const shown = filter
        ? picks.filter(p => (p.card.name ?? '').toLowerCase().includes(filter))
        : picks;
      hint.text = filter
        ? `“${filter}” — ${shown.length}/${picks.length} cards · type to refine · Backspace to erase`
        : `${picks.length} cards · type a name to filter · scroll to browse`;
      shown.forEach((pick, i) => {
        const row = Math.floor(i / perRow);
        const col = i % perRow;
        const sprite = new MtgCardSprite(pick.card, cardDefOf(pick.card.entityId), this.faceArt(pick.card));
        this.builtSprites.push(sprite); // lazy-art refresh tracking (EVERY construction site)
        sprite.scale.set(scale);
        sprite.position.set(
          STAGE_W / 2 + (col - (perRow - 1) / 2) * gapX,
          viewTop + (MTG_CARD_H * scale) / 2 + 10 + row * rowGap,
        );
        // context cards stay FULL-FACE (batch 8 E) — inert-ness is the absence of
        // the green outline + cursor, not transparency
        this.wirePick(sprite, pick, scale, pool);
        content.addChild(sprite);
      });
      contentH = Math.ceil(shown.length / perRow) * rowGap + 20;
    };
    rebuild();

    this.on('wheel', e => {
      const maxScroll = Math.max(0, contentH - viewH);
      content.y = Math.min(0, Math.max(-maxScroll, content.y - e.deltaY));
    });
    this.gridKeyHandler = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return; // leave chords (Ctrl+Z) alone
      if (e.key === 'Backspace') {
        filter = filter.slice(0, -1);
        rebuild();
      } else if (e.key.length === 1 && /[a-z0-9 '-]/i.test(e.key)) {
        filter += e.key.toLowerCase();
        rebuild();
      }
    };
    window.addEventListener('keydown', this.gridKeyHandler);
  }
}
