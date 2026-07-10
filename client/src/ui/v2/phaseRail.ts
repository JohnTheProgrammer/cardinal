// ─── UI v2: universal phase rail ─────────────────────────────────────────────
// Thin left column: the current turn's phases top-to-bottom, active phase
// bright, the rest dim. Clicking a phase opens a small popover to toggle a
// priority stop per side (games that don't hold priority just pass no
// onToggleStop and the rail is display-only). Marked stops render as pips:
// blue = stop on my turn, orange-red = stop on the opponent's. Progression
// buttons (End Turn / Pass…) dock below the phase list via `controls`.

import { Container, Graphics, Text, TextStyle } from 'pixi.js';
import { FLAT, FONT_BODY } from '../../theme';
import { GRID } from './grid';
import { flatButton } from '../../runtime/panes';

export interface PhaseDef {
  id: string;
  label: string;
}

const ROW_H = 30;
const PIP_MINE = 0x4a90e0;      // blue — stop during my own turn
const PIP_THEIRS = 0xff8c2a;    // orange-red — stop during the opponent's

export class PhaseRail extends Container {
  /** Toggle a priority stop; omit to disable stop-marking entirely. */
  onToggleStop?: (phaseId: string, side: 'mine' | 'theirs') => void;

  readonly controls = new Container(); // progression buttons dock here

  private readonly phases: PhaseDef[];
  private rows = new Map<string, { bg: Graphics; label: Text; pips: Graphics }>();
  private popover: Container | null = null;
  private stopsMine = new Set<string>();
  private stopsTheirs = new Set<string>();
  private activeId: string | null = null;

  constructor(phases: PhaseDef[]) {
    super();
    this.phases = phases;
    const g = GRID.phaseRail;
    this.position.set(g.x, g.y);

    const frame = new Graphics();
    frame.rect(0, 0, g.w, g.h).fill({ color: FLAT.paneBg });
    frame.rect(0, 0, g.w, g.h).stroke({ width: 1, color: FLAT.paneBorder });
    this.addChild(frame);

    const title = new Text({
      text: 'Turn',
      style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 12, fontWeight: 'bold', fill: FLAT.textDim }),
    });
    title.position.set(10, 8);
    this.addChild(title);

    phases.forEach((p, i) => {
      const y = 34 + i * ROW_H;
      const bg = new Graphics();
      const label = new Text({
        text: p.label,
        style: new TextStyle({ fontFamily: FONT_BODY, fontSize: 13, fill: FLAT.textDim }),
      });
      label.position.set(12, y + 6);
      const pips = new Graphics();
      const row = new Container();
      row.addChild(bg, label, pips);
      row.eventMode = 'static';
      row.cursor = 'pointer';
      row.hitArea = { contains: (px: number, py: number) => px >= 0 && px <= g.w && py >= y && py <= y + ROW_H };
      row.on('pointertap', () => this.openPopover(p.id, y));
      this.addChild(row);
      this.rows.set(p.id, { bg, label, pips });
      this.drawRow(p.id, y);
    });

    this.controls.position.set(10, 34 + phases.length * ROW_H + 18);
    this.addChild(this.controls);
  }

  /** A full-width (rail-width) progression button; stack order = add order. */
  addControl(text: string): ReturnType<typeof flatButton> {
    const b = flatButton(text, GRID.phaseRail.w - 20, 30);
    b.button.position.set((GRID.phaseRail.w - 20) / 2, this.controls.children.length * 38 + 15);
    this.controls.addChild(b.button);
    return b;
  }

  setActive(phaseId: string | null): void {
    if (phaseId === this.activeId) return;
    this.activeId = phaseId;
    this.redraw();
  }

  setStops(mine: Set<string>, theirs: Set<string>): void {
    this.stopsMine = new Set(mine);
    this.stopsTheirs = new Set(theirs);
    this.redraw();
  }

  private redraw(): void {
    this.phases.forEach((p, i) => this.drawRow(p.id, 34 + i * ROW_H));
  }

  private drawRow(phaseId: string, y: number): void {
    const row = this.rows.get(phaseId);
    if (!row) return;
    const active = phaseId === this.activeId;
    row.bg.clear();
    if (active) {
      row.bg.rect(2, y + 1, GRID.phaseRail.w - 4, ROW_H - 2).fill({ color: 0x3a3a55 });
      row.bg.rect(2, y + 1, GRID.phaseRail.w - 4, ROW_H - 2).stroke({ width: 1, color: 0x8a8ad0 });
    }
    row.label.style.fill = active ? 0xffffff : FLAT.textDim;
    row.label.style.fontWeight = active ? 'bold' : 'normal';
    row.pips.clear();
    let px = GRID.phaseRail.w - 12;
    if (this.stopsTheirs.has(phaseId)) {
      row.pips.circle(px, y + ROW_H / 2, 4).fill({ color: PIP_THEIRS });
      px -= 12;
    }
    if (this.stopsMine.has(phaseId)) {
      row.pips.circle(px, y + ROW_H / 2, 4).fill({ color: PIP_MINE });
    }
  }

  /** Small popover with one toggle per side (the user's stop-marking idea). */
  private openPopover(phaseId: string, rowY: number): void {
    this.closePopover();
    if (!this.onToggleStop) return;
    const pop = new Container();
    // BACKDROP dismissal (not a window listener): a capture-phase DOM
    // listener destroyed the popover BEFORE Pixi delivered the button tap —
    // stop-marking never registered. A Pixi backdrop keeps ordering honest:
    // button clicks hit the deeper button; anything else hits this and closes.
    const backdrop = new Graphics();
    backdrop.rect(-4000, -4000, 9000, 9000).fill({ color: 0x000000, alpha: 0.0001 });
    backdrop.eventMode = 'static';
    backdrop.on('pointerdown', (e) => {
      e.stopPropagation();
      this.closePopover();
    });
    pop.addChild(backdrop);
    const w = 150;
    const bg = new Graphics();
    bg.rect(0, 0, w, 78).fill({ color: 0x1a1a1e });
    bg.rect(0, 0, w, 78).stroke({ width: 1, color: FLAT.paneBorder });
    pop.addChild(bg);
    const mk = (text: string, on: boolean, color: number, y: number, side: 'mine' | 'theirs'): void => {
      const b = flatButton(`${on ? '✓ ' : ''}${text}`, w - 16, 28);
      b.label.style.fill = on ? color : FLAT.buttonText;
      b.button.position.set(w / 2, y);
      b.button.on('pointerdown', (e) => e.stopPropagation());
      b.button.on('pointertap', () => {
        this.onToggleStop?.(phaseId, side);
        this.closePopover();
      });
      pop.addChild(b.button);
    };
    mk('Stop: my turn', this.stopsMine.has(phaseId), PIP_MINE, 22, 'mine');
    mk('Stop: their turn', this.stopsTheirs.has(phaseId), PIP_THEIRS, 56, 'theirs');
    pop.position.set(GRID.phaseRail.w + 6, Math.min(rowY, GRID.phaseRail.h - 90));
    this.addChild(pop);
    this.popover = pop;
    // the popover extends over the player column — float the whole rail while open
    this.baseZ = this.zIndex;
    this.zIndex = 9999;
  }

  private closePopover(): void {
    if (this.popover) this.zIndex = this.baseZ;
    this.popover?.destroy({ children: true });
    this.popover = null;
  }
  private baseZ = 0;
}
