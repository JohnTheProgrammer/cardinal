import { findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintAbilityOnStack, postChoice } from '../../utils.js';

/** Ledger Shredder — connive on ANY player's second spell each turn
         *  (spells_cast_this_turn is exact and post-increment at collect
         *  time); the connive is a stacked draw→discard→conditional-counter. */
export const ledger_shredder = {
            id: 'ledger_shredder', name: 'Ledger Shredder', types: ['creature'], manaCost: '1U',
            text: "Flying\nWhenever a player casts their second spell each turn, this creature connives. (Draw a card, then discard a card. If you discarded a nonland card, put a +1/+1 counter on this creature.)",
            subtypes: ['Bird', 'Advisor'], power: 1, toughness: 3, flying: true,
            triggers: {
                audit: {
                    on: 'SPELL_CAST',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const caster = action.playerId as string;
                        if ((state.counters.spells_cast_this_turn[caster] ?? 0) !== 2) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('ledger_shredder', 'connive'), self.id, controller, [], index);
                    },
                },
            },
            abilities: {
                connive: {
                    activated: false,
                    resolveEffect: (state, instance, controllerId) => {
                        const controller = (instance.counters?.controller as string | undefined) ?? controllerId;
                        return [
                            { type: 'DRAW_CARD', payload: { playerId: controller } },
                            ...postChoice(state, choiceTemplateId('ledger_shredder', 'shred'), controller, { shredder: instance.counters?.source as string }, instance.id),
                        ];
                    },
                },
            },
            choices: {
                shred: {
                    name: 'Connive: discard a card (+1/+1 counter if nonland)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (t === null || t === undefined) {
                            return (state.fields.hand[chooserId] || []).length === 0 ? true : 'You must discard a card.';
                        }
                        if (typeof t !== 'string') return 'Answer must be { card: <hand card id> }.';
                        return (state.fields.hand[chooserId] || []).some(c => c.id === t) ? true : `'${t}' is not in your hand.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const t = (answer as { card?: string | null }).card;
                        if (!t) return [];
                        const card = (state.fields.hand[chooserId] || []).find(c => c.id === t);
                        if (!card) return [];
                        const nonland = !getCardBehavior(getMtgDsl(), card).types.includes('land');
                        const shredder = choice.counters!.shredder as string;
                        const there = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, shredder)?.fieldName === 'battlefield';
                        return [
                            { type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: t } },
                            ...(nonland && there ? [modifyEntityCounter({ entityId: shredder, counterKey: 'plus1', operation: 'add', value: 1 })] : []),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
