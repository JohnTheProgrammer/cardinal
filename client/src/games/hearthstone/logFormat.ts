// ─── Hearthstone step → game-log lines (Cockatrice Messages style) ──────────

import type { StepUpdate } from './engine';
import { HUMAN } from './engine';
import { keyIn, nameOr, type LogEntry } from '../../runtime/logFormat';

const who = (pid: string | undefined): string => (pid === HUMAN ? 'You' : 'Opponent');

export function formatHsStep(step: StepUpdate): LogEntry[] {
  const out: LogEntry[] = [];
  // structural view for generic name resolution (typed fields lack index sigs)
  const view = step.view as unknown as { fields: Record<string, unknown>; players: string[] };
  const cause = step.cause;
  const p = (cause.payload ?? {}) as Record<string, unknown>;

  switch (cause.type) {
    case 'PLAY_CARD': {
      const card = nameOr(view, p.cardId, 'a card');
      const target = typeof p.targetId === 'string' ? ` → ${nameOr(view, p.targetId, 'a target')}` : '';
      out.push({
        text: `${who(cause.playerId)} play${cause.playerId === HUMAN ? '' : 's'} ${card}${target}`,
        bold: true, color: 0xa8d8ff,
        ...(keyIn(view, p.cardId) !== null ? { cardKey: keyIn(view, p.cardId)! } : {}),
      });
      break;
    }
    case 'DECLARE_ATTACK':
      out.push({ text: `${nameOr(view, p.attackerId, 'A minion')} attacks ${nameOr(view, p.defenderId, 'a target')}`, color: 0xffb0a0 });
      break;
    case 'USE_HERO_POWER': {
      const target = typeof p.targetId === 'string' ? ` → ${nameOr(view, p.targetId, 'a target')}` : '';
      out.push({ text: `${who(cause.playerId)} use${cause.playerId === HUMAN ? '' : 's'} hero power${target}`, color: 0xa8d8ff });
      break;
    }
    case 'SUBMIT_CHOICE': {
      const answer = (p.answer ?? {}) as Record<string, unknown>;
      const replaced = Array.isArray(answer.replace) ? answer.replace.length : 0;
      out.push({ text: `${who(cause.playerId)} mulligan${cause.playerId === HUMAN ? '' : 's'}: ${replaced === 0 ? 'keep all' : `replace ${replaced}`}` });
      break;
    }
    case 'DEBUG_UNDO':
      out.push({ text: '— UNDO (debug) —', bold: true, color: 0xe08ae0 });
      break;
    case 'DEBUG_STATE_EDIT':
      out.push({ text: '— state edited (debug) —', bold: true, color: 0xe08ae0 });
      break;
    default:
      break;
  }

  for (const a of step.delta) {
    const ap = (a.payload ?? {}) as Record<string, unknown>;
    switch (a.type) {
      case 'START_TURN':
        out.push({ text: `— Turn ${(ap.turnNumber as number ?? 0) + 1}: ${who(a.playerId)} —`, bold: true, color: 0xffe08a });
        break;
      case 'MOVE_ENTITY':
        if (ap.fromField === 'deck' && ap.toField === 'hand') {
          out.push({
            text: `${who(a.playerId ?? (ap.toPlayerId as string))} draw${(a.playerId ?? ap.toPlayerId) === HUMAN ? '' : 's'} ${nameOr(view, ap.entityId)}`,
            color: 0xb8e8b0,
            ...(keyIn(view, ap.entityId) !== null ? { cardKey: keyIn(view, ap.entityId)! } : {}),
          });
        } else if (ap.fromField === 'battlefield' && ap.toField === 'graveyard') {
          out.push({ text: `${nameOr(view, ap.entityId, 'A minion')} dies`, color: 0xc0c0c8 });
        }
        break;
      case 'DAMAGE_DEALT':
        out.push({ text: `${nameOr(view, ap.targetId, 'A character')} takes ${ap.amount}` });
        break;
      default:
        break;
    }
  }
  return out;
}
