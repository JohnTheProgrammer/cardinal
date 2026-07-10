// ─── GA greedy bot: an OFFER-DRIVEN BotDriver ────────────────────────────────
// Unlike the HS/MTG bots (hand-written policies over rules helpers), this one
// picks greedily from the engine's own availableActions — the enumerate hooks
// make the legal-move list the policy surface. Host-side over full truth,
// like every BotDriver; lives client-side so the engine repo stays untouched
// while the user works there (move it to src/simulation/ later if goldens
// ever want it).
//
// Policy, in priority order on its own turn:
//   answer choices (first enumerated answer — decline arms come first, so
//   this is deadlock-safe) → MATERIALIZE → DECLARE_ATTACK → ACTIVATE →
//   ACTIVATE_REGALIA → pass. Off-turn: answer choices, else pass everything.

import { availableActions } from '@cardinal/engine/engine/index.js';
import type { GameAction, GameState } from '@cardinal/engine/engine/types.js';
import {
  grandArchiveDsl,
  type GACounters, type GAFields, type GACardDef, type GAEntityDef,
} from '@cardinal/engine/dsls/grand-archive/index.js';

type GAState = GameState<GACounters, GAFields, GACardDef, GAEntityDef>;

const ON_TURN_ORDER = ['SUBMIT_CHOICE', 'MATERIALIZE', 'DECLARE_ATTACK', 'ACTIVATE', 'ACTIVATE_REGALIA', 'EXCHANGE_PRIORITY'];
const OFF_TURN_ORDER = ['SUBMIT_CHOICE', 'EXCHANGE_PRIORITY'];

export function gaGreedyBot(state: GAState, playerId: string): GameAction | null {
  const offers = availableActions(grandArchiveDsl, state, playerId);
  if (offers.length === 0) return null;
  const order = state.turnState.activePlayerId === playerId ? ON_TURN_ORDER : OFF_TURN_ORDER;
  for (const type of order) {
    const found = offers.find(a => a.type === type);
    if (found) return found;
  }
  // an offer type outside the policy list (future actions): take it rather
  // than deadlock — the guard already blessed it
  return offers[0] ?? null;
}
