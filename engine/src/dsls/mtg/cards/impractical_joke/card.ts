import { findEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes, isCreatureNow } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const impractical_joke = {
            id: 'impractical_joke', name: 'Impractical Joke', types: ['sorcery'], manaCost: 'R',
            // "Damage can't be prevented this turn" opens the damage-prevention-off
            // window (damage_prevention_off_turn), which the damage path honors
            // against in-pool protection; the 3-damage half follows.
            text: 'Damage can\'t be prevented this turn. Impractical Joke deals 3 damage to up to one target creature or planeswalker.',
            validateTargets: (state, targets) => {
                if (targets.length === 0) return true; // "up to one"
                if (targets.length !== 1) return 'Target up to one creature or planeswalker.';
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                if (!loc || loc.fieldName !== 'battlefield') return 'Target a creature or planeswalker.';
                return isCreatureNow(state, loc.entity as MtgCardInstance) || currentTypes(state, loc.entity as MtgCardInstance).includes('planeswalker')
                    ? true : 'Target a creature or planeswalker.';
            },
            resolveEffect: (state, instance, _c, targets) => [
                // The prevention-off window applies even with no target chosen.
                modifyCounter({ counterId: 'damage_prevention_off_turn', operation: 'set', value: state.turnState.turnNumber }),
                ...(targets[0] ? [{ type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 3, sourceId: instance.id } }] as GameAction[] : []),
            ],
        } satisfies MtgCardDef;
