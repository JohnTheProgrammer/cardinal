import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { moveEntity } from '../../writes.js';

/** The madness window — one shared choice for every madness card:
         *  the replaced discard exiled it (grant + castWindow stamped by the
         *  replacement); the ANSWER is the full cast announcement, executed
         *  as the window resolves (CR 702.35a — THE CAST-WINDOW PATTERN), or
         *  a decline that drops it to the graveyard. */
export const madness_window = {
            id: 'madness_window', name: 'Madness: cast it now, or put it into your graveyard?', types: ['choice'],
            validateAnswer: (state, choice, answer, chooserId) => {
                const a = answer as { cast?: Record<string, unknown> | null };
                if (a.cast === null || a.cast === undefined) return true; // decline (totality)
                if (typeof a.cast !== 'object' || Array.isArray(a.cast)) {
                    return 'Answer must be { cast: <full CAST_SPELL payload> } or { cast: null }.';
                }
                const cardId = choice.counters!.card as string;
                if (a.cast.cardId !== cardId) return `cast.cardId must be '${cardId}'.`;
                if (a.cast.method !== 'madness') return "cast.method must be 'madness'.";
                // Pre-flight through THE cast guard itself (window mode skips
                // freeze/priority/timing; zone/prohibition/cost/target checks
                // all apply) — one authority, no duplicated validation.
                const guard = getMtgDsl().gameActions!.CAST_SPELL!.guard!;
                return guard(state, { type: 'CAST_SPELL', playerId: chooserId, payload: { ...a.cast, window: true } }, { origin: 'internal' });
            },
            resolveChoice: (state, choice, answer, chooserId) => {
                const cardId = choice.counters!.card as string;
                const card = (state.fields.exile[chooserId] || []).find(c => c.id === cardId);
                if (!card) return [];
                const a = answer as { cast?: Record<string, unknown> | null };
                if (a.cast) {
                    return [{ type: 'CAST_SPELL', playerId: chooserId, payload: { ...a.cast, window: true } } as GameAction];
                }
                return [moveEntity({ entityId: cardId, toField: 'graveyard', toPlayerId: (card.owner as string | undefined) ?? chooserId })];
            },
        } satisfies MtgCardDef;
