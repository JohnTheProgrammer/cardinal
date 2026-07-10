// ─── MTG step animator ───────────────────────────────────────────────────────
// The pump's per-step decoration pass: plays a step's transitions AGAINST THE
// PREVIOUS board (sprites still show the old state) before the table syncs to
// the step's view — so a dying blocker is still on screen when the attacker's
// lunge lands on it. Mirrors the HS animator's role; grows with the feel work
// (card flights, stack pops, floating numbers ride here).

import { wait } from '../../core/tween';
import type { GameAction } from './engine';
import type { MtgTable } from './table';

export interface MtgStep {
  cause: GameAction;
  delta: GameAction[];
}

/** Animate one settled step. Resolves when the step's beats have landed. */
export async function playMtgStep(table: MtgTable, step: MtgStep): Promise<void> {
  // Combat/damage beats: every battlefield damage source jabs its victim.
  let lunges = 0;
  for (const a of step.delta) {
    const p = a.payload as Record<string, unknown> | undefined;
    if (a.type === 'DAMAGE_TARGET' && typeof p?.sourceId === 'string' && typeof p?.targetId === 'string') {
      table.combatLunge(p.sourceId, p.targetId, lunges * 150);
      lunges++;
    }
  }
  if (lunges > 0) {
    // jab-in (130ms) + impact + most of the recoil, staggered per lunge
    await wait(150 * (lunges - 1) + 320);
  }
}

/** Breathing room AFTER a step, before the next one plays (a whole bot turn
 *  arrives as one burst — pacing is what makes it readable). */
export function stepPause(causeType: string): number {
  switch (causeType) {
    case 'EXCHANGE_PRIORITY':
      return 70; // pass-pass-pass chains should stay brisk
    case 'CAST_SPELL':
    case 'ACTIVATE_ABILITY':
    case 'PLAY_LAND':
      return 330;
    case 'DECLARE_ATTACKERS':
    case 'DECLARE_BLOCKERS':
      return 400;
    default:
      return 190;
  }
}
