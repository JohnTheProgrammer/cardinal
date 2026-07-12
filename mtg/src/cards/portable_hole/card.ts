import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameState } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes, manaValue } from '../../utils.js';
import { jailAbility, jailPickChoice, jailerEntryTrigger, jailerReleaseTrigger } from '../shared/builders.js';

/** The one legality rule, shared by the entry trigger's satisfiability scan
 *  and the pick choice's SUBMIT-time revalidation (CR: an illegal answer must
 *  be rejected even when a legal target exists elsewhere). */
const legalHoleTarget = (state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, controller: string, t: string): boolean => {
    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
    return !!loc && loc.fieldName === 'battlefield' && loc.playerId !== controller
        && !currentTypes(state, loc.entity as MtgCardInstance).includes('land')
        && manaValue(getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance)) <= 2;
};

export const portable_hole = {
            id: 'portable_hole', name: 'Portable Hole', types: ['artifact'], manaCost: 'W',
            text: 'When this artifact enters, exile target nonland permanent an opponent controls with mana value 2 or less until this artifact leaves the battlefield.',
            triggers: {
                bind: jailerEntryTrigger('portable_hole', 'bind_pick', legalHoleTarget),
                release: jailerReleaseTrigger('portable_hole'),
            },
            abilities: { bind: jailAbility('portable_hole') },
            choices: { bind_pick: jailPickChoice('portable_hole', 'a nonland permanent an opponent controls with mana value 2 or less', legalHoleTarget) },
        } satisfies MtgCardDef;
