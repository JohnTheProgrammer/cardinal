/** Bespoke hooks for together_as_one — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { gainLife } from '../../utils.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) => {
                if (targets.length !== 2) return 'Requires two targets: a player, then any target.';
                if (!state.players.includes(targets[0]!)) return 'First target must be a player.';
                if (state.players.includes(targets[1]!)) return true;
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[1]!);
                if (loc && loc.fieldName === 'battlefield') {
                    const b = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
                    if (b.types.includes('creature') || b.types.includes('planeswalker')) return true;
                }
                return 'Second target must be any target (creature, planeswalker, or player).';
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, targets) => {
                const x = (instance.counters?.colorsSpent as number | undefined) ?? 0;
                if (x <= 0) return [];
                return [
                    { type: 'DRAW_CARD', payload: { playerId: targets[0]!, count: x } },
                    { type: 'DAMAGE_TARGET', payload: { targetId: targets[1]!, amount: x, sourceId: instance.id } },
                    ...gainLife(state, controllerId, x),
                ];
            };
