// ─── Cockatrice-style utility panes ──────────────────────────────────────────
// Pure function over aesthetics (user pivot 2026-07-04): flat desktop-app
// chrome shared by every game. Three pieces:
//   Pane             — bordered titled box (Card Info, Messages, …)
//   LogPane          — the Messages pane: timestamped game log, wheel-scroll
//   flatButton       — Qt-ish button (fill, 1px border, hover brighten)

import { Container, FederatedWheelEvent, Graphics, Text, TextStyle } from 'pixi.js';
import { FLAT, FONT_BODY, STAGE_H, STAGE_W } from '../theme';


/** A titled, bordered utility pane (Card Info, Messages, player blocks). */
export class Pane extends Container {
  readonly content = new Container();
  readonly w: number;
  readonly h: number;

  constructor(title: string, w: number, h: number) {
    super();
    this.w = w;
    this.h = h;
    const g = new Graphics();
    g.rect(0, 0, w, h).fill({ color: FLAT.paneBg });
    g.rect(0, 0, w, h).stroke({ width: 1, color: FLAT.paneBorder });
    g.rect(0, 0, w, 22).fill({ color: FLAT.panelBg });
    g.moveTo(0, 22).lineTo(w, 22).stroke({ width: 1, color: FLAT.paneBorder });
    this.addChild(g);
    const t = new Text({
      text: title,
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 12, fontWeight: 'bold', fill: FLAT.text }),
    });
    t.position.set(8, 4);
    this.addChild(t);
    this.content.position.set(0, 22);
    this.addChild(this.content);
  }
}

interface LogLine {
  time: string;
  text: string;
  color: number;
  bold: boolean;
  cardKey?: string;
}

/** The Messages pane: `[mm:ss] line` entries, newest at the bottom, mouse
 *  wheel scrolls history. Fed by the games' step formatters. */
export class LogPane extends Pane {
  /** Hovering a line that references a card previews it (wired by tables). */
  onCardHover?: (cardKey: string) => void;
  private lines: LogLine[] = [];
  private offset = 0; // 0 = pinned to newest
  private textLayer = new Container();
  private readonly t0 = performance.now();
  private readonly lineH = 16;
  private readonly visible_n: number;

  constructor(w: number, h: number) {
    super('Messages', w, h);
    this.visible_n = Math.floor((h - 30) / this.lineH);
    this.content.addChild(this.textLayer);
    this.eventMode = 'static';
    this.on('wheel', (e: FederatedWheelEvent) => {
      const max = Math.max(0, this.lines.length - this.visible_n);
      this.offset = Math.max(0, Math.min(max, this.offset + (e.deltaY > 0 ? -3 : 3)));
      this.render();
    });
  }

  add(text: string, opts?: { color?: number; bold?: boolean; cardKey?: string }): void {
    const s = Math.floor((performance.now() - this.t0) / 1000);
    const time = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
    this.lines.push({
      time, text, color: opts?.color ?? FLAT.text, bold: opts?.bold ?? false,
      ...(opts?.cardKey !== undefined ? { cardKey: opts.cardKey } : {}),
    });
    if (this.lines.length > 400) this.lines.splice(0, this.lines.length - 400);
    this.offset = 0; // new entries snap the view back to the tail
    this.render();
  }

  private render(): void {
    this.textLayer.removeChildren().forEach(c => c.destroy());
    const end = this.lines.length - this.offset;
    const slice = this.lines.slice(Math.max(0, end - this.visible_n), end);
    // Stack bottom-up from the pane floor so wrapped (taller) entries push
    // earlier lines up instead of overlapping the next one.
    let bottom = this.h - 22 - 6;
    for (let i = slice.length - 1; i >= 0; i--) {
      const l = slice[i]!;
      // Hoverable card lines get a distinct link-ish look: gold + bold italic,
      // so "this previews on hover" is visible without a mouse pass.
      const hoverable = l.cardKey !== undefined;
      const t = new Text({
        text: `[${l.time}] ${l.text}`,
        style: new TextStyle({
          fontFamily: FONT_BODY, fontSize: 12,
          fontWeight: hoverable || l.bold ? 'bold' : 'normal',
          fontStyle: hoverable ? 'italic' : 'normal',
          fill: hoverable ? 0xf0c86a : l.color,
          wordWrap: true, wordWrapWidth: this.w - 16, breakWords: true,
        }),
      });
      bottom -= Math.max(this.lineH, t.height + 2);
      if (bottom < 4) {
        t.destroy();
        break;
      }
      t.position.set(8, bottom);
      if (l.cardKey) {
        const key = l.cardKey;
        t.eventMode = 'static';
        t.cursor = 'pointer';
        t.on('pointerover', () => this.onCardHover?.(key));
      }
      this.textLayer.addChild(t);
    }
  }
}

/** Qt-ish flat button. Returns {button, label, setEnabled}. */
export function flatButton(text: string, w: number, h = 28): {
  button: Container; label: Text; setEnabled: (on: boolean) => void;
} {
  const button = new Container();
  const g = new Graphics();
  const draw = (bg: number): void => {
    g.clear();
    g.rect(-w / 2, -h / 2, w, h).fill({ color: bg });
    g.rect(-w / 2, -h / 2, w, h).stroke({ width: 1, color: FLAT.buttonBorder });
  };
  draw(FLAT.button);
  button.addChild(g);
  const label = new Text({
    text,
    style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 13, fontWeight: 'bold', fill: FLAT.buttonText, align: 'center' }),
  });
  label.anchor.set(0.5);
  button.addChild(label);
  button.eventMode = 'static';
  button.cursor = 'pointer';
  let enabled = true;
  button.on('pointerover', () => enabled && draw(0x4a4a52));
  button.on('pointerout', () => draw(enabled ? FLAT.button : 0x2e2e31));
  const setEnabled = (on: boolean): void => {
    enabled = on;
    button.alpha = on ? 1 : 0.55;
    button.cursor = on ? 'pointer' : 'default';
    draw(on ? FLAT.button : 0x2e2e31);
  };
  return { button, label, setEnabled };
}
