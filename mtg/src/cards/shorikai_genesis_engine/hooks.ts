/** Bespoke hooks for shorikai_genesis_engine — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { mintCreatureTokens, postChoice, registerModifier } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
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
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                crewed: { untilEndOfTurn: true, modifyTypes: (types) => types.includes('creature') ? types : [...types, 'creature'] },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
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
            };
