/** Bespoke hooks for legend_rule — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, primaryType } from '../../types.js';

            // Authored enumeration (batch-5 pool sweep): although 'keep' IS a
            // soup key, the soup sprays every visible id — authored answers are
            // exactly the same-named copies (the real decision space).
export const enumerateAnswers: NonNullable<MtgCardDef['enumerateAnswers']> = (state, choice, chooserId) =>
                (state.fields.battlefield[chooserId] || [])
                    .filter(c => c.name === (choice.counters?.name as string))
                    .map(c => ({ keep: c.id }));

export const validateAnswer: NonNullable<MtgCardDef['validateAnswer']> = (state, choice, answer, chooserId) => {
                const keep = (answer as { keep?: unknown })?.keep;
                if (typeof keep !== 'string') return 'Answer must be { keep: <permanent id> }.';
                const name = choice.counters!.name as string;
                const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === keep);
                return perm && perm.name === name ? true : `'${keep}' is not one of your '${name}' copies.`;
            };

export const resolveChoice: NonNullable<MtgCardDef['resolveChoice']> = (state, choice, answer, chooserId) => {
                const name = choice.counters!.name as string;
                const keep = (answer as { keep: string }).keep;
                return (state.fields.battlefield[chooserId] || [])
                    .filter(c => c.name === name && c.id !== keep
                        && (getCardBehavior(getMtgDsl(), c).supertypes ?? []).includes('Legendary'))
                    .map(c => ({ type: 'CREATURE_DIED', payload: {
                        entityId: c.id, toZone: 'graveyard', controllerId: chooserId,
                        permanentType: primaryType(getCardBehavior(getMtgDsl(), c)),
                    } }) as GameAction);
            };
