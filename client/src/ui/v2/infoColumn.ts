// ─── UI v2: right info column ────────────────────────────────────────────────
// Three jobs, top to bottom: sticky card previewer (last hovered card stays;
// ART ⇄ TEXT toggle renders oracle text instead of the face), the game log,
// and a slim session bar (Leave · Restart · Undo).

import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import { FLAT, FONT_BODY, Z } from '../../theme';
import { GRID } from './grid';
import { LogPane, Pane, flatButton } from '../../runtime/panes';

/** One itemised CR-613 layer for the inspector (dogfood #7/#12): a short tag
 *  chip, a human label ("+1/+1", "copies Grizzly Bears", "= 4/4"), and the
 *  contributing source's name when it's an external effect. */
export interface LayerInfo {
  tag: string;
  label: string;
  source?: string;
}

export interface PreviewMeta {
  name: string;
  typeLine?: string;
  text?: string;
  layers?: LayerInfo[];
}

export class InfoColumn extends Container {
  onLeave?: () => void;
  onRestart?: () => void;
  onUndo?: () => void;
  /** Networked consent takeback: fired by the REQUEST TAKEBACK button, which
   *  replaces the (locally-inert) UNDO slot once `enableTakeback()` is called. */
  onRequestTakeback?: () => void;

  readonly log: LogPane;

  private sessionBar = new Container();
  private takebackEnabled = false;
  // LEAVE GAME is a two-tap confirm (leaving a networked match abandons the
  // seat): first tap ARMS, second tap fires the real leave. A stray click can't
  // strand you.
  private static readonly LEAVE_LABEL = 'LEAVE GAME';
  private leaveArmed = false;
  private leaveTimer: ReturnType<typeof setTimeout> | null = null;
  private leaveLabel: Text | null = null;

  private previewPane: Pane;
  private faceHolder = new Container();
  private textHolder = new Container();
  private mode: 'art' | 'text' = 'art';
  // One page PER card/face — a lone card is a single page; a multi-face inspect
  // (MDFC, a copy's base+form, an exile pile) becomes several pages you flip
  // through with the pager, so nothing is crammed. Pages own their face
  // Containers (destroyed on replace); page N shares the ART⇄TEXT toggle.
  private pages: { face: Container; meta: PreviewMeta | null }[] = [];
  private page = 0;
  private pager = new Container();
  private pagerLabel: Text;
  private toggle: ReturnType<typeof flatButton>;

  constructor() {
    super();
    this.zIndex = Z.hud;

    const p = GRID.info.preview;
    this.previewPane = new Pane('Card Info', p.w, p.h);
    this.previewPane.position.set(p.x, p.y);
    this.addChild(this.previewPane);

    this.toggle = flatButton('TEXT', 64, 20);
    this.toggle.button.position.set(p.w - 42, 11);
    this.toggle.button.on('pointertap', () => {
      this.mode = this.mode === 'art' ? 'text' : 'art';
      this.toggle.label.text = this.mode === 'art' ? 'TEXT' : 'ART';
      this.renderPreview();
    });
    this.previewPane.addChild(this.toggle.button);

    // Pager (only shown when there's more than one card/face): ◀  i / N  ▶ at the
    // bottom of the preview. Flips the current page in BOTH art and text modes.
    const prev = flatButton('◀', 28, 22);
    const next = flatButton('▶', 28, 22);
    this.pagerLabel = new Text({
      text: '1 / 1',
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 13, fontWeight: 'bold', fill: FLAT.text }),
    });
    this.pagerLabel.anchor.set(0.5);
    prev.button.position.set(-46, 0);
    next.button.position.set(46, 0);
    prev.button.on('pointertap', () => this.flip(-1));
    next.button.on('pointertap', () => this.flip(1));
    const pagerBg = new Graphics();
    pagerBg.roundRect(-70, -16, 140, 32, 8).fill({ color: FLAT.paneBg, alpha: 0.92 });
    this.pager.addChild(pagerBg, prev.button, this.pagerLabel, next.button);
    this.pager.position.set(p.w / 2, p.h - 26);
    this.pager.visible = false;
    this.previewPane.addChild(this.pager);

    this.previewPane.content.addChild(this.faceHolder, this.textHolder);

    const l = GRID.info.log;
    this.log = new LogPane(l.w, l.h);
    this.log.position.set(l.x, l.y);
    this.addChild(this.log);

    // session bar (rebuildable — the third slot flips UNDO ⇄ REQUEST TAKEBACK)
    const s = GRID.info.session;
    this.sessionBar.position.set(s.x, s.y);
    this.addChild(this.sessionBar);
    this.buildSessionBar();
  }

  /** Re-parent ONLY the session CONTROLS strip above the game's modal
   *  overlays (LEAVE GAME / REQUEST TAKEBACK must stay clickable mid-choice —
   *  retrospective G4). The strip alone is meta-UI; the column's card-info
   *  pages and log stay at table depth (elevating the WHOLE column put card
   *  info and log messages in front of choice modals — dogfood batch 4 A).
   *  Position is preserved by converting the strip's world coords into the
   *  new parent's space. */
  mountControlsAbove(parent: Container, zIndex: number): void {
    const global = this.sessionBar.getGlobalPosition();
    parent.addChild(this.sessionBar);
    this.sessionBar.position.copyFrom(parent.toLocal(global));
    this.sessionBar.zIndex = zIndex;
  }

  /** Build (or rebuild) the slim 3-up session bar. In a networked match with
   *  takebacks allowed the third slot is REQUEST TAKEBACK (neutral parchment,
   *  the shared flatButton style) instead of the locally-only UNDO. */
  private takebackUndoable = false;
  /** batch 9 K: the host's per-update canLocalUndo verdict — relabels the
   *  takeback slot UNDO ⇄ REQUEST TAKEBACK. */
  setTakebackUndoable(on: boolean): void {
    if (on === this.takebackUndoable) return;
    this.takebackUndoable = on;
    if (this.takebackEnabled) this.buildSessionBar();
  }

  private buildSessionBar(): void {
    this.sessionBar.removeChildren().forEach(c => c.destroy());
    this.disarmLeave();
    this.leaveLabel = null;
    const s = GRID.info.session;
    const bw = (s.w - 2 * 10) / 3;
    // LEAVE GAME is the two-tap chokepoint (slot 0, handled specially below).
    const slots: { text: string; cb: () => void }[] = [
      { text: InfoColumn.LEAVE_LABEL, cb: () => this.tapLeave() },
      { text: 'RESTART', cb: () => this.onRestart?.() },
      this.takebackEnabled
        // batch 9 K: when the host reports the last action is FREELY undoable
        // (information-neutral — no consent needed), say UNDO, not REQUEST.
        ? { text: this.takebackUndoable ? 'UNDO' : 'REQUEST TAKEBACK', cb: () => this.onRequestTakeback?.() }
        : { text: 'UNDO', cb: () => this.onUndo?.() },
    ];
    slots.forEach((slot, i) => {
      const b = flatButton(slot.text, bw, 32);
      b.button.position.set(i * (bw + 10) + bw / 2, s.h / 2);
      b.button.on('pointertap', slot.cb);
      if (i === 0) this.leaveLabel = b.label;
      this.sessionBar.addChild(b.button);
    });
  }

  /** LEAVE GAME two-tap: first tap arms (label → CONFIRM LEAVE?), second tap
   *  fires the real leave via onLeave (the leaveToMainMenu chokepoint). A 3s
   *  idle disarms so an armed button never lingers. */
  private tapLeave(): void {
    if (this.leaveArmed) { this.disarmLeave(); this.onLeave?.(); return; }
    this.leaveArmed = true;
    if (this.leaveLabel) this.leaveLabel.text = 'CONFIRM LEAVE?';
    this.leaveTimer = setTimeout(() => this.disarmLeave(), 3000);
  }

  private disarmLeave(): void {
    this.leaveArmed = false;
    if (this.leaveTimer) { clearTimeout(this.leaveTimer); this.leaveTimer = null; }
    if (this.leaveLabel) this.leaveLabel.text = InfoColumn.LEAVE_LABEL;
  }

  /** Surface the REQUEST TAKEBACK control (networked match, takebacks on). */
  enableTakeback(): void {
    if (this.takebackEnabled) return;
    this.takebackEnabled = true;
    this.buildSessionBar();
  }

  /** Sticky preview: pass the face (game-built, already scaled) + oracle meta.
   *  Passing nothing re-renders the LAST card — the pane never goes blank. */
  setCard(face?: Container, meta?: PreviewMeta): void {
    if (face) this.setCards([{ face, meta: meta ?? null }]);
    else this.renderPreview();
  }

  /** Multi-page preview: one entry per card/face. >1 entry shows the pager so
   *  each card is viewed individually instead of crammed together. */
  setCards(pages: { face: Container; meta?: PreviewMeta | null }[]): void {
    if (pages.length === 0) { this.renderPreview(); return; }
    for (const pg of this.pages) pg.face.destroy({ children: true });
    this.pages = pages.map(pg => ({ face: pg.face, meta: pg.meta ?? null }));
    this.page = 0;
    this.renderPreview();
  }

  private flip(delta: number): void {
    const n = this.pages.length;
    if (n <= 1) return;
    this.page = (this.page + delta + n) % n;
    this.renderPreview();
  }

  private renderPreview(): void {
    const p = GRID.info.preview;
    this.faceHolder.removeChildren(); // faces are owned via pages — don't destroy on re-render
    this.textHolder.removeChildren().forEach(c => c.destroy());
    const current = this.pages[this.page];
    this.pager.visible = this.pages.length > 1;
    if (this.pages.length > 1) this.pagerLabel.text = `${this.page + 1} / ${this.pages.length}`;
    if (this.mode === 'art' && current?.face) {
      current.face.position.set(p.w / 2, (p.h - 22) / 2);
      this.faceHolder.addChild(current.face);
      return;
    }
    if (this.mode === 'text' && current?.meta) {
      const m = current.meta;
      const name = new Text({
        text: m.name,
        style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 17, fontWeight: 'bold', fill: FLAT.text, wordWrap: true, wordWrapWidth: p.w - 24 }),
      });
      name.position.set(12, 12);
      const type = new Text({
        text: m.typeLine ?? '',
        style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 12, fill: FLAT.textDim }),
      });
      type.position.set(12, 16 + name.height);
      const divider = new Graphics();
      const dy = 24 + name.height + type.height;
      divider.moveTo(12, dy).lineTo(p.w - 12, dy).stroke({ width: 1, color: FLAT.paneBorder });
      const body = new Text({
        text: m.text || '(no rules text)',
        style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 14, fill: FLAT.text, wordWrap: true, wordWrapWidth: p.w - 24, lineHeight: 20 }),
      });
      body.position.set(12, dy + 10);
      this.textHolder.addChild(name, type, divider, body);

      // ── Layers (dogfood #7/#12): how this permanent got its current
      //    characteristics — base/copy/face-down, each continuous effect + its
      //    source, counters, and the net P/T. Only shown when there's a stack. ──
      if (m.layers && m.layers.length > 0) {
        let ly = body.position.y + body.height + 14;
        const hd = new Text({
          text: 'LAYERS',
          style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 11, fontWeight: 'bold', fill: FLAT.textDim, letterSpacing: 2 }),
        });
        hd.position.set(12, ly);
        this.textHolder.addChild(hd);
        ly += 20;
        for (const layer of m.layers) {
          const isNet = layer.tag === 'net';
          const line = new Text({
            text: `${isNet ? '' : `[${layer.tag}] `}${layer.label}${layer.source ? `  — ${layer.source}` : ''}`,
            style: new TextStyle({
              fontFamily: FONT_BODY, fontSize: 13,
              fontWeight: isNet ? 'bold' : 'normal',
              fill: isNet ? FLAT.text : FLAT.textDim,
              wordWrap: true, wordWrapWidth: p.w - 24, lineHeight: 17,
            }),
          });
          line.position.set(isNet ? 12 : 16, ly);
          this.textHolder.addChild(line);
          ly += line.height + 3;
        }
      }
    }
  }
}
