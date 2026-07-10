// ─── Battlefield minion token ────────────────────────────────────────────────
// Oval portrait with attack/health gems and status dressing (taunt shield,
// divine shield sheen, frozen ice, sleep Zzz, ready/target glows).

import { Container, Ellipse, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import { COLORS, FONT_DISPLAY, LAYOUT } from '../../theme';
import { glowTexture } from '../../core/draw';
import { artSprite } from './art';
import { statGem, setGemValue } from './cardSprite';
import type { HState, HSCardInstance } from './engine';
import { behaviorOf, calculateAttack, minionCurrentHealth, calculateHealth, hasDivineShield } from './engine';

const W = LAYOUT.minion.w;
const H = LAYOUT.minion.h;

export class MinionSprite extends Container {
  readonly instanceId: string;
  card: HSCardInstance;

  private readonly ringGlow: Sprite;
  private readonly atkGem: Container;
  private readonly hpGem: Container;
  private readonly tauntRing: Graphics;
  private readonly shieldAura: Sprite;
  private readonly iceOverlay: Graphics;
  private readonly sleepTag: Text;

  constructor(card: HSCardInstance) {
    super();
    this.instanceId = card.id;
    this.card = card;
    // hit the token oval, not the glow halo
    this.hitArea = new Ellipse(0, 0, W / 2 + 8, H / 2 + 8);

    // affordance glow (ready to attack / valid target)
    this.ringGlow = new Sprite(glowTexture(COLORS.attackGlow));
    this.ringGlow.anchor.set(0.5);
    this.ringGlow.blendMode = 'add';
    this.ringGlow.scale.set((W * 2.1) / 256, (H * 1.85) / 256);
    this.ringGlow.alpha = 0;
    this.addChild(this.ringGlow);

    // taunt shield ring behind the portrait
    this.tauntRing = new Graphics();
    this.tauntRing.ellipse(0, 0, W / 2 + 9, H / 2 + 9).fill({ color: 0x4a3b1c });
    this.tauntRing.ellipse(0, 0, W / 2 + 9, H / 2 + 9).stroke({ width: 4, color: 0x866b3a });
    this.tauntRing.visible = false;
    this.addChild(this.tauntRing);

    // shadow
    const shadow = new Graphics();
    shadow.ellipse(3, 6, W / 2 + 2, H / 2 + 2).fill({ color: 0x000000, alpha: 0.45 });
    this.addChild(shadow);

    // portrait (real crop when the DSL assets ship one, procedural otherwise)
    const art = artSprite(card.entityId, 'minion', W + 14, H + 14);
    const mask = new Graphics();
    mask.ellipse(0, 0, W / 2, H / 2).fill(0xffffff);
    art.mask = mask;
    this.addChild(art, mask);

    // rim
    const rim = new Graphics();
    rim.ellipse(0, 0, W / 2, H / 2).stroke({ width: 4, color: 0x191009 });
    rim.ellipse(0, 0, W / 2 - 3, H / 2 - 3).stroke({ width: 1.5, color: COLORS.gold, alpha: 0.4 });
    this.addChild(rim);

    // divine shield golden aura
    this.shieldAura = new Sprite(glowTexture(COLORS.shieldGold, 256, 0.3));
    this.shieldAura.anchor.set(0.5);
    this.shieldAura.blendMode = 'add';
    this.shieldAura.scale.set((W * 1.75) / 256, (H * 1.55) / 256);
    this.shieldAura.alpha = 0;
    this.addChild(this.shieldAura);

    // frozen overlay
    this.iceOverlay = new Graphics();
    this.iceOverlay.ellipse(0, 0, W / 2 + 2, H / 2 + 2).fill({ color: COLORS.frost, alpha: 0.28 });
    this.iceOverlay.ellipse(0, 0, W / 2 + 2, H / 2 + 2).stroke({ width: 3, color: COLORS.frost, alpha: 0.7 });
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.4;
      const x = Math.cos(a) * W * 0.28;
      const y = Math.sin(a) * H * 0.3;
      this.iceOverlay.poly([x, y - 8, x + 5, y + 4, x - 5, y + 4]).fill({ color: 0xdff4ff, alpha: 0.75 });
    }
    this.iceOverlay.visible = false;
    this.addChild(this.iceOverlay);

    // sleeping Zzz
    this.sleepTag = new Text({
      text: 'Zz',
      style: new TextStyle({
        fontFamily: FONT_DISPLAY,
        fontSize: 26,
        fontWeight: 'bold',
        fill: 0xbcd3e8,
        stroke: { color: 0x0a1522, width: 4 },
      }),
    });
    this.sleepTag.anchor.set(0.5);
    this.sleepTag.position.set(W * 0.28, -H * 0.34);
    this.sleepTag.visible = false;
    this.addChild(this.sleepTag);

    // stat gems
    this.atkGem = statGem(COLORS.attackYellow, 0, 17);
    this.atkGem.position.set(-W / 2 + 4, H / 2 - 6);
    this.addChild(this.atkGem);
    this.hpGem = statGem(COLORS.healthRed, 0, 17);
    this.hpGem.position.set(W / 2 - 4, H / 2 - 6);
    this.addChild(this.hpGem);
  }

  /** Refresh stats + status dressing from authoritative state. */
  update(state: HState, card: HSCardInstance, canAttackNow: boolean): void {
    this.card = card;
    const behavior = behaviorOf(card);

    const atk = calculateAttack(state, card);
    const baseAtk = behavior.baseAttack ?? 0;
    setGemValue(this.atkGem, atk, atk > baseAtk ? COLORS.healthGreen : 0xffffff);

    const maxHp = calculateHealth(state, card);
    const hp = minionCurrentHealth(state, card);
    const baseHp = behavior.baseHealth ?? 0;
    const hpTint = hp < maxHp ? COLORS.healthRed : maxHp > baseHp ? COLORS.healthGreen : 0xffffff;
    setGemValue(this.hpGem, hp, hp < maxHp ? 0xff8878 : hpTint === COLORS.healthGreen ? COLORS.healthGreen : 0xffffff);

    this.tauntRing.visible = behavior.taunt === true;
    this.shieldAura.alpha = hasDivineShield(state, card.id) ? 0.55 : 0;
    this.iceOverlay.visible = card.counters?.frozen === true;
    this.sleepTag.visible = card.counters?.summoningSickness === true;

    this.setReady(canAttackNow);
  }

  // Outline affordance language: GREEN ring = actionable now (can attack /
  // legal target), ORANGE-RED ring = staged. Soft glows retired (too subtle).
  setReady(ready: boolean): void {
    this.flagReady = ready;
    this.redrawOutline();
  }

  setTargetable(on: boolean): void {
    this.flagTargetable = on;
    this.redrawOutline();
  }

  setSelected(on: boolean): void {
    this.flagSelected = on;
    this.redrawOutline();
  }

  private redrawOutline(): void {
    const kind = this.flagSelected ? 'selected' : (this.flagTargetable || this.flagReady) ? 'select' : null;
    if (kind === this.outlineKind) return;
    this.outlineKind = kind;
    this.ringGlow.alpha = 0; // legacy glow stays dark
    if (!this.outlineRing) {
      this.outlineRing = new Graphics();
      this.addChild(this.outlineRing);
    }
    const o = this.outlineRing;
    o.clear();
    if (kind) {
      const color = kind === 'selected' ? COLORS.selectedOutline : COLORS.selectableOutline;
      o.ellipse(0, 0, W / 2 + 6, H / 2 + 6).stroke({ width: kind === 'selected' ? 4.5 : 3.5, color });
      o.ellipse(0, 0, W / 2 + 9, H / 2 + 9).stroke({ width: 1.5, color: 0x000000, alpha: 0.55 });
    }
  }
  private flagReady = false;
  private flagTargetable = false;
  private flagSelected = false;
  private outlineKind: 'select' | 'selected' | null = null;
  private outlineRing: Graphics | null = null;
}
