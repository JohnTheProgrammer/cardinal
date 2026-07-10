// ─── Full card face (hand, mulligan, reveal) ─────────────────────────────────
// Entirely procedural: frame, gem, art, name plate and rules text drawn with
// Graphics + generated textures. Anchored at center.

import { Container, Graphics, Rectangle, Sprite, Text, TextStyle } from 'pixi.js';
import { COLORS, FONT_DISPLAY, FONT_NUMBER, FONT_BODY, LAYOUT } from '../../theme';
import { glowTexture, gradientTexture } from '../../core/draw';
import { artSprite, fullCardTexture } from './art';
import type { HSCardInstance, HSCardDef } from './engine';

const W = LAYOUT.card.w;
const H = LAYOUT.card.h;

function frameColor(type: string, entityId: string): number {
  if (entityId === 'the_coin') return COLORS.frameCoin;
  switch (type) {
    case 'spell': return COLORS.frameSpell;
    case 'weapon': return COLORS.frameWeapon;
    default: return COLORS.frameMinion;
  }
}

/** Hexagonal stat gem with a bold number. */
export function statGem(color: number, value: number, radius = 21): Container {
  const c = new Container();
  const g = new Graphics();
  const pts: number[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    pts.push(Math.cos(a) * radius, Math.sin(a) * radius);
  }
  g.poly(pts).fill({ color });
  g.poly(pts).stroke({ width: 3, color: 0x120c04, alpha: 0.9 });
  // top gloss
  g.poly(pts.map((v, i) => (i % 2 === 1 ? v * 0.55 - radius * 0.32 : v * 0.62))).fill({ color: 0xffffff, alpha: 0.18 });
  c.addChild(g);
  const t = new Text({
    text: `${value}`,
    style: new TextStyle({
      fontFamily: FONT_NUMBER,
      fontSize: radius * 1.15,
      fontWeight: '900',
      fill: 0xffffff,
      stroke: { color: 0x000000, width: 4, join: 'round' },
    }),
  });
  t.anchor.set(0.5);
  t.y = 1;
  c.addChild(t);
  (c as Container & { valueText: Text }).valueText = t;
  return c;
}

export function setGemValue(gem: Container, value: number, tint?: number): void {
  const t = (gem as Container & { valueText?: Text }).valueText;
  if (!t) return;
  t.text = `${value}`;
  if (tint !== undefined) t.style.fill = tint;
}

export class CardSprite extends Container {
  readonly instanceId: string;
  readonly card: HSCardInstance;
  readonly def: HSCardDef | undefined;
  private glow: Sprite;
  /** Where the fan layout wants this card (so hover can restore it). */
  home = { x: 0, y: 0, rotation: 0, scale: 1 };

  constructor(card: HSCardInstance, def: HSCardDef | undefined) {
    super();
    this.instanceId = card.id;
    this.card = card;
    this.def = def;
    // pointer events must respect the card rectangle, not the halo sprite
    this.hitArea = new Rectangle(-W / 2, -H / 2, W, H);

    const type = def?.type ?? card.type ?? 'minion';
    const frame = frameColor(type, card.entityId);
    // Presentation truth lives on the DSL card def (text / race / art fields).
    const artKey = def?.art?.replace(/\.\w+$/, '') ?? card.entityId;

    // hover/playable glow (behind everything)
    this.glow = new Sprite(glowTexture(COLORS.playableGlow));
    this.glow.anchor.set(0.5);
    this.glow.blendMode = 'add';
    this.glow.scale.set((W * 1.9) / 256, (H * 1.5) / 256);
    this.glow.alpha = 0;
    this.addChild(this.glow);

    // Finished full-card render available? Use it as-is: stats, text and gems
    // are baked into the render (this face is for STATIC presentations — live
    // entities on the battlefield use MinionSprite + the art crop instead).
    const fullTex = fullCardTexture(artKey);
    if (fullTex) {
      const face = new Sprite(fullTex);
      face.anchor.set(0.5);
      // HS renders carry transparent margin (gem/banner overhang), so the card
      // body is smaller than the bitmap — oversize slightly to compensate.
      const scale = (H / fullTex.height) * 1.16;
      face.scale.set(scale);
      this.addChild(face);
      return;
    }

    // drop shadow
    const shadow = new Graphics();
    shadow.roundRect(-W / 2 + 5, -H / 2 + 9, W, H, 14).fill({ color: 0x000000, alpha: 0.45 });
    this.addChild(shadow);

    // base card
    const base = new Graphics();
    base.roundRect(-W / 2, -H / 2, W, H, 13).fill({ color: frame });
    base.roundRect(-W / 2, -H / 2, W, H, 13).stroke({ width: 3, color: 0x0d0a06, alpha: 0.95 });
    base.roundRect(-W / 2 + 3, -H / 2 + 3, W - 6, H - 6, 11).stroke({ width: 1.5, color: COLORS.gold, alpha: 0.35 });
    this.addChild(base);

    // parchment sheen down the frame
    const sheen = new Sprite(gradientTexture([[0, 0xffffff, 0.14], [0.25, 0xffffff, 0.03], [1, 0x000000, 0.25]]));
    sheen.width = W - 6;
    sheen.height = H - 6;
    sheen.position.set(-W / 2 + 3, -H / 2 + 3);
    this.addChild(sheen);

    // ── art window
    const artH = H * 0.42;
    const art = artSprite(artKey, type === 'spell' ? 'spell' : type === 'weapon' ? 'weapon' : 'minion', W - 16, artH);
    art.position.set(0, -H / 2 + 26 + artH / 2);
    const artMask = new Graphics();
    artMask.roundRect(-W / 2 + 8, -H / 2 + 26, W - 16, artH, 8).fill(0xffffff);
    art.mask = artMask;
    this.addChild(art, artMask);
    const artRim = new Graphics();
    artRim.roundRect(-W / 2 + 8, -H / 2 + 26, W - 16, artH, 8).stroke({ width: 2, color: COLORS.goldDark, alpha: 0.9 });
    this.addChild(artRim);

    // ── name plate
    const nameY = -H / 2 + 26 + artH;
    const plate = new Graphics();
    plate.roundRect(-W / 2 + 6, nameY - 1, W - 12, 26, 7).fill({ color: 0x120d07, alpha: 0.92 });
    plate.roundRect(-W / 2 + 6, nameY - 1, W - 12, 26, 7).stroke({ width: 1.5, color: COLORS.gold, alpha: 0.5 });
    this.addChild(plate);
    const name = new Text({
      text: card.name,
      style: new TextStyle({
        fontFamily: FONT_DISPLAY,
        fontSize: card.name.length > 17 ? 12 : 14,
        fontWeight: 'bold',
        fill: COLORS.parchment,
        stroke: { color: 0x000000, width: 2 },
      }),
    });
    name.anchor.set(0.5);
    name.position.set(0, nameY + 12);
    this.addChild(name);

    // ── rules text (oracle text from the DSL card def)
    const body = new Text({
      text: def?.text ?? '',
      style: new TextStyle({
        fontFamily: FONT_BODY,
        fontSize: 12.5,
        fill: 0x2a1c0c,
        align: 'center',
        wordWrap: true,
        wordWrapWidth: W - 34,
        lineHeight: 15,
      }),
    });
    // text box (parchment)
    const boxY = nameY + 29;
    const boxH = H / 2 - 6 - boxY - 2 + H / 2; // to bottom edge minus margin
    const box = new Graphics();
    box.roundRect(-W / 2 + 8, boxY, W - 16, H / 2 - boxY - 8, 8).fill({ color: 0xcdbd9d });
    box.roundRect(-W / 2 + 8, boxY, W - 16, H / 2 - boxY - 8, 8).stroke({ width: 1.5, color: 0x6b5636, alpha: 0.8 });
    void boxH;
    this.addChild(box);
    body.anchor.set(0.5);
    body.position.set(0, boxY + (H / 2 - boxY - 8) / 2);
    this.addChild(body);

    // race banner
    if (def?.race) {
      const raceTag = new Text({
        text: def.race.toUpperCase(),
        style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 9, fontWeight: 'bold', fill: 0x5a4526, letterSpacing: 2 }),
      });
      raceTag.anchor.set(0.5, 1);
      raceTag.position.set(0, H / 2 - 10);
      this.addChild(raceTag);
    }

    // ── mana gem
    const gem = new Container();
    const gemBg = new Sprite(glowTexture(COLORS.manaBlueBright));
    gemBg.anchor.set(0.5);
    gemBg.scale.set(0.32);
    gemBg.alpha = 0.7;
    gemBg.blendMode = 'add';
    gem.addChild(gemBg);
    const gemG = new Graphics();
    gemG.circle(0, 0, 19).fill({ color: COLORS.manaBlue });
    gemG.circle(0, 0, 19).stroke({ width: 3, color: 0x0a1a30 });
    gemG.ellipse(0, -7, 12, 6.5).fill({ color: 0xffffff, alpha: 0.28 });
    gem.addChild(gemG);
    const cost = new Text({
      text: `${card.cost}`,
      style: new TextStyle({
        fontFamily: FONT_NUMBER,
        fontSize: 24,
        fontWeight: '900',
        fill: 0xffffff,
        stroke: { color: 0x001030, width: 4, join: 'round' },
      }),
    });
    cost.anchor.set(0.5);
    cost.y = 1;
    gem.addChild(cost);
    gem.position.set(-W / 2 + 6, -H / 2 + 8);
    this.addChild(gem);

    // ── stat gems
    if (type === 'minion') {
      const atk = statGem(COLORS.attackYellow, def?.baseAttack ?? 0, 19);
      atk.position.set(-W / 2 + 8, H / 2 - 8);
      this.addChild(atk);
      const hp = statGem(COLORS.healthRed, def?.baseHealth ?? 0, 19);
      hp.position.set(W / 2 - 8, H / 2 - 8);
      this.addChild(hp);
    } else if (type === 'weapon') {
      const atk = statGem(COLORS.attackYellow, def?.baseAttack ?? 0, 19);
      atk.position.set(-W / 2 + 8, H / 2 - 8);
      this.addChild(atk);
      const dur = statGem(COLORS.armorGray, def?.durability ?? 0, 19);
      dur.position.set(W / 2 - 8, H / 2 - 8);
      this.addChild(dur);
    }
  }

  /** 0 = off; otherwise tint + strength of the halo. */
  /** Outline affordance: green = playable now (replaces the soft glow). */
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
      o.roundRect(-W / 2 - 4, -H / 2 - 4, W + 8, H + 8, 14)
        .stroke({ width: kind === 'selected' ? 5 : 4, color, alpha: 1 });
    }
  }
  private outlineG: Graphics | null = null;
  private outlineKind: 'select' | 'selected' | null = null;

  setGlow(color: number | null, alpha = 0.85): void {
    if (color === null) {
      this.glow.alpha = 0;
    } else {
      this.glow.tint = color;
      this.glow.alpha = alpha;
    }
  }
}

/** Face-down card back (opponent hand, decks) — the baked engraved back. */
