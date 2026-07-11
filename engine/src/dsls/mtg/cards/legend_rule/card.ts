import { getCardBehavior } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, primaryType } from '../../types.js';

/**
         * The legend rule's keep choice (CR 704.5j): the controller of two or
         * more same-named legendary permanents picks the survivor; the rest
         * die to the SBA sweep. Any duplicate is a legal answer (totality).
         */
export const legend_rule = {
            id: 'legend_rule', name: 'Legend rule: choose which copy to keep', types: ['choice'],
            // Authored enumeration (batch-5 pool sweep): although 'keep' IS a
            // soup key, the soup sprays every visible id — authored answers are
            // exactly the same-named copies (the real decision space).
            enumerateAnswers: (state, choice, chooserId) =>
                (state.fields.battlefield[chooserId] || [])
                    .filter(c => c.name === (choice.counters?.name as string))
                    .map(c => ({ keep: c.id })),
            validateAnswer: (state, choice, answer, chooserId) => {
                const keep = (answer as { keep?: unknown })?.keep;
                if (typeof keep !== 'string') return 'Answer must be { keep: <permanent id> }.';
                const name = choice.counters!.name as string;
                const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === keep);
                return perm && perm.name === name ? true : `'${keep}' is not one of your '${name}' copies.`;
            },
            resolveChoice: (state, choice, answer, chooserId) => {
                const name = choice.counters!.name as string;
                const keep = (answer as { keep: string }).keep;
                return (state.fields.battlefield[chooserId] || [])
                    .filter(c => c.name === name && c.id !== keep
                        && (getCardBehavior(getMtgDsl(), c).supertypes ?? []).includes('Legendary'))
                    .map(c => ({ type: 'CREATURE_DIED', payload: {
                        entityId: c.id, toZone: 'graveyard', controllerId: chooserId,
                        permanentType: primaryType(getCardBehavior(getMtgDsl(), c)),
                    } }) as GameAction);
            },
        } satisfies MtgCardDef;
