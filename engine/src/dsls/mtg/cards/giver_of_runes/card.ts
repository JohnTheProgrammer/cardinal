import { addEffect, findEntity } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { isCreatureNow, postChoice } from '../../utils.js';

export const giver_of_runes = {
            id: 'giver_of_runes', name: 'Giver of Runes', types: ['creature'], manaCost: 'W',
            text: '{T}: Another target creature you control gains protection from colorless or from the color of your choice until end of turn.',
            subtypes: ['Kor', 'Cleric'], power: 1, toughness: 2,
            abilities: {
                shield: {
                    name: 'Giver of Runes: protection until end of turn', tapCost: true,
                    validateTargets: (state, targets, casterId, self) => {
                        const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                        if (!loc || loc.fieldName !== 'battlefield' || loc.playerId !== casterId
                            || !isCreatureNow(state, loc.entity as MtgCardInstance)) return 'Target another creature you control.';
                        return targets[0] === self?.sourceId ? 'Another target creature.' : true;
                    },
                    resolveEffect: (state, instance, controllerId, targets) =>
                        postChoice(state, choiceTemplateId('giver_of_runes', 'hue'), controllerId, { ward: targets[0]!, allowColorless: true }, instance.id),
                },
            },
            choices: {
                hue: {
                    name: 'Protection from which color (or colorless)?',
                    validateAnswer: (_s, choice, answer) => {
                        const c = (answer as { color?: unknown })?.color;
                        const legal = choice.counters?.allowColorless === true ? 'WUBRGC' : 'WUBRG';
                        return typeof c === 'string' && legal.includes(c) ? true : `Answer must be { color: one of ${legal} }.`;
                    },
                    resolveChoice: (state, choice, answer) => {
                        const t = choice.counters!.ward as string;
                        if (!findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t)) return [];
                        const { base: seq, bump } = mintFromSeq(state);
                        return [bump, addEffect({ effect: {
                            instanceId: `protection_${t}_${seq}`,
                            sourceInstanceId: t, sourceTemplateId: 'giver_of_runes',
                            kind: 'permission', key: 'protection_from', order: 0, targetId: t,
                            counters: { color: (answer as { color: string }).color, untilEndOfTurn: true },
                        } })];
                    },
                },
            },
        } satisfies MtgCardDef;
