import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId, isPermanent } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const night_nurse_healer_of_heroes = {
            id: 'night_nurse_healer_of_heroes', name: 'Night Nurse, Healer of Heroes', types: ['creature'], manaCost: '1W',
            text: 'Flash. Lifelink. When Night Nurse enters, choose target permanent card in your graveyard that was put there from anywhere this turn. Return it to your hand.',
            supertypes: ['Legendary'], subtypes: ['Human', 'Doctor', 'Hero'], power: 2, toughness: 1, lifelink: true,
            validateCast: () => true, // Flash
            triggers: {
                triage: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const any = (state.fields.graveyard[controller] || []).some(c =>
                            isPermanent(getCardBehavior(getMtgDsl(), c)) && c.counters?.diedOnTurn === state.turnState.turnNumber);
                        if (!any) return [];
                        return postChoice(state, choiceTemplateId('night_nurse_healer_of_heroes', 'heal'), controller, {}, index);
                    },
                },
            },
            choices: {
                heal: {
                    name: 'Night Nurse: return which permanent card that died this turn?',
                    // Authored enumeration (batch-5 pool sweep, task #6): the
                    // answer key is not soup-brewable — the choice was latent-
                    // unanswerable at the seat until enumerated here.
                    enumerateAnswers: (state, _choice, chooserId) =>
                        (state.fields.graveyard[chooserId] || [])
                            .filter(c => c.counters?.diedOnTurn === state.turnState.turnNumber)
                            .map(c => ({ target: c.id })),
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <graveyard card id> }.';
                        const card = (state.fields.graveyard[chooserId] || []).find(c => c.id === t);
                        if (!card) return `'${t}' is not in your graveyard.`;
                        if (!isPermanent(getCardBehavior(getMtgDsl(), card))) return `'${card.name}' is not a permanent card.`;
                        return card.counters?.diedOnTurn === state.turnState.turnNumber ? true : `'${card.name}' did not go there this turn.`;
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => [
                        moveEntity({ entityId: (answer as { target: string }).target, toField: 'hand', toPlayerId: chooserId }),
                    ],
                },
            },
        } satisfies MtgCardDef;
