// ─── RailConfirm: the staged-commit buttons, docked in the phase rail ────────
// User ruling 2026-07-05: target confirmation lives WHERE the pass buttons
// are — while a confirmation is open the rail shows CONFIRM/CANCEL instead of
// Pass/Pass-turn. Same API as the old floating ConfirmBar (show/hide/
// setConfirm/onConfirm/onCancel) so tables swap without touching call sites;
// onVisible lets a table hide its pass buttons while the pair is up.

import { Container, Text } from 'pixi.js';
import { flatButton } from './panes';
import { COLORS } from '../theme';

export class RailConfirm extends Container {
  onConfirm?: () => void;
  onCancel?: () => void;
  /** Fired on show/hide — tables swap their pass buttons out/in. */
  onVisible?: (visible: boolean) => void;

  private confirmLabel: Text;
  private setConfirmEnabled: (on: boolean) => void;
  private enabled = false;

  constructor(x: number, yConfirm: number, yCancel: number, w = 108) {
    super();
    this.visible = false;

    const confirm = flatButton('CONFIRM', w, 30);
    confirm.button.position.set(x, yConfirm);
    confirm.button.on('pointerdown', e => e.stopPropagation());
    confirm.button.on('pointertap', () => {
      if (this.enabled) this.onConfirm?.();
    });
    this.confirmLabel = confirm.label;
    this.confirmLabel.style.fill = COLORS.confirmGreen;
    this.setConfirmEnabled = confirm.setEnabled;
    this.addChild(confirm.button);

    const cancel = flatButton('CANCEL', w, 30);
    cancel.button.position.set(x, yCancel);
    // CANCEL = reversible undo of staging → dull red (button language 2026-07-10).
    cancel.label.style.fill = COLORS.cancelDullRed;
    cancel.button.on('pointerdown', e => e.stopPropagation());
    cancel.button.on('pointertap', () => this.onCancel?.());
    this.addChild(cancel.button);
  }

  /** Show the pair (freshly disabled unless told otherwise). */
  show(confirmText = 'CONFIRM'): void {
    this.visible = true;
    this.setConfirm(false, confirmText);
    this.onVisible?.(true);
  }

  /** Enable/disable CONFIRM; optionally rename it ("CONFIRM → Hired Claw"). */
  setConfirm(enabled: boolean, text?: string): void {
    this.enabled = enabled;
    if (text !== undefined) this.confirmLabel.text = text;
    this.confirmLabel.style.fill = enabled ? COLORS.confirmGreen : 0x9a9aa0;
    this.setConfirmEnabled(enabled);
  }

  hide(): void {
    if (!this.visible) return;
    this.visible = false;
    this.onVisible?.(false);
  }
}
