import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintAbilityOnStack, postChoice, stampGrantedCast } from '../../utils.js';

/** Malcolm, Alluring Scoundrel — combat-damage chorus counters +
         *  loot; at four counters the discarded card gets a free same-turn
         *  granted cast FROM THE GRAVEYARD. Stacked (a combat-damage draw). */
export const malcolm_alluring_scoundrel = {
            id: 'malcolm_alluring_scoundrel', name: 'Malcolm, Alluring Scoundrel', types: ['creature'], manaCost: '1U',
            text: 'Flash\nFlying\nWhenever Malcolm deals combat damage to a player, put a chorus counter on it. Draw a card, then discard a card. If there are four or more chorus counters on Malcolm, you may cast the discarded card without paying its mana cost.',
            supertypes: ['Legendary'], subtypes: ['Siren', 'Pirate'], power: 2, toughness: 1, flying: true,
            validateCast: () => true, // Flash
            triggers: {
                serenade: {
                    on: 'DAMAGE_DEALT',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (action.payload?.sourceId !== self.id || action.payload?.combat !== true) return [];
                        if (!state.players.includes(action.payload?.targetId as string)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('malcolm_alluring_scoundrel', 'verse'), self.id, controller, [], index);
                    },
                },
            },
            abilities: {
                verse: {
                    activated: false,
                    resolveEffect: (state, instance, controllerId) => {
                        const src = instance.counters?.source as string;
                        const controller = (instance.counters?.controller as string | undefined) ?? controllerId;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, src);
                        return [
                            ...(loc && loc.fieldName === 'battlefield'
                                ? [modifyEntityCounter({ entityId: src, counterKey: 'chorus', operation: 'add', value: 1 })] : []),
                            { type: 'DRAW_CARD', payload: { playerId: controller } },
                            ...postChoice(state, choiceTemplateId('malcolm_alluring_scoundrel', 'toss'), controller, { malcolm: src }, instance.id),
                        ];
                    },
                },
            },
            choices: {
                toss: {
                    name: 'Malcolm: discard a card (free cast at four chorus counters)',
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
                        const malcolm = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, choice.counters!.malcolm as string);
                        // The counter just added lands before this resolution —
                        // read the live total.
                        const chorus = ((malcolm?.entity as MtgCardInstance | undefined)?.counters?.chorus as number | undefined) ?? 0;
                        return [
                            { type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: t } },
                            ...(chorus >= 4 ? stampGrantedCast(t, '0', state.turnState.turnNumber) : []),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
