// ─── UI v2: zone browser ─────────────────────────────────────────────────────
// Full-screen overlay for reading through a PUBLIC zone (graveyard, exile…).
// The game supplies ready-built card faces; this lays them in a wheel-
// scrollable grid. Read-only UNLESS given a `pick` set: the caller decides
// which faces are actionable (legal targets while choosing a target, or cards
// the host offers a play for — graveyard recast / land-from-graveyard /
// play-from-exile) and what a pick does. The browser only renders + routes the
// click; every legality decision stays in the offer list, not here.

import { Container, FederatedWheelEvent, Graphics, Text, TextStyle } from 'pixi.js';
import { FLAT, FONT_BODY, STAGE_W, STAGE_H, Z } from '../../theme';
import { flatButton } from '../../runtime/panes';
import { modalCardScale, bumpModalCardScale } from './uiPrefs';

export class ZoneBrowser extends Container {
  private scroller = new Container();
  private scrollY = 0;
  private contentH = 0;
  // Retained so the grid can RE-FLOW in place when the card-size pref changes
  // while the browser is open (dogfood #8). Faces + their pre-pref base scale +
  // the caller's base cell size; layout() derives everything from the live pref.
  private faces: Container[] = [];
  private faceBaseScale: number[] = [];
  private baseCardW = 190;
  private baseCardH = 270;

  constructor() {
    super();
    this.visible = false;
    this.zIndex = Z.overlay + 3;
  }

  show(title: string, faces: Container[], opts?: { cardW?: number; cardH?: number; pick?: { ids: Set<string>; onPick: (id: string) => void } }): void {
    this.removeChildren().forEach(c => c.destroy({ children: true }));
    this.scroller = new Container();
    this.scrollY = 0;
    this.visible = true;
    this.faces = faces;
    this.faceBaseScale = faces.map(f => f.scale.x); // caller-set scale, pre-pref
    this.baseCardW = opts?.cardW ?? 190;
    this.baseCardH = opts?.cardH ?? 270;

    const dim = new Graphics();
    dim.rect(0, 0, STAGE_W, STAGE_H).fill({ color: 0x000000, alpha: 0.82 });
    dim.eventMode = 'static';
    this.addChild(dim);
    // fresh-pointerdown dismissal (same-click hazard rule)
    setTimeout(() => dim.once('pointerdown', () => this.hide()), 0);

    const t = new Text({
      text: `${title} — ${faces.length}`,
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 20, fontWeight: 'bold', fill: FLAT.text }),
    });
    t.anchor.set(0.5, 0);
    t.position.set(STAGE_W / 2, 28);
    this.addChild(t);

    const close = flatButton('CLOSE', 120, 30);
    close.button.position.set(STAGE_W - 90, 43);
    close.button.on('pointertap', () => this.hide());
    this.addChild(close.button);

    // Visible card-size control (dogfood #8): the [ / ] keybind wasn't
    // discoverable, so surface A− / A+ buttons + a live % readout right here.
    // They resize the cards in THIS browser immediately (and persist the pref).
    const sizeLabel = new Text({
      text: `${Math.round(modalCardScale() * 100)}%`,
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 13, fontWeight: 'bold', fill: FLAT.text }),
    });
    sizeLabel.anchor.set(0.5, 0.5);
    sizeLabel.position.set(STAGE_W - 350, 58);
    const sizeBtn = (text: string, x: number, delta: number): void => {
      const b = flatButton(text, 34, 30);
      b.button.position.set(x, 43);
      b.button.on('pointertap', () => {
        sizeLabel.text = `${Math.round(bumpModalCardScale(delta) * 100)}%`;
        this.layout();
      });
      this.addChild(b.button);
    };
    sizeBtn('A−', STAGE_W - 390, -0.15);
    sizeBtn('A+', STAGE_W - 310, 0.15);
    this.addChild(sizeLabel);

    // PEEK (dogfood #13): hold to fade the backdrop + cards so the board behind
    // shows through; release to restore. A separate button (not the dim) so it
    // never trips the pointerdown-dismiss. Kept above the dim in the child order.
    const peek = flatButton('👁 PEEK', 120, 30);
    peek.button.position.set(STAGE_W - 220, 43);
    const setPeek = (on: boolean): void => {
      dim.alpha = on ? 0.12 : 1;
      this.scroller.alpha = on ? 0.06 : 1;
      t.alpha = on ? 0.25 : 1;
    };
    peek.button.on('pointerdown', () => setPeek(true));
    // release anywhere ends the peek (pointer may leave the small button first)
    this.on('pointerup', () => setPeek(false));
    this.on('pointerupoutside', () => setPeek(false));
    this.addChild(peek.button);

    faces.forEach((face, i) => {
      const id = (face as { instanceId?: string }).instanceId;
      if (opts?.pick && id !== undefined && opts.pick.ids.has(id)) {
        // pick mode (choosing a graveyard/exile card as a spell/ability target):
        // legal-target faces become clickable and commit the target.
        face.eventMode = 'static';
        face.cursor = 'pointer';
        face.on('pointertap', () => { this.hide(); opts.pick!.onPick(id); });
      } else {
        face.eventMode = 'none'; // read-only
        if (opts?.pick) face.alpha = 0.4; // dim non-targets while picking
      }
      this.scroller.addChild(face);
    });
    this.addChild(this.scroller);
    this.layout();

    this.eventMode = 'static';
    this.on('wheel', (e: FederatedWheelEvent) => {
      const max = Math.max(0, this.contentH - STAGE_H + 40);
      this.scrollY = Math.max(0, Math.min(max, this.scrollY + (e.deltaY > 0 ? 90 : -90)));
      this.scroller.y = -this.scrollY;
    });
  }

  /** Grid layout at the CURRENT card-size pref — idempotent (absolute scale from
   *  the retained base, never compounding), so it doubles as the reflow hook. */
  private layout(): void {
    const s = modalCardScale();
    // pref multiplies BOTH face scale and cell spacing so proportions + gaps match
    const cw = this.baseCardW * s;
    const ch = this.baseCardH * s;
    const cols = Math.max(1, Math.floor((STAGE_W - 240) / (cw + 20)));
    const gridW = cols * (cw + 20) - 20;
    const x0 = (STAGE_W - gridW) / 2 + cw / 2;
    this.faces.forEach((face, i) => {
      const base = this.faceBaseScale[i] ?? 1;
      face.scale.set(base * s);
      face.position.set(x0 + (i % cols) * (cw + 20), 100 + ch / 2 + Math.floor(i / cols) * (ch + 20));
    });
    this.contentH = 100 + Math.ceil(this.faces.length / cols) * (ch + 20);
  }

  /** Re-lay-out an open browser after the card-size pref changed. No-op when hidden. */
  reflow(): void {
    if (this.visible && this.faces.length > 0) this.layout();
  }

  hide(): void {
    this.visible = false;
    this.removeChildren().forEach(c => c.destroy({ children: true }));
    this.removeAllListeners('wheel');
    this.faces = [];
    this.faceBaseScale = [];
  }
}
