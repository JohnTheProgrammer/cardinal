// ─── Delta → animation timeline ──────────────────────────────────────────────
// The session sends each seat a scrubbed journal of everything a dispatch
// caused (including attempts that were replaced — e.g. a hit eaten by Divine
// Shield, which arrives as a DAMAGE_TARGET with meta.replacedByEffect). This
// module walks that journal and plays the juice, then hands authority back to
// Table.sync(view) for final layout. Entries scrubbed for this seat name no
// entity — their fx are skipped, which is the redaction working as intended.

import type { Table } from './table';
import type { StepUpdate, GameAction } from './engine';
import { HUMAN, findInView } from './engine';
import { wait } from '../../core/tween';
import { COLORS } from '../../theme';

const num = (v: unknown): number => (typeof v === 'number' ? v : 0);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export async function playStep(table: Table, step: StepUpdate): Promise<void> {
  const root = step.cause;

  // Opponent plays get a card reveal so the human can read what happened.
  // Identity comes from the POST-step view: the played card now sits somewhere
  // public (battlefield/graveyard/weapon); its hand-stub past stays hidden.
  if (root.type === 'PLAY_CARD' && root.playerId !== HUMAN) {
    const card = findInView(step.view, str(root.payload?.cardId));
    if (card) await table.revealEnemyCard(card);
  }

  // attacks: lunge into the defender, impact effects at contact
  if (root.type === 'DECLARE_ATTACK') {
    const attackerId = str(root.payload?.attackerId);
    const defenderId = str(root.payload?.defenderId);
    await table.lunge(attackerId, defenderId, () => playImpactFx(table, step.delta));
    table.sync(step.view);
    await table.settle();
    return;
  }

  await playDeltaFx(table, step.delta);
  table.sync(step.view);
  await table.settle();
}

/** Impact-style steps (attacks): fire all damage fx at the moment of contact. */
function playImpactFx(table: Table, delta: GameAction[]): void {
  let heavy = false;
  for (const a of delta) {
    if (a.type === 'DAMAGE_TARGET' && a.meta?.replacedByEffect) {
      const pos = table.positionOf(str(a.payload?.targetId));
      if (pos) table.fx.shieldPop(pos.x, pos.y);
    }
    if (a.type === 'DAMAGE_DEALT') {
      const target = str(a.payload?.targetId);
      const amount = num(a.payload?.amount);
      const pos = table.positionOf(target);
      if (pos) {
        table.fx.splat(pos.x, pos.y, amount, 'damage');
        table.fx.burst(pos.x, pos.y, COLORS.damage, { count: 12, speed: 220 });
      }
      if (amount >= 4) heavy = true;
    }
    if (a.type === 'FREEZE_TARGET') {
      const pos = table.positionOf(str(a.payload?.targetId));
      if (pos) table.fx.frost(pos.x, pos.y);
    }
  }
  table.fx.shake(heavy ? 11 : 6, heavy ? 380 : 260);
}

/** Sequential pass for casts, powers, turn rolls: staggered, readable fx. */
export async function playDeltaFx(table: Table, delta: GameAction[]): Promise<void> {
  for (const a of delta) {
    switch (a.type) {
      case 'DAMAGE_TARGET': {
        if (a.meta?.replacedByEffect) {
          const pos = table.positionOf(str(a.payload?.targetId));
          if (pos) {
            table.fx.shieldPop(pos.x, pos.y);
            await wait(240);
          }
        }
        break;
      }
      case 'DAMAGE_DEALT': {
        const pos = table.positionOf(str(a.payload?.targetId));
        const amount = num(a.payload?.amount);
        if (pos) {
          table.fx.splat(pos.x, pos.y, amount, 'damage');
          table.fx.burst(pos.x, pos.y, COLORS.damage, { count: 10, speed: 190 });
          if (amount >= 4) table.fx.shake(8, 300);
          await wait(170);
        }
        break;
      }
      case 'HEAL_TARGET': {
        const pos = table.positionOf(str(a.payload?.targetId));
        if (pos) {
          table.fx.splat(pos.x, pos.y, num(a.payload?.amount), 'heal');
          table.fx.ring(pos.x, pos.y, COLORS.heal, 110);
          await wait(200);
        }
        break;
      }
      case 'FREEZE_TARGET': {
        const pos = table.positionOf(str(a.payload?.targetId));
        if (pos) {
          table.fx.frost(pos.x, pos.y);
          await wait(160);
        }
        break;
      }
      case 'ADD_EFFECT': {
        // buffs: sparkle the target if we can see one
        const effect = a.payload?.effect as { targetId?: string; kind?: string } | undefined;
        if (effect?.targetId && effect.kind === 'modifier') {
          const pos = table.positionOf(effect.targetId);
          if (pos) {
            table.fx.ring(pos.x, pos.y, COLORS.shieldGold, 90);
            table.fx.burst(pos.x, pos.y, COLORS.goldBright, { count: 10, speed: 120, gravity: -60 });
            await wait(160);
          }
        }
        break;
      }
      case 'DESTROY_ENTITY': {
        // the dissolve itself happens in sync(); a quick pre-shudder reads well
        const pos = table.positionOf(str(a.payload?.entityId));
        if (pos) await wait(60);
        break;
      }
      case 'START_TURN': {
        if (a.playerId && !table.suppressBanners) {
          await table.fx.banner(a.playerId === HUMAN ? 'YOUR TURN' : 'ENEMY TURN', a.playerId === HUMAN ? COLORS.gold : 0xb04a3a);
        }
        break;
      }
      default:
        break;
    }
  }
}
