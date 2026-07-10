import { findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice } from '../../utils.js';

export const snapcaster_mage = {
            id: 'snapcaster_mage', name: 'Snapcaster Mage', types: ['creature'], manaCost: '1U',
            text: 'Flash. When this creature enters, target instant or sorcery card in your graveyard gains flashback until end of turn. The flashback cost is equal to its mana cost.',
            subtypes: ['Human', 'Wizard'], power: 2, toughness: 1,
            validateCast: () => true, // Flash
            triggers: {
                snap: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        if (!(state.fields.graveyard[controller] || []).some(c => {
                            const b = getCardBehavior(getMtgDsl(), c);
                            return b.types.includes('instant') || b.types.includes('sorcery');
                        })) return []; // no legal target — trigger fizzles quietly
                        return postChoice(state, choiceTemplateId('snapcaster_mage', 'grant'), controller, {}, index);
                    },
                },
            },
            choices: {
                grant: {
                    name: 'Snapcaster Mage: grant flashback (= mana cost) to an instant or sorcery in your graveyard',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <graveyard card id> }.';
                        const card = (state.fields.graveyard[chooserId] || []).find(c => c.id === t);
                        if (!card) return `'${t}' is not in your graveyard.`;
                        const b = getCardBehavior(getMtgDsl(), card);
                        if (!b.types.includes('instant') && !b.types.includes('sorcery')) {
                            return `'${card.name}' is not an instant or sorcery.`;
                        }
                        return true;
                    },
                    // The grant is COUNTERS on the card (the impulse pattern
                    // generalized): method 'granted', cost = its mana cost,
                    // flashback destination, this turn only.
                    resolveChoice: (state, _choice, answer, _chooserId) => {
                        const t = (answer as { target: string }).target;
                        const card = state.players.flatMap(p => state.fields.graveyard[p] || []).find(c => c.id === t)!;
                        return [
                            modifyEntityCounter({ entityId: t, counterKey: 'grantedCastCost', operation: 'set', value: getCardBehavior(getMtgDsl(), card).manaCost ?? '' }),
                            modifyEntityCounter({ entityId: t, counterKey: 'grantedCastDestination', operation: 'set', value: 'exile' }),
                            modifyEntityCounter({ entityId: t, counterKey: 'grantedCastTurn', operation: 'set', value: state.turnState.turnNumber }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
