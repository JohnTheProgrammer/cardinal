// ─── Shared interaction state: staged selection with explicit confirm ───────
// The heart of the canonical patterns (docs/interactions.md): a click on a
// thing is a SELECTION, never a commit — commits live on confirm buttons.
// TargetStage models the staged set between activation and confirmation:
// toggle targets in and out, ask whether the selection is confirmable, and
// read it back to compose the intent. Pure logic, no Pixi — tables own the
// rendering (glows, rings, the ConfirmBar widget) and the intent submission.

export interface TargetStageOpts {
  /** Legal ids (from the host's offer list — never re-derived rules). */
  validTargets: string[];
  /** How many must be staged to confirm (default exactly 1). */
  min?: number;
  /** Staging cap; at max=1 a new pick REPLACES the old (the common case —
   *  clicking another target moves the selection instead of refusing). */
  max?: number;
  /** Called after every change — the table re-dresses affordances. */
  onChange?: () => void;
}

export class TargetStage {
  readonly validTargets: string[];
  private readonly min: number;
  private readonly max: number;
  private readonly onChange?: () => void;
  private stagedIds: string[] = [];

  constructor(opts: TargetStageOpts) {
    this.validTargets = opts.validTargets;
    this.min = opts.min ?? 1;
    this.max = opts.max ?? 1;
    this.onChange = opts.onChange;
  }

  get staged(): readonly string[] {
    return this.stagedIds;
  }

  /** The single staged id (the max=1 common case), or null. */
  get stagedOne(): string | null {
    return this.stagedIds[0] ?? null;
  }

  isStaged(id: string): boolean {
    return this.stagedIds.includes(id);
  }

  /** Stage/unstage a target. Returns true if the click was meaningful (a
   *  legal target was toggled) — an illegal id is ignored, not an error. */
  toggle(id: string): boolean {
    if (!this.validTargets.includes(id)) return false;
    const at = this.stagedIds.indexOf(id);
    if (at >= 0) {
      this.stagedIds.splice(at, 1);
    } else if (this.stagedIds.length < this.max) {
      this.stagedIds.push(id);
    } else if (this.max === 1) {
      this.stagedIds = [id]; // replace, don't refuse
    } else {
      return false; // multi-select at cap: explicit unstage first
    }
    this.onChange?.();
    return true;
  }

  get canConfirm(): boolean {
    return this.stagedIds.length >= this.min && this.stagedIds.length <= this.max;
  }

  /** The staging cap — >1 means a multi-target composition (tables label the
   *  running count, e.g. "CONFIRM (2/3)"). */
  get maxTargets(): number {
    return this.max;
  }
}
