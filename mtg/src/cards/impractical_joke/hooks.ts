/** Bespoke hooks for impractical_joke — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes, isCreatureNow } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) => {
                if (targets.length === 0) return true; // "up to one"
                if (targets.length !== 1) return 'Target up to one creature or planeswalker.';
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                if (!loc || loc.fieldName !== 'battlefield') return 'Target a creature or planeswalker.';
                return isCreatureNow(state, loc.entity as MtgCardInstance) || currentTypes(state, loc.entity as MtgCardInstance).includes('planeswalker')
                    ? true : 'Target a creature or planeswalker.';
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _c, targets) => [
                // The prevention-off window applies even with no target chosen.
                modifyCounter({ counterId: 'damage_prevention_off_turn', operation: 'set', value: state.turnState.turnNumber }),
                ...(targets[0] ? [{ type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 3, sourceId: instance.id } }] as GameAction[] : []),
            ];
