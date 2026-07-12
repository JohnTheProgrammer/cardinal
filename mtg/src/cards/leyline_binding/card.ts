import { findEntity } from '@cardinal/engine/engine/index.js';
import { GameState } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentSubtypes, currentTypes } from '../../utils.js';
import { jailAbility, jailPickChoice, jailerEntryTrigger, jailerReleaseTrigger } from '../shared/builders.js';

// "target nonland permanent an opponent controls" — ONE filter shared by the
// entry trigger (whether to post) and the pick choice (submit-time validation),
// so an illegal answer is rejected even when a legal target exists elsewhere.
const legalBindTarget = (state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, controller: string, t: string): boolean => {
    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
    return !!loc && loc.fieldName === 'battlefield' && loc.playerId !== controller
        && !currentTypes(state, loc.entity as MtgCardInstance).includes('land');
};

export const leyline_binding = {
            id: 'leyline_binding', name: 'Leyline Binding', types: ['enchantment'], manaCost: '5W',
            text: 'Flash. Domain — This spell costs {1} less to cast for each basic land type among lands you control. When this enchantment enters, exile target nonland permanent an opponent controls until this enchantment leaves the battlefield.',
            validateCast: () => true, // Flash
            reduceCost: (state, _card, casterId) => {
                const basics = new Set<string>();
                for (const perm of state.fields.battlefield[casterId] || []) {
                    if (!currentTypes(state, perm).includes('land')) continue;
                    for (const t of ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest']) {
                        if (currentSubtypes(state, perm).includes(t)) basics.add(t);
                    }
                }
                return basics.size;
            },
            triggers: {
                bind: jailerEntryTrigger('leyline_binding', 'bind_pick', legalBindTarget),
                release: jailerReleaseTrigger('leyline_binding'),
            },
            abilities: { bind: jailAbility('leyline_binding') },
            choices: { bind_pick: jailPickChoice('leyline_binding', "a nonland permanent an opponent controls", legalBindTarget) },
        } satisfies MtgCardDef;
