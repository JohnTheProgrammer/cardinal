// ─── HUD: mana, end turn, deck counters, toasts, game-over ──────────────────

import { Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import { COLORS, FONT_DISPLAY, FONT_NUMBER, FONT_BODY, LAYOUT, STAGE_W, STAGE_H } from '../../theme';
import { animate, animateProps, easings } from '../../core/tween';
export { Toast, GameOverOverlay } from '../../runtime/widgets';
import type { HState } from './engine';
import { HUMAN, AI } from './engine';

export class ManaBar extends Container {
  private squares: Graphics[] = [];
  private labelText: Text;
  private readonly size: number;

  constructor(compact = false) {
    super();
    this.size = compact ? 8 : 11;
    this.labelText = new Text({
      text: '0/0',
      style: new TextStyle({
        fontFamily: FONT_NUMBER,
        fontSize: compact ? 13 : 16,
        fontWeight: 'bold',
        fill: 0x7ab8f0,
      }),
    });
    this.labelText.anchor.set(1, 0.5);
    this.labelText.position.set(-8, 0);
    this.addChild(this.labelText);
    for (let i = 0; i < 10; i++) {
      const c = new Graphics();
      this.drawSquare(c, false);
      c.position.set(i * (this.size + 4), 0);
      this.squares.push(c);
      this.addChild(c);
    }
  }

  private drawSquare(g: Graphics, filled: boolean): void {
    const s = this.size;
    g.clear();
    g.rect(-s / 2, -s / 2, s, s).fill({ color: filled ? 0x4a90e0 : 0x2e2e33 });
    g.rect(-s / 2, -s / 2, s, s).stroke({ width: 1, color: filled ? 0x7ab8f0 : 0x5a5a60 });
  }

  set(current: number, max: number): void {
    this.labelText.text = `${current}/${max}`;
    this.squares.forEach((c, i) => {
      c.visible = i < Math.max(max, 0) || i < current;
      this.drawSquare(c, i < current);
    });
  }
}

export class EndTurnButton extends Container {
  private labelText: Text;
  private plate: Graphics;
  private enabled = false;
  private readonly w: number;
  private readonly h: number;
  onClick?: () => void;

  constructor(w = 340, h = 32, fontSize = 17) {
    super();
    this.w = w;
    this.h = h;
    this.plate = new Graphics();
    this.addChild(this.plate);
    this.labelText = new Text({
      text: 'END TURN',
      style: new TextStyle({
        fontFamily: FONT_DISPLAY,
        fontSize,
        fontWeight: 'bold',
        fill: 0x6b6558,
        letterSpacing: fontSize > 13 ? 2 : 1,
      }),
    });
    this.labelText.anchor.set(0.5);
    this.addChild(this.labelText);
    this.draw(false);

    this.eventMode = 'static';
    this.cursor = 'pointer';
    this.on('pointertap', () => {
      if (this.enabled) this.onClick?.();
    });
    this.on('pointerover', () => {
      if (this.enabled) this.scale.set(1.06);
    });
    this.on('pointerout', () => this.scale.set(1));
  }

  private draw(on: boolean): void {
    // flat utility button (Cockatrice pivot)
    const g = this.plate;
    g.clear();
    g.rect(-this.w / 2, -this.h / 2, this.w, this.h).fill({ color: on ? 0x2e4a2e : 0x2e2e31 });
    g.rect(-this.w / 2, -this.h / 2, this.w, this.h).stroke({ width: 1, color: on ? 0x58e06a : 0x77777d });
    this.labelText.style.fill = on ? 0x9ef29b : 0x8f8f94;
  }

  set(on: boolean, text = 'END TURN'): void {
    this.enabled = on;
    this.labelText.text = text;
    this.draw(on);
    this.cursor = on ? 'pointer' : 'default';
  }
}



export function buildStatePanel(state: HState): string {
  // small debug line under the enemy deck — turn + phase
  return `Turn ${state.turnState.turnNumber + 1} · ${state.turnState.phaseId ?? 'setup'} · ${
    state.turnState.activePlayerId === HUMAN ? 'You' : state.turnState.activePlayerId === AI ? 'Enemy' : '—'
  }`;
}
