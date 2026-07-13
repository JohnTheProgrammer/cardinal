// ─── MTG step → game-log lines (Cockatrice Messages style) ──────────────────

import type { GameAction, MState } from './engine';
import { keyIn, nameOr, pretty, type LogEntry } from '../../runtime/logFormat';

export interface MtgStepLike {
  cause: GameAction;
  delta: GameAction[];
  view: MState;
}

// palette ---------------------------------------------------------------------
const C = {
  cast: 0xa8d8ff, land: 0xb8e8b0, ability: 0xa8d8ff, combat: 0xffb0a0,
  resolve: 0xd8c8ff, draw: 0xb8e8b0, death: 0xc0c0c8, trigger: 0xf0c674,
  counter: 0xff7a6a, phase: 0x8a8a92, turn: 0xffe08a, priority: 0x70707a,
  choice: 0x9a9aa0, life: 0xff9a9a, exile: 0xd0a0e0, debug: 0xe08ae0,
} as const;

/** First payload field that resolves to a display name, else the fallback. */
function nameFrom(view: LogView, p: Record<string, unknown>, keys: string[], fallback = 'a card'): string {
  for (const k of keys) {
    const v = p[k];
    if (typeof v === 'string' && v !== '' && nameOr(view, v, '') !== '') return nameOr(view, v, fallback);
  }
  return fallback;
}
/** cardKey spread for the first id-bearing key that's a visible template. */
function keyFrom(view: LogView, p: Record<string, unknown>, keys: string[]): { cardKey: string } | Record<string, never> {
  for (const k of keys) {
    const key = keyIn(view, p[k]);
    if (key !== null) return { cardKey: key };
  }
  return {};
}
const idList = (view: LogView, v: unknown): string =>
  Array.isArray(v) ? (v as unknown[]).map(x => nameOr(view, x, String(x))).join(', ') : '';

/** Name + location: "Grizzly Bears (player_2's battlefield)" — THE target
 *  formatter (dogfood batch 12: a smart-passed stack blip was the only
 *  window on Dauntless Bodyguard's pick; every targeted spell/ability/choice
 *  now logs its object AND the zone it sits in). Players format as-is. */
function namedWhere(view: LogView, id: unknown): string {
  if (typeof id !== 'string') return String(id);
  if ((view.players ?? []).includes(id)) return id;
  const name = nameOr(view, id, id);
  const where = whereIs(view, id);
  return where ? `${name} (${where})` : name;
}
const namedWhereList = (view: LogView, v: unknown): string =>
  Array.isArray(v) ? (v as unknown[]).map(x => namedWhere(view, x)).join(', ') : '';

type LogView = { fields: Record<string, unknown>; players: string[] };

/** Where an id currently lives in the viewer's projection: "player_2's hand",
 *  "your library top", … — the WHO/WHERE half of a reveal line (batch 8 A:
 *  bare card art with no location context made the reveal zone unreadable). */
function whereIs(view: LogView, id: string): string | null {
  const ZONES: [string, string][] = [['hand', 'hand'], ['deck', 'library'], ['graveyard', 'graveyard'], ['exile', 'exile'], ['battlefield', 'battlefield']];
  for (const [field, label] of ZONES) {
    const zone = view.fields[field] as Record<string, { id: string }[]> | undefined;
    for (const pid of view.players) {
      if ((zone?.[pid] ?? []).some(c => c.id === id)) return `${pid}'s ${label}`;
    }
  }
  if (((view.fields.stack as { id: string }[] | undefined) ?? []).some(c => c.id === id)) return 'the stack';
  return null;
}

/** Human summary of a SUBMIT_CHOICE answer (targets, sacrifice, mode, …). */
function describeChoice(view: LogView, pid: string, answer: Record<string, unknown>): string {
  if ('mulligan' in answer) return `${pid} takes a mulligan`;
  if ('keep' in answer) return `${pid} keeps their hand`;
  const tgt = answer.target ?? answer.targets;
  if (tgt !== undefined && tgt !== null) {
    const names = Array.isArray(tgt) ? namedWhereList(view, tgt) : namedWhere(view, tgt);
    return names ? `${pid} chooses target: ${names}` : `${pid} chooses no target`;
  }
  if (Array.isArray(answer.sacrifice)) return `${pid} sacrifices ${idList(view, answer.sacrifice) || 'nothing'}`;
  if (Array.isArray(answer.discard)) return `${pid} discards ${answer.discard.length} card(s)`;
  if (Array.isArray(answer.attackerIds)) return `${pid} declares attackers: ${idList(view, answer.attackerIds) || 'none'}`;
  if (Array.isArray(answer.blocks)) {
    const bs = answer.blocks as { blockerId?: string; attackerId?: string }[];
    return bs.length ? bs.map(b => `${nameOr(view, b.blockerId, 'A creature')} blocks ${nameOr(view, b.attackerId, 'an attacker')}`).join('; ')
      : `${pid} declares no blocks`;
  }
  if ('toGraveyard' in answer) return `${pid} surveils (${answer.toGraveyard ? 'to graveyard' : 'kept on top'})`;
  if (typeof answer.mode === 'string') return `${pid} chooses mode: ${pretty(answer.mode)}`;
  if (typeof answer.name === 'string') return `${pid} names ${answer.name}`;
  if ('pay' in answer) return `${pid} ${answer.pay ? 'pays the cost' : 'declines to pay'}`;
  // GENERIC entity fallback: any answer value that resolves to a visible
  // card logs by name + zone — an as-enters pick (Dauntless Bodyguard's
  // ward) or any future keyed answer is never a mute "makes a choice".
  const resolved: string[] = [];
  for (const v of Object.values(answer)) {
    for (const id of Array.isArray(v) ? v : [v]) {
      if (typeof id === 'string' && nameOr(view, id, '') !== '') resolved.push(namedWhere(view, id));
    }
  }
  if (resolved.length > 0) return `${pid} chooses: ${resolved.join(', ')}`;
  return `${pid} makes a choice`;
}

export function formatMtgStep(step: MtgStepLike): LogEntry[] {
  const out: LogEntry[] = [];
  const view = step.view as unknown as LogView;
  const phaseId = (step.view as unknown as { turnState?: { phaseId?: string } }).turnState?.phaseId;
  const cause = step.cause;
  const p = (cause.payload ?? {}) as Record<string, unknown>;
  const pid = cause.playerId ?? '?';

  switch (cause.type) {
    case 'CAST_SPELL': {
      const name = nameOr(view, p.cardId, 'a spell');
      const targets = Array.isArray(p.targets) && p.targets.length > 0
        ? ` → ${(p.targets as string[]).map(t => namedWhere(view, t)).join(', ')}` : '';
      const options = Array.isArray(p.options) && p.options.length > 0 ? ` (+${(p.options as string[]).join(', ')})` : '';
      out.push({
        text: `${pid} casts ${name}${options}${targets}`, bold: true, color: C.cast,
        ...keyFrom(view, p, ['cardId']),
      });
      break;
    }
    case 'PLAY_LAND':
      out.push({
        text: `${pid} plays ${nameOr(view, p.cardId, 'a land')}`, color: C.land,
        ...keyFrom(view, p, ['cardId']),
      });
      break;
    case 'ACTIVATE_MANA_ABILITY':
      out.push({ text: `${pid} taps ${nameOr(view, p.cardId, 'a land')} for mana`, color: C.priority });
      break;
    case 'ACTIVATE_ABILITY': {
      const targets = Array.isArray(p.targets) && p.targets.length > 0 ? ` → ${namedWhereList(view, p.targets)}` : '';
      out.push({
        text: `${pid} activates ${nameFrom(view, p, ['sourceId', 'cardId'], 'an ability')}${p.abilityKey ? `: ${pretty(String(p.abilityKey))}` : ''}${targets}`,
        color: C.ability, ...keyFrom(view, p, ['sourceId', 'cardId']),
      });
      break;
    }
    case 'DECLARE_ATTACKERS': {
      const names = Array.isArray(p.attackerIds) ? (p.attackerIds as string[]).map(a => nameOr(view, a, a)).join(', ') : '?';
      out.push({ text: `${pid} attacks with ${names}`, bold: true, color: C.combat });
      break;
    }
    case 'DECLARE_BLOCKERS': {
      const blocks = Array.isArray(p.blocks) ? p.blocks as { blockerId: string; attackerId: string }[] : [];
      if (blocks.length === 0) out.push({ text: `${pid} declares no blocks`, color: C.combat });
      for (const b of blocks) {
        out.push({ text: `${nameOr(view, b.blockerId, 'A creature')} blocks ${nameOr(view, b.attackerId, 'an attacker')}`, color: C.combat });
      }
      break;
    }
    case 'EXCHANGE_PRIORITY':
      // Every priority pass, logged — the only way to SEE whether priority was
      // granted, skipped, or auto-passed. Dim so it never drowns real events.
      out.push({ text: `${pid} passes priority${phaseId ? ` (${pretty(phaseId)})` : ''}`, color: C.priority });
      break;
    case 'SUBMIT_CHOICE': {
      const answer = (p.answer ?? {}) as Record<string, unknown>;
      out.push({ text: describeChoice(view, String(pid), answer), color: C.choice });
      break;
    }
    case 'DEBUG_UNDO':
      out.push({ text: '— UNDO (debug) —', bold: true, color: C.debug });
      break;
    case 'TAKEBACK': {
      const undone = (p.action ?? {}) as { type?: string };
      out.push({ text: `— Takeback: rewound ${pretty(String(undone.type ?? 'action'))} —`, bold: true, color: C.debug });
      break;
    }
    case 'LOCAL_UNDO': { // consent-free legal undo (information-neutral action)
      const undone = (p.action ?? {}) as { type?: string };
      out.push({ text: `— Undo: ${pretty(String(undone.type ?? 'action'))} —`, bold: true, color: C.debug });
      break;
    }
    case 'DEBUG_STATE_EDIT':
      out.push({ text: '— state edited (debug) —', bold: true, color: C.debug });
      break;
    default:
      break;
  }

  for (const a of step.delta) {
    const ap = (a.payload ?? {}) as Record<string, unknown>;
    switch (a.type) {
      case 'MOVE_TO_NEXT_PHASE':
        if (typeof ap.phaseId === 'string') out.push({ text: `— ${pretty(ap.phaseId)} —`, color: C.phase });
        break;
      case 'START_TURN':
        out.push({ text: `— Turn ${(ap.turnNumber as number ?? 0) + 1}: ${a.playerId} —`, bold: true, color: C.turn });
        break;
      case 'ABILITY_TARGETED': {
        // A triggered ability's targets were just stamped (the aim pattern) —
        // without this line a smart-passed stack blip is the ONLY window on
        // who a trigger aimed at (batch 12: Dauntless Bodyguard).
        const src = nameFrom(view, ap, ['sourceId'], 'A triggered ability');
        const t = namedWhereList(view, ap.targets);
        if (t) out.push({ text: `${src} targets ${t}`, color: C.trigger });
        break;
      }
      case 'STACK_FIZZLED': {
        // A stack object fizzled (CR 608.2b — all targets illegal). Without
        // this line "the ability just vanished" (batch 10 E: Bristly Bill
        // aimed at his own shrouded self). Payload carries the human reason.
        const what = (ap.name as string | undefined) ?? nameFrom(view, ap, ['templateId', 'entityId'], 'A spell or ability');
        const reason = typeof ap.reason === 'string' ? ` — ${ap.reason}` : '';
        out.push({ text: `${what} fizzles${reason}`, bold: true, color: C.counter });
        break;
      }
      case 'SPELL_COUNTERED':
        out.push({
          text: `${nameFrom(view, ap, ['cardId', 'spellId', 'entityId', 'targetId'], 'A spell')} is countered`,
          bold: true, color: C.counter, ...keyFrom(view, ap, ['cardId', 'spellId', 'entityId', 'targetId']),
        });
        break;
      case 'PERMANENT_ENTERED':
        out.push({
          text: `${nameFrom(view, ap, ['entityId', 'cardId', 'permanentId'], 'A permanent')} enters the battlefield`,
          color: C.land, ...keyFrom(view, ap, ['entityId', 'cardId', 'permanentId']),
        });
        break;
      case 'CREATURE_DIED':
        out.push({
          text: `${nameFrom(view, ap, ['entityId', 'cardId', 'creatureId'], 'A creature')} dies`,
          color: C.death, ...keyFrom(view, ap, ['entityId', 'cardId', 'creatureId']),
        });
        break;
      case 'DISCARD_CARD':
      case 'DISCARD_AT_RANDOM':
        out.push({ text: `${a.playerId ?? '?'} discards ${nameFrom(view, ap, ['cardId', 'entityId'])}`, color: C.death });
        break;
      case 'LIBRARY_SEARCHED': {
        // Name the find when the viewer can see it (batch 8 A — the log is
        // the unified reveal surface; a bare "searches" hid landcycling etc.).
        const found = nameFrom(view, ap, ['cardId', 'foundId', 'entityId'], '');
        out.push({ text: found && found !== 'a card'
          ? `${a.playerId ?? '?'} searches their library — finds ${found}`
          : `${a.playerId ?? '?'} searches their library`, color: C.choice, ...keyFrom(view, ap, ['cardId', 'foundId', 'entityId']) });
        break;
      }
      case 'REVEAL_ENTITY': {
        // THE unified reveal surface (batch 8 A, user direction: logs — not
        // the reveal zone — carry reveals). One line per revealed card with
        // WHERE it sits; the viewer's delta only carries ids they may see.
        const ids = (ap.entityIds as string[] | undefined) ?? [];
        for (const id of ids) {
          const name = nameOr(view, id, '');
          if (!name) continue; // not visible to THIS viewer — nothing to say
          const where = whereIs(view, id);
          const to = ap.toPlayers as string[] | 'all' | undefined;
          const toTxt = to === 'all' || to === undefined ? '' : ` to ${(to as string[]).join(', ')}`;
          out.push({ text: `Revealed${toTxt}: ${name}${where ? ` (${where})` : ''}`, color: C.choice, ...keyFrom(view, { id }, ['id']) });
        }
        break;
      }
      case 'MODIFY_COUNTER': {
        // Life changes ALWAYS log (batch 8 A contract) — only the APPLIED
        // ll-marked twin counts (the life-loss chokepoint double-journals;
        // see engine patterns.md "Journal shape warning"). Gains have no twin.
        if (ap.counterId !== 'health') break;
        const pid = String(ap.playerId ?? a.playerId ?? '?');
        const v = typeof ap.value === 'number' ? ap.value : 0;
        if (ap.operation === 'add' && v < 0 && ap.ll === true) {
          out.push({ text: `${pid} loses ${-v} life`, color: C.life });
        } else if (ap.operation === 'add' && v > 0) {
          out.push({ text: `${pid} gains ${v} life`, color: C.life });
        }
        break;
      }
      case 'TRANSFORMED':
        out.push({ text: `${nameFrom(view, ap, ['entityId', 'cardId'], 'A permanent')} transforms`, color: C.resolve });
        break;
      case 'MONARCH_CHANGED':
        out.push({ text: `${a.playerId ?? nameFrom(view, ap, ['playerId'])} becomes the monarch`, color: C.turn });
        break;
      case 'MOVE_ENTITY':
        if (ap.fromField === 'stack' && (ap.toField === 'battlefield' || ap.toField === 'graveyard')) {
          out.push({ text: `${nameOr(view, ap.entityId, 'A spell')} resolves`, color: C.resolve });
        } else if (ap.fromField === 'deck' && ap.toField === 'hand') {
          out.push({ text: `${a.playerId ?? ap.toPlayerId} draws ${nameOr(view, ap.entityId)}`, color: C.draw });
        } else if (ap.toField === 'exile') {
          out.push({ text: `${nameOr(view, ap.entityId, 'A card')} is exiled`, color: C.exile });
        }
        // death is logged via CREATURE_DIED; battlefield→graveyard here would double it
        break;
      case 'DAMAGE_TARGET':
        out.push({ text: `${nameOr(view, ap.sourceId, 'A source')} deals ${ap.amount} to ${nameOr(view, ap.targetId, 'a target')}`, color: C.life });
        break;
      default:
        break;
    }
  }
  return out;
}
