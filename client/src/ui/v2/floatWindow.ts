// ─── UI v2: floating, draggable utility window ───────────────────────────────
// A titled box the user can grab by its title bar and park anywhere; position
// persists per storageKey. Used for the stack ("active card") window — with
// rules enforcement the stack is transient state, so it floats over the table
// instead of owning a column.

import { Container, FederatedPointerEvent, Graphics, Text, TextStyle } from 'pixi.js';
import { FLAT, FONT_BODY, STAGE_H, STAGE_W, Z } from '../../theme';

export class FloatingWindow extends Container {
  readonly content = new Container();

  private readonly titleText: Text;
  private readonly chrome = new Graphics();
  private readonly w: number;
  private readonly h: number;
  private readonly storageKey: string | undefined;
  private dragging = false;
  private grabX = 0;
  private grabY = 0;
  private collapsed = false;
  private readonly collapseLabel: Text;

  constructor(title: string, w: number, h: number, storageKey?: string) {
    super();
    this.w = w;
    this.h = h;
    this.storageKey = storageKey;
    this.zIndex = Z.overlay - 1;

    this.addChild(this.chrome);
    this.drawChrome();

    this.titleText = new Text({
      text: title,
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 12, fontWeight: 'bold', fill: FLAT.text }),
    });
    this.titleText.position.set(8, 5);
    this.addChild(this.titleText);

    // collapse toggle (the "closeable" affordance): the window rolls up to
    // its title bar and stays grabbable — it never fully disappears, so
    // there's no reopen-affordance problem
    this.collapseLabel = new Text({
      text: '▾',
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 13, fontWeight: 'bold', fill: FLAT.textDim }),
    });
    this.collapseLabel.anchor.set(1, 0);
    this.collapseLabel.position.set(w - 8, 4);
    // a text glyph is a tiny target — pad the clickable area generously
    this.collapseLabel.hitArea = { contains: (x: number, y: number) => x >= -22 && x <= 10 && y >= -4 && y <= 22 };
    this.collapseLabel.eventMode = 'static';
    this.collapseLabel.cursor = 'pointer';
    this.collapseLabel.on('pointerdown', (e: FederatedPointerEvent) => e.stopPropagation());
    this.collapseLabel.on('pointertap', (e: FederatedPointerEvent) => {
      e.stopPropagation();
      this.setCollapsed(!this.collapsed);
    });
    this.addChild(this.collapseLabel);

    // drag handle: the title bar only (content stays clickable game surface)
    const bar = new Container();
    // the right edge belongs to the collapse toggle (the bar would eat its clicks)
    bar.hitArea = { contains: (x: number, y: number) => x >= 0 && x <= w - 34 && y >= 0 && y <= 24 };
    bar.eventMode = 'static';
    bar.cursor = 'grab';
    bar.on('pointerdown', (e: FederatedPointerEvent) => {
      if (!this.parent) return;
      e.stopPropagation();
      const p = this.parent.toLocal(e.global);
      this.dragging = true;
      this.grabX = p.x - this.x;
      this.grabY = p.y - this.y;
      bar.cursor = 'grabbing';
    });
    bar.on('globalpointermove', (e: FederatedPointerEvent) => {
      if (!this.dragging || !this.parent) return;
      const p = this.parent.toLocal(e.global);
      this.position.set(
        Math.max(0, Math.min(STAGE_W - w, p.x - this.grabX)),
        Math.max(0, Math.min(STAGE_H - 24, p.y - this.grabY))
      );
    });
    const end = (): void => {
      if (!this.dragging) return;
      this.dragging = false;
      bar.cursor = 'grab';
      this.persist();
    };
    bar.on('pointerup', end);
    bar.on('pointerupoutside', end);
    this.addChild(bar);

    this.content.position.set(0, 24);
    this.addChild(this.content);
  }

  private drawChrome(): void {
    const h = this.collapsed ? 24 : this.h;
    this.chrome.clear();
    this.chrome.rect(0, 0, this.w, h).fill({ color: FLAT.paneBg, alpha: 0.96 });
    this.chrome.rect(0, 0, this.w, h).stroke({ width: 1, color: FLAT.paneBorder });
    this.chrome.rect(0, 0, this.w, 24).fill({ color: FLAT.panelBg });
    this.chrome.moveTo(0, 24).lineTo(this.w, 24).stroke({ width: 1, color: FLAT.paneBorder });
  }

  setCollapsed(on: boolean): void {
    this.collapsed = on;
    this.content.visible = !on;
    this.collapseLabel.text = on ? '▸' : '▾';
    this.drawChrome();
    this.persist();
  }

  private persist(): void {
    if (!this.storageKey) return;
    try {
      localStorage.setItem(this.storageKey, JSON.stringify({ x: this.x, y: this.y, collapsed: this.collapsed }));
    } catch { /* private mode */ }
  }

  setTitle(text: string): void {
    this.titleText.text = text;
  }

  /** Place at the stored position (and collapsed state), or the default. */
  restorePosition(defX: number, defY: number): void {
    let pos: { x: number; y: number; collapsed?: boolean } = { x: defX, y: defY };
    if (this.storageKey) {
      try {
        const saved = localStorage.getItem(this.storageKey);
        if (saved) pos = JSON.parse(saved) as { x: number; y: number; collapsed?: boolean };
      } catch { /* corrupted/private — use default */ }
    }
    this.position.set(
      Math.max(0, Math.min(STAGE_W - this.w, pos.x)),
      Math.max(0, Math.min(STAGE_H - 24, pos.y))
    );
    if (pos.collapsed) this.setCollapsed(true);
  }
}
