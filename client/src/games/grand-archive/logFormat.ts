// ─── GA step → game-log lines (Messages pane) ────────────────────────────────
// The cause vocabulary here mirrors the GA DSL's player-facing actions
// (ACTIVATE / ACTIVATE_REGALIA / ACTIVATE_ENLIGHTEN / MATERIALIZE /
// DECLARE_ATTACK / SUBMIT_CHOICE / EXCHANGE_PRIORITY) with GA's payload keys
// (`attacker`/`target`, not the HS-style `attackerId`/`targetId`).

import type { GaStep } from './engine';
import { keyIn, nameOr, pretty, type LogEntry } from '../../runtime/logFormat';

/** A named-card line; carries cardKey so the pane can style + hover-preview it. */
function cardLine(
  view: { fields: Record<string, unknown>; players: string[] },
  text: string, id: unknown, color: number,
): LogEntry {
  const key = keyIn(view, id);
  return { text, bold: true, color, ...(key !== null ? { cardKey: key } : {}) };
}

export function formatGaStep(step: GaStep): LogEntry[] {
  const out: LogEntry[] = [];
  const view = step.view as unknown as { fields: Record<string, unknown>; players: string[] };
  const cause = step.cause;
  const p = (cause.payload ?? {}) as Record<string, unknown>;
  const pid = cause.playerId ?? '?';

  switch (cause.type) {
    case 'ACTIVATE': {
      const paid = Array.isArray(p.payment) && p.payment.length > 0
        ? ` (reserving ${p.payment.length})` : '';
      const target = typeof p.target === 'string'
        ? ` → ${nameOr(view, p.target, 'a target')}` : '';
      out.push(cardLine(view, `${pid} activates ${nameOr(view, p.cardId, 'a card')}${paid}${target}`, p.cardId, 0xa8d8ff));
      break;
    }
    case 'ACTIVATE_REGALIA':
      out.push(cardLine(view, `${pid} activates ${nameOr(view, p.cardId, 'a regalia')}'s ability`, p.cardId, 0xa8d8ff));
      break;
    case 'ACTIVATE_ENLIGHTEN':
      out.push({ text: `${pid} spends 3 enlighten to draw`, bold: true, color: 0xa8d8ff });
      break;
    case 'MATERIALIZE':
      out.push(cardLine(view, `${pid} materializes ${nameOr(view, p.cardId, 'a card')}`, p.cardId, 0xd8c8ff));
      break;
    case 'DECLARE_ATTACK': {
      const weapon = typeof p.weapon === 'string' ? ` with ${nameOr(view, p.weapon, 'a weapon')}` : '';
      out.push(cardLine(view,
        `${nameOr(view, p.attacker, `${pid}'s champion`)} attacks ${nameOr(view, p.target, 'a target')}${weapon}`,
        p.attacker, 0xffb0a0));
      break;
    }
    case 'SUBMIT_CHOICE':
      out.push({ text: `${pid} makes a choice`, color: 0x9a9aa0 });
      break;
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
      case 'MOVE_TO_NEXT_PHASE':
        if (typeof ap.phaseId === 'string') out.push({ text: `— ${pretty(ap.phaseId)} —`, color: 0x8a8a92 });
        break;
      case 'START_TURN':
        out.push({ text: `— Turn ${((ap.turnNumber as number) ?? 0) + 1}: ${a.playerId} —`, bold: true, color: 0xffe08a });
        break;
      case 'MOVE_ENTITY': {
        const from = ap.fromField, to = ap.toField;
        const who = (a.playerId ?? ap.toPlayerId ?? '?') as string;
        if (from === 'main_deck' && to === 'hand') {
          const key = keyIn(view, ap.entityId);
          out.push({
            text: `${who} draws ${nameOr(view, ap.entityId)}`, color: 0xb8e8b0,
            ...(key !== null ? { cardKey: key } : {}),
          });
        } else if (from === 'hand' && to === 'memory') {
          out.push({ text: `${who} reserves a card`, color: 0x9a9aa0 });
        } else if (from === 'memory' && to === 'hand') {
          out.push({ text: `${who} returns a reserved card to hand`, color: 0x9a9aa0 });
        } else if (from === 'stack' && to === 'field') {
          out.push(cardLine(view, `${nameOr(view, ap.entityId, 'A unit')} enters the field`, ap.entityId, 0xb8d8c0));
        } else if (from === 'stack' && to === 'graveyard') {
          out.push({ text: `${nameOr(view, ap.entityId, 'A spell')} resolves`, color: 0x9a9aa0 });
        } else if (to === 'graveyard' && (from === 'field' || from === 'intent')) {
          out.push({ text: `${nameOr(view, ap.entityId, 'A unit')} is destroyed`, color: 0xc0c0c8 });
        } else if (to === 'banish') {
          out.push({ text: `${nameOr(view, ap.entityId, 'a card')} is banished`, color: 0x9a9aa0 });
        }
        break;
      }
      case 'DAMAGE_TARGET':
      case 'DEAL_DAMAGE':
        out.push({ text: `${nameOr(view, ap.sourceId, 'A source')} deals ${ap.amount} to ${nameOr(view, ap.targetId, 'a target')}` });
        break;
      default:
        break;
    }
  }
  return out;
}
