/** Bespoke hooks for pyrokinesis — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { isCreatureNow } from '../../utils.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) => {
                if (targets.length < 1) return 'Requires at least one target creature.';
                if (new Set(targets).size !== targets.length) return 'Duplicate targets.';
                for (const t of targets) {
                    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                    if (!loc || loc.fieldName !== 'battlefield' || !isCreatureNow(state, loc.entity as MtgCardInstance)) {
                        return `'${t}' is not a creature on the battlefield.`;
                    }
                }
                return true;
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _c, _targets) => {
                const division = instance.counters?.division
                    ? JSON.parse(instance.counters.division as string) as Record<string, number> : {};
                return Object.entries(division).flatMap(([t, amount]) => {
                    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                    if (!loc || loc.fieldName !== 'battlefield') return [];
                    return [{ type: 'DAMAGE_TARGET', payload: { targetId: t, amount, sourceId: instance.id } } as GameAction];
                });
            };
