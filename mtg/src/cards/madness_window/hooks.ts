/** Bespoke hooks for madness_window — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { moveEntity } from '../../writes.js';

export const validateAnswer: NonNullable<MtgCardDef['validateAnswer']> = (state, choice, answer, chooserId) => {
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
            };

export const resolveChoice: NonNullable<MtgCardDef['resolveChoice']> = (state, choice, answer, chooserId) => {
                const cardId = choice.counters!.card as string;
                const card = (state.fields.exile[chooserId] || []).find(c => c.id === cardId);
                if (!card) return [];
                const a = answer as { cast?: Record<string, unknown> | null };
                if (a.cast) {
                    return [{ type: 'CAST_SPELL', playerId: chooserId, payload: { ...a.cast, window: true } } as GameAction];
                }
                return [moveEntity({ entityId: cardId, toField: 'graveyard', toPlayerId: (card.owner as string | undefined) ?? chooserId })];
            };
