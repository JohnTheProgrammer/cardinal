// ─── UI v2: player panel ─────────────────────────────────────────────────────
// One per player in the player column: identity + game-supplied value lines +
// zone chips (graveyard / exile / hand / deck …). Chips for PUBLIC zones are
// clickable and open the zone browser via onBrowseZone. Games dock extra
// widgets (HS hero plate + power, MTG mana orbs) in `extra`.

import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import { FLAT, FONT_BODY } from '../../theme';

export interface ZoneChip {
  key: string;
  label: string;
  count: number;
  browsable: boolean;
}

export interface ValueLine {
  text: string;
  color?: number;
  size?: number;
  bold?: boolean;
}

const W = 240;

export class PlayerPanel extends Container {
  onBrowseZone?: (key: string) => void;

  /** Game-specific widgets (hero plate, mana orbs) dock here, below values. */
  readonly extra = new Container();

  private readonly valueLayer = new Container();
  private readonly chipLayer = new Container();
  private readonly turnDot: Graphics;
  private readonly chipY: number;

  constructor(title: string, h: number, opts?: { extraH?: number }) {
    super();
    const bg = new Graphics();
    bg.rect(0, 0, W, h).fill({ color: FLAT.paneBg });
    bg.rect(0, 0, W, h).stroke({ width: 1, color: FLAT.paneBorder });
    bg.rect(0, 0, W, 24).fill({ color: FLAT.panelBg });
    bg.moveTo(0, 24).lineTo(W, 24).stroke({ width: 1, color: FLAT.paneBorder });
    this.addChild(bg);

    const t = new Text({
      text: title,
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 13, fontWeight: 'bold', fill: FLAT.text }),
    });
    t.position.set(10, 5);
    this.addChild(t);

    this.turnDot = new Graphics();
    this.turnDot.circle(W - 14, 12, 5).fill({ color: 0xffe08a });
    this.turnDot.visible = false;
    this.addChild(this.turnDot);

    this.valueLayer.position.set(12, 32);
    this.addChild(this.valueLayer);

    this.extra.position.set(12, 32);
    this.addChild(this.extra);

    this.chipY = h - 8 - 2 * 34 + (opts?.extraH !== undefined ? 0 : 0);
    this.chipLayer.position.set(8, this.chipY);
    this.addChild(this.chipLayer);
  }

  /** Gold dot in the header while it's this player's turn. */
  setActiveTurn(on: boolean): void {
    this.turnDot.visible = on;
  }

  setValues(lines: ValueLine[]): void {
    this.valueLayer.removeChildren().forEach(c => c.destroy());
    let y = 0;
    for (const l of lines) {
      const t = new Text({
        text: l.text,
        style: new TextStyle({
          fontFamily: FONT_BODY, fontSize: l.size ?? 13,
          fontWeight: l.bold ? 'bold' : 'normal', fill: l.color ?? FLAT.text,
        }),
      });
      t.position.set(0, y);
      this.valueLayer.addChild(t);
      y += (l.size ?? 13) + 9;
    }
  }

  /** Two-per-row chip grid at the panel's foot. */
  setZones(zones: ZoneChip[]): void {
    this.chipLayer.removeChildren().forEach(c => c.destroy());
    zones.forEach((z, i) => {
      const cw = (W - 16 - 8) / 2;
      const cx = (i % 2) * (cw + 8);
      const cy = Math.floor(i / 2) * 34;
      const chip = new Container();
      const g = new Graphics();
      const browsable = z.browsable && z.count > 0;
      g.rect(0, 0, cw, 28).fill({ color: browsable ? FLAT.button : FLAT.panelBg });
      g.rect(0, 0, cw, 28).stroke({ width: 1, color: browsable ? FLAT.buttonBorder : FLAT.paneBorder });
      chip.addChild(g);
      const t = new Text({
        text: `${z.label}  ${z.count}`,
        style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 12, fill: browsable ? FLAT.buttonText : FLAT.textDim }),
      });
      t.position.set(8, 7);
      chip.addChild(t);
      chip.position.set(cx, cy);
      if (browsable) {
        chip.eventMode = 'static';
        chip.cursor = 'pointer';
        chip.on('pointertap', () => this.onBrowseZone?.(z.key));
        chip.on('pointerover', () => { g.tint = 0xd0d0e0; });
        chip.on('pointerout', () => { g.tint = 0xffffff; });
      }
      this.chipLayer.addChild(chip);
    });
  }
}
