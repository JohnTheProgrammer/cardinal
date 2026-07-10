import { addModifier, findEntity } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { becomeCopyOf, currentTypes, expireSourceNotOnBattlefield, isCreatureNow, postChoice } from '../../utils.js';

export const phyrexian_metamorph = {
            id: 'phyrexian_metamorph', name: 'Phyrexian Metamorph', types: ['artifact', 'creature'], manaCost: '3u',
            text: "({U/P} can be paid with either {U} or 2 life.) You may have this creature enter as a copy of any artifact or creature on the battlefield, except it's an artifact in addition to its other types.",
            subtypes: ['Phyrexian', 'Shapeshifter'], power: 0, toughness: 0,
            triggers: {
                enter_copy: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postChoice(state, choiceTemplateId('phyrexian_metamorph', 'mirror'), controller, { shell: self.id }, index);
                    },
                },
            },
            modifiers: {
                artifact_too: {
                    modifyTypes: (types) => types.includes('artifact') ? types : [...types, 'artifact'],
                },
            },
            choices: {
                mirror: {
                    name: 'Phyrexian Metamorph: enter as a copy of which artifact or creature? (or stay a 0/0)',
                    validateAnswer: (state, choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (t === null || t === undefined) return true;
                        if (typeof t !== 'string') return 'Answer must be { target: <artifact or creature id> } or { target: null }.';
                        if (t === choice.counters?.shell) return 'A clone cannot copy itself.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return `'${t}' is not on the battlefield.`;
                        const inst = loc.entity as MtgCardInstance;
                        return isCreatureNow(state, inst) || currentTypes(state, inst).includes('artifact')
                            ? true : `'${inst.name}' is not an artifact or creature.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const t = (answer as { target?: string | null }).target;
                        const shell = choice.counters!.shell as string;
                        if (!t) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc) return [];
                        const { base: seq, bump } = mintFromSeq(state);
                        return [
                            ...becomeCopyOf(state, shell, loc.entity as MtgCardInstance, chooserId),
                            bump,
                            addModifier({ modifier: {
                                instanceId: `metal_${shell}_${seq}`,
                                sourceInstanceId: shell, sourceTemplateId: 'phyrexian_metamorph',
                                modifierKey: 'artifact_too', layer: 0, targetId: shell,
                            } }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
