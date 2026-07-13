// ─── MTG card faces and battlefield permanents ───────────────────────────────
// MtgCardSprite: full card (hand, stack thumbs, choice prompts) — Scryfall
// render when the assets ship one, procedural frame otherwise.
// PermanentSprite: compact battlefield token — art crop, live P/T (or
// loyalty), tap rotation, damage/counters, combat badges.

import { Container, Graphics, Rectangle, Sprite, Text, TextStyle } from 'pixi.js';
import { COLORS, FONT_BODY, FONT_DISPLAY, FONT_NUMBER } from '../../theme';
import { glowTexture } from '../../core/draw';
import { animateProps, easings, killTweensOf } from '../../core/tween';
import { mtgArt } from './art';
import type { MState, MtgCardInstance, MtgCardDef } from './engine';
import { artKeyFor, baseCardKey, behaviorOf, calculatePower, calculateToughness, hasKeyword, isCreatureNow, primaryType } from './engine';

export const MTG_CARD_W = 150;
export const MTG_CARD_H = 210;
export const PERM_W = 84;
export const PERM_H = 118;

function frameColor(type: string): number {
  switch (type) {
    case 'land': return 0x2c3b26;
    case 'instant': return 0x1e3050;
    case 'sorcery': return 0x3a2350;
    case 'creature': return 0x4a3520;
    case 'planeswalker': return 0x4d3c14;
    case 'enchantment': return 0x40401e;
    case 'emblem': return 0x4d4432;
    default: return 0x33302a;
  }
}

/** Compact mana cost chip text, e.g. '1U' → “1U”. */
function costText(def: MtgCardDef | undefined): string {
  return def?.manaCost ?? '';
}

export class MtgCardSprite extends Container {
  readonly instanceId: string;
  readonly card: MtgCardInstance;
  /** The art key this face resolved (an override, else artKeyFor(entityId)) —
   *  exposed so the stack-art guard can assert an ability borrowed its source. */
  readonly artKey: string;
  /** True when NO real art (full render or crop) backed this face and it fell to
   *  the procedural frame. The stack-art guard asserts this is false for an
   *  ability pseudo-entity whose source card ships art. */
  readonly artProcedural: boolean;
  private glow: Sprite;

  constructor(card: MtgCardInstance, def: MtgCardDef | undefined, artKeyOverride?: string) {
    super();
    this.instanceId = card.id;
    this.card = card;
    this.hitArea = new Rectangle(-MTG_CARD_W / 2, -MTG_CARD_H / 2, MTG_CARD_W, MTG_CARD_H);

    this.glow = new Sprite(glowTexture(COLORS.playableGlow));
    this.glow.anchor.set(0.5);
    this.glow.blendMode = 'add';
    this.glow.scale.set((MTG_CARD_W * 1.9) / 256, (MTG_CARD_H * 1.5) / 256);
    this.glow.alpha = 0;
    this.addChild(this.glow);

    // lifted ability/choice templates AND tokens borrow their SOURCE card's art.
    // A generic 'deferred_trigger' has no source baked into its entityId, so a
    // caller that has game state can pass the resolved source art key here.
    const key = artKeyOverride ?? artKeyFor(card.entityId);
    this.artKey = key;
    const full = mtgArt.fullCard(key);
    this.artProcedural = !full && !mtgArt.hasCrop(key);
    if (full) {
      const face = new Sprite(full);
      face.anchor.set(0.5);
      face.scale.set(Math.min(MTG_CARD_W / full.width, MTG_CARD_H / full.height));
      // Scryfall 'normal' images bake rounded corners over background — mask
      const mask = new Graphics();
      mask.roundRect(-MTG_CARD_W / 2, -MTG_CARD_H / 2, MTG_CARD_W, MTG_CARD_H, 9).fill(0xffffff);
      face.mask = mask;
      this.addChild(face, mask);
      if (key !== card.entityId) {
        // an ability riding its source's render: banner the ability text
        const bannerText = def?.text || def?.name || card.name; // '' text (deferred_trigger) → fall through to the name
        const banner = new Text({
          text: bannerText,
          style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 10.5, fontWeight: 'bold', fill: 0xffe9b0, stroke: { color: 0x000000, width: 3 }, wordWrap: true, wordWrapWidth: MTG_CARD_W - 16, align: 'center' }),
        });
        banner.anchor.set(0.5, 1);
        banner.position.set(0, MTG_CARD_H / 2 - 6);
        const shade = new Graphics();
        shade.roundRect(-MTG_CARD_W / 2 + 4, MTG_CARD_H / 2 - banner.height - 14, MTG_CARD_W - 8, banner.height + 10, 6).fill({ color: 0x000000, alpha: 0.72 });
        this.addChild(shade, banner);
      }
      return;
    }

    // procedural fallback face
    const type = def ? primaryType(def) : 'card';
    const base = new Graphics();
    base.roundRect(-MTG_CARD_W / 2 + 4, -MTG_CARD_H / 2 + 7, MTG_CARD_W, MTG_CARD_H, 11).fill({ color: 0x000000, alpha: 0.4 });
    base.roundRect(-MTG_CARD_W / 2, -MTG_CARD_H / 2, MTG_CARD_W, MTG_CARD_H, 11).fill({ color: frameColor(type) });
    base.roundRect(-MTG_CARD_W / 2, -MTG_CARD_H / 2, MTG_CARD_W, MTG_CARD_H, 11).stroke({ width: 2.5, color: 0x0d0b08 });
    this.addChild(base);

    const art = mtgArt.artSprite(key, type === 'creature' ? 'minion' : 'spell', MTG_CARD_W - 16, MTG_CARD_H * 0.42);
    art.position.set(0, -MTG_CARD_H / 2 + 24 + (MTG_CARD_H * 0.42) / 2);
    const artMask = new Graphics();
    artMask.roundRect(-MTG_CARD_W / 2 + 8, -MTG_CARD_H / 2 + 24, MTG_CARD_W - 16, MTG_CARD_H * 0.42, 6).fill(0xffffff);
    art.mask = artMask;
    this.addChild(art, artMask);

    const name = new Text({
      text: card.name,
      style: new TextStyle({ fontFamily: FONT_DISPLAY, fontSize: card.name.length > 16 ? 11 : 13, fontWeight: 'bold', fill: COLORS.parchment, stroke: { color: 0x000000, width: 2 } }),
    });
    name.anchor.set(0, 0.5);
    name.position.set(-MTG_CARD_W / 2 + 8, -MTG_CARD_H / 2 + 13);
    this.addChild(name);

    const cost = new Text({
      text: costText(def),
      style: new TextStyle({ fontFamily: FONT_NUMBER, fontSize: 13, fontWeight: '900', fill: 0xcfe0ff, stroke: { color: 0x000814, width: 3 } }),
    });
    cost.anchor.set(1, 0.5);
    cost.position.set(MTG_CARD_W / 2 - 7, -MTG_CARD_H / 2 + 13);
    this.addChild(cost);

    const body = new Text({
      text: def?.text ?? (def?.types.includes('ability') || def?.types.includes('choice') ? def?.name ?? '' : ''),
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 10.5, fill: 0x2a2418, align: 'left', wordWrap: true, wordWrapWidth: MTG_CARD_W - 26, lineHeight: 12.5 }),
    });
    const boxTop = -MTG_CARD_H / 2 + 24 + MTG_CARD_H * 0.42 + 6;
    const box = new Graphics();
    box.roundRect(-MTG_CARD_W / 2 + 7, boxTop, MTG_CARD_W - 14, MTG_CARD_H / 2 - boxTop - 8, 6).fill({ color: 0xcdc3a5 });
    this.addChild(box);
    body.position.set(-MTG_CARD_W / 2 + 12, boxTop + 5);
    this.addChild(body);

    if (def?.types.includes('creature')) {
      const pt = new Text({
        text: `${def.power ?? 0}/${def.toughness ?? 0}`,
        style: new TextStyle({ fontFamily: FONT_NUMBER, fontSize: 15, fontWeight: '900', fill: 0xffffff, stroke: { color: 0x000000, width: 4 } }),
      });
      pt.anchor.set(1, 1);
      pt.position.set(MTG_CARD_W / 2 - 7, MTG_CARD_H / 2 - 5);
      this.addChild(pt);
    }
    if (def?.types.includes('planeswalker')) {
      const loy = new Text({
        text: `${def.loyalty ?? 0}`,
        style: new TextStyle({ fontFamily: FONT_NUMBER, fontSize: 15, fontWeight: '900', fill: 0xffe28a, stroke: { color: 0x000000, width: 4 } }),
      });
      loy.anchor.set(1, 1);
      loy.position.set(MTG_CARD_W / 2 - 7, MTG_CARD_H / 2 - 5);
      this.addChild(loy);
    }
  }

  setGlow(color: number | null, alpha = 0.8): void {
    if (color === null) {
      this.glow.alpha = 0;
    } else {
      this.glow.tint = color;
      this.glow.alpha = alpha;
    }
  }

  /** Outline affordance (see PermanentSprite.setOutline). */
  setOutline(kind: 'select' | 'selected' | null): void {
    if (kind === this.outlineKind) return;
    this.outlineKind = kind;
    if (!this.outlineG) {
      this.outlineG = new Graphics();
      this.addChild(this.outlineG);
    }
    const o = this.outlineG;
    o.clear();
    if (kind) {
      const color = kind === 'selected' ? COLORS.selectedOutline : COLORS.selectableOutline;
      o.roundRect(-MTG_CARD_W / 2 - 4, -MTG_CARD_H / 2 - 4, MTG_CARD_W + 8, MTG_CARD_H + 8, 12)
        .stroke({ width: kind === 'selected' ? 4.5 : 3.5, color, alpha: 1 });
    }
  }
  private outlineG: Graphics | null = null;
  private outlineKind: 'select' | 'selected' | null = null;
}

export class PermanentSprite extends Container {
  readonly instanceId: string;
  card: MtgCardInstance;
  /** Inner container carries the tap rotation so glows stay upright. */
  private body = new Container();
  private glow: Sprite;
  private ptText: Text;
  private badge: Text;
  private chips: Text;
  private lastTapped: boolean | null = null;
  private selectedOutline: Graphics | null = null;
  /** Per-attacker target chip (item C redesign, 2026-07-10): shown ONLY on a
   *  STAGED attacker while an opposing planeswalker exists. Visibly a
   *  TOGGLE — pill background + "→ <target>" text — never a commit. Sits
   *  above the card, outside `body`, so it stays upright even if the sprite
   *  later tilts. Click cycles ONLY this attacker's target. */
  private targetChip = new Container();
  private targetChipBg = new Graphics();
  private targetChipText: Text;
  private targetChipOnTap: (() => void) | null = null;

  /** The visual face (frame + art + name) — rebuilt on transform. */
  private face = new Container();
  private faceEntityId = '';
  /** True when buildFace fell back to procedural art (no crop loaded yet). */
  private artProcedural = false;

  /** Repaint the face if a crop that was missing when this was built has since
   *  lazy-loaded (deck-scoped preload upgrades opponent/cube art on demand). */
  refreshArtIfUpgraded(): void {
    if (this.artProcedural && mtgArt.hasCrop(artKeyFor(this.card.entityId))) this.buildFace(this.card);
  }

  constructor(card: MtgCardInstance) {
    super();
    this.instanceId = card.id;
    this.card = card;
    this.hitArea = new Rectangle(-PERM_W / 2 - 6, -PERM_H / 2 - 6, PERM_W + 12, PERM_H + 12);

    this.glow = new Sprite(glowTexture(COLORS.attackGlow));
    this.glow.anchor.set(0.5);
    this.glow.blendMode = 'add';
    this.glow.scale.set((PERM_W * 2.4) / 256, (PERM_H * 1.9) / 256);
    this.glow.alpha = 0;
    this.addChild(this.glow);
    this.addChild(this.body);

    this.body.addChild(this.face);
    this.buildFace(card);

    this.ptText = new Text({
      text: '',
      style: new TextStyle({ fontFamily: FONT_NUMBER, fontSize: 13, fontWeight: '900', fill: 0xffffff, stroke: { color: 0x000000, width: 3.5 } }),
    });
    this.ptText.anchor.set(1, 1);
    this.ptText.position.set(PERM_W / 2 - 3, PERM_H / 2 - 2);
    this.body.addChild(this.ptText);

    this.badge = new Text({
      text: '',
      style: new TextStyle({ fontFamily: FONT_NUMBER, fontSize: 13, fontWeight: '900', fill: 0xffcf5e, stroke: { color: 0x000000, width: 3 } }),
    });
    this.badge.anchor.set(0, 0);
    this.badge.position.set(-PERM_W / 2 + 3, -PERM_H / 2 + 16);
    this.body.addChild(this.badge);

    this.chips = new Text({
      text: '',
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 9.5, fontWeight: 'bold', fill: 0xa8e6a0, stroke: { color: 0x000000, width: 2.5 } }),
    });
    this.chips.anchor.set(0, 1);
    this.chips.position.set(-PERM_W / 2 + 3, PERM_H / 2 - 2);
    this.body.addChild(this.chips);

    // Target chip (item C): pill sits above the card, hidden until a caller
    // opts it in via setTargetChip. ORANGE-RED = staged/targeted, matching the
    // outline affordance language (theme.ts COLORS comment).
    this.targetChipText = new Text({
      text: '',
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 11, fontWeight: 'bold', fill: 0xffffff }),
    });
    this.targetChipText.anchor.set(0.5);
    this.targetChip.addChild(this.targetChipBg, this.targetChipText);
    this.targetChip.position.set(0, -PERM_H / 2 - 14);
    this.targetChip.visible = false;
    this.targetChip.eventMode = 'static';
    this.targetChip.cursor = 'pointer';
    // Generous tap zone for the pill itself (it's small; misses were reading
    // as "not clickable").
    this.targetChip.hitArea = new Rectangle(-46, -14, 92, 28);
    // The chip acts on pointerDOWN — but the parent permanent acts on
    // pointerTAP (pointer-up; bindPermanent line ~1885), a SEPARATE event
    // that a stopPropagation on the down does NOT silence. Batch 11 moved
    // the chip to pointerdown yet the card's tap still fired after it,
    // unstaging the attacker and wiping the aim in the same click — the
    // THIRD sighting of "the pips aren't clickable" (batch 12, proven by a
    // real-pointer e2e spy). The chip must swallow the ENTIRE gesture:
    // down (acts), up and tap (silenced), so the card's stage/unstage
    // toggle never sees it.
    this.targetChip.on('pointerdown', (e) => {
      e.stopPropagation(); // per-attacker TOGGLE, distinct from the card-tap stage/unstage
      this.targetChipOnTap?.();
    });
    this.targetChip.on('pointerup', (e) => e.stopPropagation());
    this.targetChip.on('pointertap', (e) => e.stopPropagation());
    this.addChild(this.targetChip); // outside `body`: stays upright under tap rotation
  }

  /** The pill's live screen bounds when visible (the table-level tap
   *  fallback routes clicks through this), else null. */
  targetChipBounds(): { x: number; y: number; width: number; height: number } | null {
    if (!this.targetChip.visible) return null;
    const b = this.targetChip.getBounds();
    return { x: b.x, y: b.y, width: b.width, height: b.height };
  }

  /** Show/hide the per-attacker target chip and (re)bind its tap callback.
   *  `text === null` hides it; otherwise it reads e.g. "→ Player" / "→ Gideon". */
  setTargetChip(text: string | null, onTap?: () => void): void {
    this.targetChip.visible = text !== null;
    // THE batch-12 root cause of "the pips aren't clickable": Pixi v8 prunes
    // hit-testing for the WHOLE subtree outside a container's hitArea, and
    // this sprite's hitArea ends 6px above the card — the pill (centered
    // ~14px above, ~17px tall) was visible but never hit-testable, so its
    // pointerdown (the batch-11 ordering fix) could not fire. While the chip
    // shows, extend the hit region to cover it; restore when hidden.
    this.hitArea = text !== null
      ? new Rectangle(-PERM_W / 2 - 6, -PERM_H / 2 - 28, PERM_W + 12, PERM_H + 34)
      : new Rectangle(-PERM_W / 2 - 6, -PERM_H / 2 - 6, PERM_W + 12, PERM_H + 12);
    if (text === null) { this.targetChipOnTap = null; return; }
    this.targetChipOnTap = onTap ?? null;
    if (this.targetChipText.text !== text) {
      this.targetChipText.text = text;
      const w = this.targetChipText.width + 12, h = this.targetChipText.height + 6;
      this.targetChipBg.clear()
        .roundRect(-w / 2, -h / 2, w, h, 5).fill({ color: COLORS.selectedOutline, alpha: 0.92 })
        .roundRect(-w / 2, -h / 2, w, h, 5).stroke({ width: 1, color: 0x000000, alpha: 0.6 });
    }
  }

  /** (Re)paint frame + art + name for the card's CURRENT face. Called at
   *  construction and again when the entityId swaps (transform). */
  private buildFace(card: MtgCardInstance): void {
    this.faceEntityId = card.entityId;
    this.face.removeChildren().forEach(ch => ch.destroy({ children: true }));

    const behavior = behaviorOf(card);
    const g = new Graphics();
    g.roundRect(-PERM_W / 2 + 3, -PERM_H / 2 + 4, PERM_W, PERM_H, 8).fill({ color: 0x000000, alpha: 0.4 });
    g.roundRect(-PERM_W / 2, -PERM_H / 2, PERM_W, PERM_H, 8).fill({ color: frameColor(primaryType(behavior)) });
    g.roundRect(-PERM_W / 2, -PERM_H / 2, PERM_W, PERM_H, 8).stroke({ width: 2, color: 0x0d0b08 });
    this.face.addChild(g);

    // Tokens/lifted templates borrow their source card's art (artKeyFor).
    // Remember if we fell back to procedural art: with deck-scoped preloading the
    // real crop may arrive LATER (lazy fetch), and a cached permanent won't
    // otherwise repaint — refreshArtIfUpgraded() rebuilds once it lands.
    this.artProcedural = !mtgArt.hasCrop(artKeyFor(card.entityId));
    const art = mtgArt.artSprite(artKeyFor(card.entityId), behavior.types.includes('creature') ? 'minion' : 'spell', PERM_W - 8, PERM_H - 34);
    art.position.set(0, -6);
    const mask = new Graphics();
    mask.roundRect(-PERM_W / 2 + 4, -PERM_H / 2 + 16, PERM_W - 8, PERM_H - 34, 5).fill(0xffffff);
    art.mask = mask;
    this.face.addChild(art, mask);

    const name = new Text({
      text: behavior.name ?? card.name,
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 8.5, fontWeight: 'bold', fill: COLORS.parchment, stroke: { color: 0x000000, width: 2 } }),
    });
    name.anchor.set(0.5);
    name.position.set(0, -PERM_H / 2 + 9);
    this.face.addChild(name);
  }

  /** Instance counters that are rules bookkeeping, not player-facing state —
   *  rendered specially (plus1/lore) or not at all. Everything else numeric
   *  renders as a generic chip (charge, oil, stun, …) SO LONG AS it doesn't
   *  match {@link INTERNAL_COUNTER} — that guard keeps engine bookkeeping the
   *  client didn't anticipate (turn-stamps, seq latches, granted-cast windows)
   *  off the card face instead of leaking it as garbled chip text. */
  private static readonly HIDDEN_COUNTERS = new Set([
    'damage', 'loyalty', 'plus1', 'lore', 'impulseTurn', 'ambushTurn',
    'attachedSeq', 'enteredOnTurn', 'grantedCastTurn', 'castWindow',
  ]);
  /** Convention for engine-internal per-instance state: timestamps, sequence
   *  latches, activation counters, granted-cast bookkeeping. Never a chip. */
  private static readonly INTERNAL_COUNTER =
    /(turn|seq|window|stamp|granted|impulse|ambush|attached|entered)/i;

  update(state: MState, card: MtgCardInstance, hostTapped = false): void {
    this.card = card;
    const behavior = behaviorOf(card);
    const c = (card.counters ?? {}) as Record<string, unknown>;

    // Transform: the instance kept its id but wears a new face — flip it.
    // Claim the new face id NOW (not inside the deferred .then): a re-render
    // during the 160ms shrink must not see a stale id and restart the flip.
    // killTweensOf resolves the superseded shrink, so guard the rebuild on the
    // id still being current and always build the LATEST face (this.card).
    if (card.entityId !== this.faceEntityId) {
      this.faceEntityId = card.entityId;
      killTweensOf(this.face.scale);
      const half = 160;
      const target = card.entityId;
      void animateProps(this.face.scale as unknown as Record<string, number>, { x: 0 }, { duration: half, ease: easings.quadIn })
        .then(() => {
          if (this.destroyed || this.faceEntityId !== target) return; // superseded by a newer flip
          this.buildFace(this.card);
          this.face.scale.x = 0;
          return animateProps(this.face.scale as unknown as Record<string, number>, { x: 1 }, { duration: half, ease: easings.quadOut });
        });
    }

    // Tap: Arena-style — a quick PARTIAL turn plus a gray-out, not a hard 90°.
    const tapped = !!c.tapped;
    // Attachments (Equipment/Auras) aren't tapped themselves, but should TILT
    // with their host so the whole assembly reads as tapped (dogfood #6). Tilt
    // follows the combined state; the gray-out stays keyed to the card's OWN
    // tapped so an untapped equipment on a tapped creature isn't dimmed.
    const visTapped = tapped || hostTapped;
    const tapAngle = visTapped ? 0.48 : 0; // ≈27°
    if (this.lastTapped === null) {
      this.body.rotation = tapAngle; // first sync: no animation
    } else if (visTapped !== this.lastTapped) {
      killTweensOf(this.body);
      animateProps(this.body, { rotation: tapAngle }, { duration: 240, ease: easings.quadOut });
    }
    this.body.tint = tapped ? 0x8b8b8b : 0xffffff;
    this.lastTapped = visTapped;

    // LIVE creature-ness through the layer fold: animated lands and elk'd
    // permanents show P/T; a permanent that stopped being a creature doesn't.
    // Face-down permanents (morph/manifest) are the exception: the engine folds
    // their CR 613 P/T BEFORE redaction and ships it opaquely on the projected
    // entity — an opponent never receives the real card, so re-folding our view
    // would be wrong (or reach for absent data). Read the pre-computed stats.
    const faceDown = !!c.faceDown || card.entityId === 'face_down_creature';
    const creatureNow = faceDown || isCreatureNow(state, card);
    if (creatureNow) {
      const power = faceDown ? ((card as { power?: number }).power ?? 0) : calculatePower(state, card);
      const tough = faceDown ? ((card as { toughness?: number }).toughness ?? 0) : calculateToughness(state, card);
      const damage = (c.damage as number | undefined) ?? 0;
      this.ptText.text = `${power}/${tough - damage < tough ? `${tough - damage}` : tough}`;
      this.ptText.style.fill = damage > 0 ? 0xff8878 : (power > (behavior.power ?? 0) ? COLORS.healthGreen : 0xffffff);
    } else if (behavior.types.includes('planeswalker')) {
      this.ptText.text = `◆${(c.loyalty as number | undefined) ?? 0}`;
      this.ptText.style.fill = 0xffe28a;
    } else {
      this.ptText.text = '';
    }

    // STATUS BADGES ARE LIVE (dogfood batch 3): every predicate reads the
    // rules FOLDS (hasKeyword — printed + granted + modifiers), never a raw
    // counter or printed prop. A hasted creature is NOT sick even though its
    // summoningSickness counter is true (the counter tracks entry timing; the
    // RULE is sickness-minus-haste), and a creature GRANTED flying shows the
    // wing the moment the grant lands.
    const badges: string[] = [];
    if (c.attacking) badges.push('⚔');
    if (typeof c.blocking === 'string' && c.blocking !== '') badges.push('🛡');
    if (c.summoningSickness && creatureNow && !faceDown && !hasKeyword(state, card, 'haste')) badges.push('z');
    if (creatureNow && !faceDown && hasKeyword(state, card, 'flying')) badges.push('☁');
    // Space-separated: emoji glyphs (☁/⚔/🛡) overflow their advance width and
    // clash with neighbors when concatenated bare (batch 7 C — flying + sick).
    this.badge.text = badges.join(' ');

    const chips: string[] = [];
    if ((c.plus1 as number | undefined ?? 0) > 0) chips.push(`+${c.plus1}/+${c.plus1}`);
    if ((c.lore as number | undefined ?? 0) > 0) chips.push(`Ch.${'I'.repeat(Math.min(c.lore as number, 4))}`);
    if (c.attachedTo) chips.push('◈');
    // the generic tail: any OTHER numeric counter is player-facing state
    // (charge, oil, stun, …) — render it without knowing its name
    for (const [key, value] of Object.entries(c)) {
      if (typeof value !== 'number' || value <= 0) continue;
      if (PermanentSprite.HIDDEN_COUNTERS.has(key) || key.startsWith('activations_')) continue;
      if (PermanentSprite.INTERNAL_COUNTER.test(key)) continue; // engine bookkeeping — never a chip
      chips.push(`${key.replace(/_/g, ' ')} ${value}`);
    }
    this.chips.text = chips.join(' ');
    // An attached permanent (equipment/aura) tucks BEHIND its host with only its
    // top edge peeking, so the default bottom-left chip line hides in the overlap
    // — Jitte's charge counters vanish (most painful on an opponent's creature).
    // Float the chips to the visible top-right corner while attached.
    if (c.attachedTo) {
      this.chips.anchor.set(1, 0);
      this.chips.position.set(PERM_W / 2 - 3, -PERM_H / 2 + 2);
    } else {
      this.chips.anchor.set(0, 1);
      this.chips.position.set(-PERM_W / 2 + 3, PERM_H / 2 - 2);
    }
  }

  /** HS-style combat jab: the body darts toward (ox, oy) and recoils. */
  lunge(ox: number, oy: number, delayMs = 0, onImpact?: () => void): void {
    killTweensOf(this.body.position);
    void animateProps(this.body.position as unknown as Record<string, number>, { x: ox, y: oy }, { duration: 130, delay: delayMs, ease: easings.quadIn })
      .then(() => {
        onImpact?.();
        if (this.destroyed) return;
        return animateProps(this.body.position as unknown as Record<string, number>, { x: 0, y: 0 }, { duration: 260, ease: easings.quadOut });
      });
  }

  /** The outline affordance: 'select' = green (actionable now), 'selected'
   *  = orange-red (staged/toggled). Replaces the too-subtle soft glows. */
  setOutline(kind: 'select' | 'selected' | null): void {
    if (kind === this.outlineKind) return;
    this.outlineKind = kind;
    if (!this.selectedOutline) {
      this.selectedOutline = new Graphics();
      // inside `body` so the outline follows the tap rotation
      this.body.addChild(this.selectedOutline);
    }
    const o = this.selectedOutline;
    o.clear();
    if (kind) {
      const color = kind === 'selected' ? COLORS.selectedOutline : COLORS.selectableOutline;
      o.roundRect(-PERM_W / 2 - 4, -PERM_H / 2 - 4, PERM_W + 8, PERM_H + 8, 10)
        .stroke({ width: kind === 'selected' ? 4 : 3, color, alpha: 1 });
      o.roundRect(-PERM_W / 2 - 7, -PERM_H / 2 - 7, PERM_W + 14, PERM_H + 14, 12)
        .stroke({ width: 1.5, color: 0x000000, alpha: 0.55 });
    }
  }
  private outlineKind: 'select' | 'selected' | null = null;

  setSelected(on: boolean): void {
    this.setOutline(on ? 'selected' : null);
  }

  setGlow(color: number | null, alpha = 0.6): void {
    if (color === null) {
      this.glow.alpha = 0;
    } else {
      this.glow.tint = color;
      this.glow.alpha = alpha;
    }
  }
}
