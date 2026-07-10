import { findEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { mintCreatureTokens, postChoice, registerModifier } from '../../utils.js';

export const shorikai_genesis_engine = {
            id: 'shorikai_genesis_engine', name: 'Shorikai, Genesis Engine', types: ['artifact'], manaCost: '2WU',
            text: '{1}, {T}: Draw two cards, then discard a card. Create a 1/1 colorless Pilot creature token with "This token crews Vehicles as though its power were 2 greater." Crew 8',
            supertypes: ['Legendary'], subtypes: ['Vehicle'], power: 8, toughness: 8,
            abilities: {
                engine: {
                    name: 'Shorikai: draw two, discard one, make a Pilot', manaCost: '1', tapCost: true,
                    resolveEffect: (state, instance, controllerId, _targets) => [
                        { type: 'DRAW_CARD', payload: { playerId: controllerId, count: 2 } },
                        ...mintCreatureTokens(state, 'pilot_token', controllerId, 1),
                        ...postChoice(state, choiceTemplateId('shorikai_genesis_engine', 'stash'), controllerId, {}, instance.id),
                    ],
                },
                crew: {
                    name: 'Crew 8', costComponents: { tapCreatures: { totalPower: 8 } },
                    resolveEffect: (state, instance, _c, _targets) => {
                        const source = instance.counters!.source as string;
                        return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName === 'battlefield'
                            ? registerModifier(state, { key: 'crewed', sourceTemplateId: 'shorikai_genesis_engine', sourceInstanceId: source, targetId: source })
                            : [];
                    },
                },
            },
            modifiers: {
                crewed: { untilEndOfTurn: true, modifyTypes: (types) => types.includes('creature') ? types : [...types, 'creature'] },
            },
            choices: {
                stash: {
                    name: 'Shorikai: discard a card',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { discard?: unknown })?.discard;
                        if ((state.fields.hand[chooserId] || []).length === 0) return t === null || t === undefined ? true : 'Hand is empty.';
                        return typeof t === 'string' && (state.fields.hand[chooserId] || []).some(c => c.id === t)
                            ? true : 'Answer must be { discard: <hand card id> }.';
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) => {
                        const t = (answer as { discard?: string | null }).discard;
                        return t ? [{ type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: t } } as GameAction] : [];
                    },
                },
            },
        } satisfies MtgCardDef;
