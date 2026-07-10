import { addModifier, findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, gainLife, isCreatureNow, postChoice } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const guide_of_souls = {
            id: 'guide_of_souls', name: 'Guide of Souls', types: ['creature'], manaCost: 'W',
            text: 'Whenever another creature you control enters, you gain 1 life and get {E}. Whenever you attack, you may pay {E}{E}{E}. When you do, put two +1/+1 counters and a flying counter on target attacking creature. It becomes an Angel in addition to its other types.',
            subtypes: ['Human', 'Cleric'], power: 1, toughness: 2,
            triggers: {
                usher: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const enteredId = action.payload?.entityId as string | undefined;
                        if (!enteredId || enteredId === self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const entered = (state.fields.battlefield[controller] || []).find(c => c.id === enteredId);
                        if (!entered || !isCreatureNow(state, entered)) return [];
                        return [
                            ...gainLife(state, controller, 1),
                            modifyCounter({ counterId: 'energy', playerId: controller, operation: 'add', value: 1 }),
                        ];
                    },
                },
                ascension: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        if ((state.counters.energy[controller] ?? 0) < 3) return [];
                        return postChoice(state, choiceTemplateId('guide_of_souls', 'anoint'), controller, {}, index);
                    },
                },
            },
            choices: {
                anoint: {
                    name: 'Guide of Souls: pay {E}{E}{E} to anoint an attacking creature? (or decline)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (t === null || t === undefined) return true;
                        if (typeof t !== 'string') return 'Answer must be { target } or { target: null }.';
                        if ((state.counters.energy[chooserId] ?? 0) < 3) return 'Not enough energy.';
                        const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === t);
                        return perm && perm.counters?.attacking === true ? true : `'${t}' is not attacking.`;
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const t = (answer as { target?: string | null }).target;
                        if (!t) return [];
                        const { base: seq, bump } = mintFromSeq(state);
                        return [
                            modifyCounter({ counterId: 'energy', playerId: chooserId, operation: 'add', value: -3 }),
                            modifyEntityCounter({ entityId: t, counterKey: 'plus1', operation: 'add', value: 2 }),
                            bump,
                            // The flying counter + Angel-hood: a PERMANENT row.
                            addModifier({ modifier: {
                                instanceId: `anointed_${t}_${seq}`,
                                sourceInstanceId: t, sourceTemplateId: 'guide_of_souls',
                                modifierKey: 'anointed', layer: 0, targetId: t,
                                counters: { grantSeq: seq },
                            } }),
                        ];
                    },
                },
            },
            modifiers: {
                anointed: {
                    grantKeywords: ['flying'],
                    modifySubtypes: (subs: string[]) => subs.includes('Angel') ? subs : [...subs, 'Angel'],
                },
            },
        } satisfies MtgCardDef;
