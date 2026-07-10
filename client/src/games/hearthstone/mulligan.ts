// ─── Mulligan overlay ────────────────────────────────────────────────────────
// Rides the engine's pending-choice machinery: shows the dealt hand, lets the
// player mark cards to throw back, submits { replace: [...] } as the answer.

import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import { COLORS, FONT_DISPLAY, STAGE_W, STAGE_H } from '../../theme';
import { animateProps, easings, animate } from '../../core/tween';
import { CardSprite } from './cardSprite';
import type { HSCardInstance } from './engine';
import { cardDef } from './engine';

export class MulliganOverlay extends Container {
  private marked = new Set<string>();
  private cards: CardSprite[] = [];
  private crosses = new Map<string, Graphics>();

  onConfirm?: (replace: string[]) => void;

  constructor() {
    super();
    this.visible = false;
    this.eventMode = 'static';
  }

  async show(hand: HSCardInstance[]): Promise<void> {
    this.removeChildren().forEach(c => c.destroy());
    this.cards = [];
    this.crosses.clear();
    this.marked.clear();
    this.visible = true;
    this.alpha = 0;

    const dim = new Graphics();
    dim.rect(0, 0, STAGE_W, STAGE_H).fill({ color: 0x03060a, alpha: 0.82 });
    this.addChild(dim);

    const title = new Text({
      text: 'CHOOSE CARDS TO REPLACE',
      style: new TextStyle({
        fontFamily: FONT_DISPLAY,
        fontSize: 34,
        fontWeight: 'bold',
        fill: COLORS.gold,
        letterSpacing: 8,
        stroke: { color: 0x000000, width: 4 },
      }),
    });
    title.anchor.set(0.5);
    title.position.set(STAGE_W / 2, 150);
    this.addChild(title);

    const sub = new Text({
      text: 'Click a card to throw it back and draw a new one',
      style: new TextStyle({ fontFamily: FONT_DISPLAY, fontSize: 16, fill: 0x9aa4ac, fontStyle: 'italic' }),
    });
    sub.anchor.set(0.5);
    sub.position.set(STAGE_W / 2, 192);
    this.addChild(sub);

    // keepable cards (the Coin is shown but locked)
    const n = hand.length;
    const gap = Math.min(230, 1100 / Math.max(1, n - 1) + 160);
    hand.forEach((card, i) => {
      const sprite = new CardSprite(card, cardDef(card.entityId));
      const x = STAGE_W / 2 + (i - (n - 1) / 2) * gap;
      const y = STAGE_H / 2 + 10;
      sprite.position.set(x, y + 60);
      sprite.scale.set(1.28);
      sprite.alpha = 0;
      this.addChild(sprite);
      this.cards.push(sprite);
      animateProps(sprite, { y, alpha: 1 }, { duration: 380, delay: i * 90, ease: easings.backOut });

      const locked = card.entityId === 'the_coin';
      if (locked) {
        sprite.setGlow(COLORS.gold, 0.4);
        return;
      }
      sprite.eventMode = 'static';
      sprite.cursor = 'pointer';
      sprite.on('pointertap', () => this.toggle(card.id, sprite));
      sprite.on('pointerover', () => !this.marked.has(card.id) && sprite.setGlow(COLORS.hoverGlow, 0.5));
      sprite.on('pointerout', () => !this.marked.has(card.id) && sprite.setGlow(null));
    });

    // confirm button
    const btn = new Container();
    const bp = new Graphics();
    bp.rect(-120, -22, 240, 44).fill({ color: 0x2e4a2e });
    bp.rect(-120, -22, 240, 44).stroke({ width: 1, color: 0x58e06a });
    btn.addChild(bp);
    const bl = new Text({
      text: 'CONFIRM',
      style: new TextStyle({ fontFamily: FONT_DISPLAY, fontSize: 18, fontWeight: 'bold', fill: 0x9ef29b, letterSpacing: 2 }),
    });
    bl.anchor.set(0.5);
    btn.addChild(bl);
    btn.position.set(STAGE_W / 2, STAGE_H - 130);
    btn.eventMode = 'static';
    btn.cursor = 'pointer';
    btn.on('pointertap', () => this.onConfirm?.([...this.marked]));
    btn.on('pointerover', () => btn.scale.set(1.05));
    btn.on('pointerout', () => btn.scale.set(1));
    this.addChild(btn);

    await animateProps(this, { alpha: 1 }, { duration: 350 });
  }

  private toggle(id: string, sprite: CardSprite): void {
    if (this.marked.has(id)) {
      this.marked.delete(id);
      sprite.setGlow(null);
      const cross = this.crosses.get(id);
      cross?.destroy();
      this.crosses.delete(id);
      animate({ duration: 160, ease: easings.quadOut }, t => sprite.scale.set(1.16 + 0.12 * t));
    } else {
      this.marked.add(id);
      sprite.setGlow(COLORS.bad, 0.75);
      const cross = new Graphics();
      const s = 34;
      cross.moveTo(-s, -s).lineTo(s, s).stroke({ width: 11, color: 0x8e1f14, alpha: 0.95, cap: 'round' });
      cross.moveTo(s, -s).lineTo(-s, s).stroke({ width: 11, color: 0x8e1f14, alpha: 0.95, cap: 'round' });
      cross.moveTo(-s, -s).lineTo(s, s).stroke({ width: 5, color: 0xe04a38, alpha: 0.95, cap: 'round' });
      cross.moveTo(s, -s).lineTo(-s, s).stroke({ width: 5, color: 0xe04a38, alpha: 0.95, cap: 'round' });
      cross.position.set(sprite.x, sprite.y - 10);
      cross.scale.set(0.3);
      this.addChild(cross);
      this.crosses.set(id, cross);
      animate({ duration: 200, ease: easings.backOut }, t => cross.scale.set(0.3 + 0.7 * t));
      animate({ duration: 160, ease: easings.quadOut }, t => sprite.scale.set(1.28 - 0.12 * t));
    }
  }

  async dismiss(): Promise<void> {
    await animateProps(this, { alpha: 0 }, { duration: 300 });
    this.visible = false;
    this.removeChildren().forEach(c => c.destroy());
  }
}
