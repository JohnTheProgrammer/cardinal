// ─── Shared carry gesture (pick a hand card up, place it on the board) ──────
// Extracted in the consolidation pass: HS, MTG and GA each carried a
// near-identical maybe→carry machine. ONE gesture, two grips (docs/
// interactions.md): a press ARMS (maybe); moving past the threshold makes it
// a held drag (release places); a quick click makes it a sticky carry (the
// card rides the cursor; a second click places). The delegate owns what
// "place" means, board bounds, and how a cancelled card returns home.

import type { Container } from 'pixi.js';

export interface CarryDelegate<TCard, TSprite extends Container> {
  /** Dress the sprite for carrying (pointer-transparent! — the hard-won
   *  lesson: a carried sprite must not eat its own placement click). */
  onPickup(sprite: TSprite): void;
  /** Follow the cursor (default sets position). */
  onMove?(sprite: TSprite, x: number, y: number): void;
  /** Board bounds for the HELD grip: releasing a drag OFF-board demotes to
   *  the sticky carry (keep holding) instead of placing — placement CLICKS
   *  always reach place(), which handles its own off-board cancel. */
  canPlace?(x: number, y: number): boolean;
  /** The activation click/drop. Off-board handling (snap back) is the
   *  delegate's business — call its own cancel path. */
  place(card: TCard, sprite: TSprite, x: number, y: number): void;
  /** Explicit cancel (right-click / Esc). */
  cancel(card: TCard, sprite: TSprite): void;
}

type CarryState<TCard, TSprite> =
  | { kind: 'maybe'; card: TCard; sprite: TSprite; startX: number; startY: number }
  | { kind: 'carry'; card: TCard; sprite: TSprite; held: boolean };

export class CarryMachine<TCard, TSprite extends Container> {
  private state: CarryState<TCard, TSprite> | null = null;
  private readonly d: CarryDelegate<TCard, TSprite>;
  private readonly threshold: number;

  constructor(delegate: CarryDelegate<TCard, TSprite>, threshold = 10) {
    this.d = delegate;
    this.threshold = threshold;
  }

  get active(): boolean {
    return this.state !== null;
  }

  get carrying(): boolean {
    return this.state?.kind === 'carry';
  }

  get card(): TCard | null {
    return this.state?.card ?? null;
  }

  get sprite(): TSprite | null {
    return this.state?.sprite ?? null;
  }

  /** Press on a hand card arms the gesture. */
  beginMaybe(card: TCard, sprite: TSprite, x: number, y: number): void {
    if (this.state) return;
    this.state = { kind: 'maybe', card, sprite, startX: x, startY: y };
  }

  /** Returns true when the move was consumed by the gesture. */
  pointerMove(x: number, y: number): boolean {
    const s = this.state;
    if (!s) return false;
    if (s.kind === 'maybe') {
      if (Math.hypot(x - s.startX, y - s.startY) > this.threshold) this.toCarry(true);
      else return true;
    }
    const c = this.state;
    if (c?.kind === 'carry') {
      if (this.d.onMove) this.d.onMove(c.sprite, x, y);
      else c.sprite.position.set(x, y);
      return true;
    }
    return true;
  }

  /** Release: a held drag places; a quick release goes sticky. Returns true
   *  when consumed. */
  pointerUp(x: number, y: number): boolean {
    const s = this.state;
    if (!s) return false;
    if (s.kind === 'maybe') {
      this.toCarry(false); // sticky pickup — the card now rides the cursor
      const c = this.state as CarryState<TCard, TSprite> & { kind: 'carry' };
      if (this.d.onMove) this.d.onMove(c.sprite, x, y);
      else c.sprite.position.set(x, y);
      return true;
    }
    if (s.kind === 'carry' && s.held) {
      if (this.d.canPlace && !this.d.canPlace(x, y)) {
        this.state = { ...s, held: false }; // off-board release: keep carrying
        return true;
      }
      this.resolvePlace(x, y);
      return true;
    }
    return false;
  }

  /** A fresh press while sticky-carrying is the placement click. Returns true
   *  when consumed. */
  pointerDown(x: number, y: number): boolean {
    const s = this.state;
    if (s?.kind === 'carry' && !s.held) {
      this.resolvePlace(x, y);
      return true;
    }
    return false;
  }

  /** Right-click / Esc. */
  cancel(): void {
    const s = this.state;
    if (!s) return;
    this.state = null;
    this.d.cancel(s.card, s.sprite);
  }

  private toCarry(held: boolean): void {
    const s = this.state;
    if (s?.kind !== 'maybe') return;
    this.state = { kind: 'carry', card: s.card, sprite: s.sprite, held };
    this.d.onPickup(s.sprite);
  }

  private resolvePlace(x: number, y: number): void {
    const s = this.state;
    if (s?.kind !== 'carry') return;
    this.state = null;
    this.d.place(s.card, s.sprite, x, y);
  }
}
