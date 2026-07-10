import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { destroyPermanent, manaValue, targetCreature } from '../../utils.js';

export const fatal_push = {
            id: 'fatal_push', name: 'Fatal Push', types: ['instant'], manaCost: 'B',
            text: 'Destroy target creature if it has mana value 2 or less. Revolt — Destroy that creature if it has mana value 4 or less instead if a permanent left the battlefield under your control this turn.',
            validateTargets: targetCreature('a creature on the battlefield'),
            resolveEffect: (state, instance, controllerId, targets) => {
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                if (!loc || loc.fieldName !== 'battlefield') return [];
                // Revolt is checked as the spell RESOLVES (intervening
                // permanents leaving count — the LEFT_BATTLEFIELD counter).
                const revolt = (state.counters.permanents_left_this_turn[controllerId] ?? 0) > 0;
                const mv = manaValue(getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance));
                return mv <= (revolt ? 4 : 2) ? destroyPermanent(state, targets[0]!) : [];
            },
        } satisfies MtgCardDef;
