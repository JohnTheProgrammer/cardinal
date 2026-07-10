// ─── Shared overlay widgets (game-agnostic) ─────────────────────────────────
// Toast + game-over overlay: pure theme + fx, no game knowledge. Promoted out
// of the Hearthstone adapter when the MTG adapter needed them too.

import { Container, Graphics, Sprite, Text, TextStyle } from 'pixi.js';
import { COLORS, FONT_DISPLAY, FONT_BODY, STAGE_W, STAGE_H } from '../theme';
import { animate, animateProps, easings, wait } from '../core/tween';
import { clearResumeTicket, leaveToMainMenu } from '../net/connection';

export class Toast extends Container {
  private current?: Container;

  /** Test/telemetry tap: fires for EVERY toast with its text and whether it is
   *  an ERROR (a host rejection surfaced to the user) vs an informational note.
   *  Wired by the controller under ?testmode=1 so e2e can assert "no rejection
   *  toast fired during a legal driven flow" (the Issue-C guard). Never affects
   *  rendering. */
  onShow?: (message: string, opts: { error: boolean }) => void;

  show(message: string, opts: { error?: boolean } = {}): void {
    this.onShow?.(message, { error: opts.error ?? false });
    this.current?.destroy();
    const c = new Container();
    const label = new Text({
      text: message,
      style: new TextStyle({
        fontFamily: FONT_BODY,
        fontSize: 17,
        fontWeight: 'bold',
        fill: 0xffd9d0,
        stroke: { color: 0x000000, width: 3 },
        wordWrap: true,
        wordWrapWidth: 700,
        align: 'center',
      }),
    });
    label.anchor.set(0.5);
    const pad = 16;
    const bg = new Graphics();
    bg.roundRect(-label.width / 2 - pad, -label.height / 2 - 9, label.width + pad * 2, label.height + 18, 12)
      .fill({ color: 0x38130d, alpha: 0.94 });
    bg.roundRect(-label.width / 2 - pad, -label.height / 2 - 9, label.width + pad * 2, label.height + 18, 12)
      .stroke({ width: 2, color: COLORS.bad, alpha: 0.8 });
    c.addChild(bg, label);
    c.position.set(STAGE_W / 2, STAGE_H - 260);
    this.addChild(c);
    this.current = c;
    c.alpha = 0;
    c.y += 12;
    animateProps(c, { alpha: 1, y: c.y - 12 }, { duration: 180 });
    const mine = c;
    wait(1900).then(async () => {
      if (mine.destroyed || this.current !== mine) return;
      await animateProps(mine, { alpha: 0 }, { duration: 300 });
      if (!mine.destroyed) mine.destroy();
    });
  }
}

/**
 * The commit affordance of every staged interaction (docs/interactions.md):
 * CONFIRM + CANCEL pills. Tables show it when staging begins, enable CONFIRM
 * when the staged selection is valid, and route the callbacks. Game-agnostic.
 */
export class ConfirmBar extends Container {
  onConfirm?: () => void;
  onCancel?: () => void;

  private confirmBtn: Container;
  private confirmLabel: Text;
  private confirmBg: Graphics;
  private enabled = false;

  constructor() {
    super();
    this.visible = false;

    const pill = (w: number): Graphics => {
      const g = new Graphics();
      g.rect(-w / 2, -17, w, 34).fill({ color: 0x3b3b41 });
      g.rect(-w / 2, -17, w, 34).stroke({ width: 1, color: 0x77777d });
      return g;
    };
    const label = (text: string, fill: number): Text => {
      const t = new Text({
        text,
        style: new TextStyle({ fontFamily: FONT_DISPLAY, fontSize: 17, fontWeight: 'bold', fill, letterSpacing: 2 }),
      });
      t.anchor.set(0.5);
      return t;
    };

    this.confirmBtn = new Container();
    this.confirmBg = pill(230);
    this.confirmLabel = label('CONFIRM', COLORS.confirmGreen);
    this.confirmBtn.addChild(this.confirmBg, this.confirmLabel);
    this.confirmBtn.position.set(-135, 0);
    this.confirmBtn.eventMode = 'static';
    this.confirmBtn.cursor = 'pointer';
    this.confirmBtn.on('pointerdown', e => e.stopPropagation());
    this.confirmBtn.on('pointertap', () => { if (this.enabled) this.onConfirm?.(); });

    const cancelBtn = new Container();
    // CANCEL = an UNDO of staging (reversible) → dull red, per the button language.
    cancelBtn.addChild(pill(150), label('CANCEL', COLORS.cancelDullRed));
    cancelBtn.position.set(70, 0);
    cancelBtn.eventMode = 'static';
    cancelBtn.cursor = 'pointer';
    cancelBtn.on('pointerdown', e => e.stopPropagation());
    cancelBtn.on('pointertap', () => this.onCancel?.());

    this.addChild(this.confirmBtn, cancelBtn);
  }

  /** Show the bar (freshly disabled unless told otherwise). */
  show(confirmText = 'CONFIRM'): void {
    this.visible = true;
    this.setConfirm(false, confirmText);
  }

  /** Enable/disable CONFIRM; optionally rename it ("CONFIRM → Hired Claw"). */
  setConfirm(enabled: boolean, text?: string): void {
    this.enabled = enabled;
    if (text !== undefined) this.confirmLabel.text = text;
    const w = Math.max(230, this.confirmLabel.width + 52);
    this.confirmBg.clear();
    this.confirmBg.rect(-w / 2, -17, w, 34).fill({ color: enabled ? COLORS.confirmGreenBg : 0x2e2e31 });
    this.confirmBg.rect(-w / 2, -17, w, 34).stroke({ width: 1, color: enabled ? COLORS.confirmGreenBorder : 0x77777d });
    this.confirmLabel.style.fill = enabled ? COLORS.confirmGreen : 0x9a9484;
    this.confirmBtn.alpha = enabled ? 1 : 0.7;
    this.confirmBtn.cursor = enabled ? 'pointer' : 'default';
  }

  hide(): void {
    this.visible = false;
  }
}

/**
 * A blocking, centered consent modal: a title, a message, and two colored
 * buttons. Game-agnostic. Used for the networked TAKEBACK handshake — the
 * opponent sees ACCEPT (green) / REFUSE (bright red), each firing once. A fresh
 * `show()` replaces any live prompt; it swallows input beneath so a decision is
 * deliberate. This is deliberately NOT one of the three staging verbs
 * (CONFIRM/CANCEL/DECLINE) — a takeback consent is its own ACCEPT/REFUSE pair.
 */
export class ConsentPrompt extends Container {
  constructor() {
    super();
    this.visible = false;
    this.eventMode = 'static'; // swallow input beneath
  }

  private button(label: string, x: number, y: number, fill: number, onTap: () => void): Container {
    const btn = new Container();
    const bp = new Graphics();
    bp.rect(-115, -22, 230, 44).fill({ color: 0x3b3b41 });
    bp.rect(-115, -22, 230, 44).stroke({ width: 1, color: 0x77777d });
    btn.addChild(bp);
    const bl = new Text({
      text: label,
      style: new TextStyle({ fontFamily: FONT_DISPLAY, fontSize: 20, fontWeight: 'bold', fill, letterSpacing: 3 }),
    });
    bl.anchor.set(0.5);
    btn.addChild(bl);
    btn.position.set(x, y);
    btn.eventMode = 'static';
    btn.cursor = 'pointer';
    btn.on('pointertap', onTap);
    btn.on('pointerover', () => btn.scale.set(1.06));
    btn.on('pointerout', () => btn.scale.set(1));
    return btn;
  }

  /** Show the prompt. Exactly one of `onAccept`/`onRefuse` fires, then it hides. */
  show(title: string, message: string, onAccept: () => void, onRefuse: () => void): void {
    this.removeChildren().forEach(c => c.destroy());
    this.visible = true;

    const dim = new Graphics();
    dim.rect(0, 0, STAGE_W, STAGE_H).fill({ color: 0x000000, alpha: 0.6 });
    this.addChild(dim);

    const cw = 760, ch = 280;
    const card = new Graphics();
    card.roundRect(STAGE_W / 2 - cw / 2, STAGE_H / 2 - ch / 2, cw, ch, 16).fill({ color: 0x1c1c20, alpha: 0.98 });
    card.roundRect(STAGE_W / 2 - cw / 2, STAGE_H / 2 - ch / 2, cw, ch, 16).stroke({ width: 2, color: COLORS.parchment, alpha: 0.4 });
    this.addChild(card);

    const t = new Text({
      text: title,
      style: new TextStyle({ fontFamily: FONT_DISPLAY, fontSize: 34, fontWeight: 'bold', fill: COLORS.parchment, letterSpacing: 4 }),
    });
    t.anchor.set(0.5);
    t.position.set(STAGE_W / 2, STAGE_H / 2 - 74);
    this.addChild(t);

    const m = new Text({
      text: message,
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 18, fill: 0xd8d8de, wordWrap: true, wordWrapWidth: cw - 80, align: 'center' }),
    });
    m.anchor.set(0.5);
    m.position.set(STAGE_W / 2, STAGE_H / 2 - 14);
    this.addChild(m);

    const finish = (cb: () => void): void => { this.hide(); cb(); };
    this.addChild(this.button('ACCEPT', STAGE_W / 2 - 130, STAGE_H / 2 + 70, COLORS.confirmGreen, () => finish(onAccept)));
    this.addChild(this.button('REFUSE', STAGE_W / 2 + 130, STAGE_H / 2 + 70, COLORS.declineBrightRed, () => finish(onRefuse)));
  }

  hide(): void {
    this.visible = false;
    this.removeChildren().forEach(c => c.destroy());
  }
}

export class GameOverOverlay extends Container {
  onRestart?: () => void;
  /** Back to the setup shell. Default routes through leaveToMainMenu, which
   *  invalidates the resume ticket BEFORE navigating so a networked match the
   *  user chose to leave never auto-resumes on the reload (see main.ts). */
  onMainMenu: () => void = () => leaveToMainMenu();

  constructor() {
    super();
    this.visible = false;
    this.eventMode = 'static'; // swallow input beneath
  }

  /** A pill button centered at (x, y). */
  private button(label: string, x: number, y: number, onTap: () => void): Container {
    const btn = new Container();
    const bp = new Graphics();
    bp.rect(-115, -22, 230, 44).fill({ color: 0x3b3b41 });
    bp.rect(-115, -22, 230, 44).stroke({ width: 1, color: 0x77777d });
    btn.addChild(bp);
    const bl = new Text({
      text: label,
      style: new TextStyle({ fontFamily: FONT_DISPLAY, fontSize: 20, fontWeight: 'bold', fill: COLORS.parchment, letterSpacing: 3 }),
    });
    bl.anchor.set(0.5);
    btn.addChild(bl);
    btn.position.set(x, y);
    btn.eventMode = 'static';
    btn.cursor = 'pointer';
    btn.on('pointertap', onTap);
    btn.on('pointerover', () => btn.scale.set(1.06));
    btn.on('pointerout', () => btn.scale.set(1));
    return btn;
  }

  /** Show the end screen. Default = a VICTORY/DEFEAT result with PLAY AGAIN +
   *  MAIN MENU. `opts` covers non-result endings (a network drop, an opponent
   *  leaving): a custom title + a smaller reason line, and — since there is
   *  nothing to replay — the option to drop PLAY AGAIN and center MAIN MENU. */
  async show(
    victory: boolean,
    opts?: { title?: string; subtitle?: string; showRestart?: boolean },
  ): Promise<void> {
    // The end screen only shows when the match is TERMINAL (a result, an
    // opponent-left, or an unrecoverable drop) — nothing left to resume. Drop
    // the resume ticket now so even a raw refresh (not just MAIN MENU) won't try
    // to rejoin a finished match. A recoverable reconnect shows a toast, NOT
    // this overlay, so the ticket survives exactly the cases that should resume.
    clearResumeTicket();
    this.removeChildren().forEach(c => c.destroy());
    this.visible = true;
    this.alpha = 0;

    const dim = new Graphics();
    dim.rect(0, 0, STAGE_W, STAGE_H).fill({ color: 0x000000, alpha: 0.72 });
    this.addChild(dim);

    const color = opts?.title ? COLORS.parchment : victory ? 0x9ef29b : 0xff8878;
    const title = new Text({
      text: opts?.title ?? (victory ? 'VICTORY' : 'DEFEAT'),
      style: new TextStyle({
        fontFamily: FONT_DISPLAY,
        fontSize: opts?.title ? 60 : 84,
        fontWeight: 'bold',
        fill: color,
        letterSpacing: 12,
      }),
    });
    title.anchor.set(0.5);
    title.position.set(STAGE_W / 2, STAGE_H / 2 - 60);
    this.addChild(title);

    if (opts?.subtitle) {
      const sub = new Text({
        text: opts.subtitle,
        style: new TextStyle({ fontFamily: FONT_DISPLAY, fontSize: 22, fill: 0xc9c9cf, letterSpacing: 2 }),
      });
      sub.anchor.set(0.5);
      sub.position.set(STAGE_W / 2, STAGE_H / 2 + 4);
      this.addChild(sub);
    }

    const showRestart = opts?.showRestart ?? true;
    if (showRestart) {
      this.addChild(this.button('PLAY AGAIN', STAGE_W / 2 - 130, STAGE_H / 2 + 90, () => this.onRestart?.()));
      this.addChild(this.button('MAIN MENU', STAGE_W / 2 + 130, STAGE_H / 2 + 90, () => this.onMainMenu()));
    } else {
      this.addChild(this.button('MAIN MENU', STAGE_W / 2, STAGE_H / 2 + 90, () => this.onMainMenu()));
    }

    await animateProps(this, { alpha: 1 }, { duration: 500 });
    animate({ duration: 900, ease: easings.backOut }, t => title.scale.set(0.6 + 0.4 * t));
  }

  hide(): void {
    this.visible = false;
  }
}

