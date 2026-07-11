import { addModifier, findEntity } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { becomeCopyOf, currentTypes, expireSourceNotOnBattlefield, isCreatureNow, postChoice } from '../../utils.js';

export const phyrexian_metamorph = {
            id: 'phyrexian_metamorph', name: 'Phyrexian Metamorph', types: ['artifact', 'creature'], manaCost: '3u',
            text: "({U/P} can be paid with either {U} or 2 life.) You may have this creature enter as a copy of any artifact or creature on the battlefield, except it's an artifact in addition to its other types.",
            subtypes: ['Phyrexian', 'Shapeshifter'], power: 0, toughness: 0,
            asEntersDecision: true, // SBA-exempt until the mirror resolves (see types.ts)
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
                    // Same class as Phantasmal Image (dogfood batch 3 audit —
                    // "fix ALL enter-as-copy cards"): authored answers so the
                    // soup can't masquerade, and a strict validator.
                    enumerateAnswers: (state, choice, _chooserId) => {
                        const shell = choice.counters?.shell;
                        const out: unknown[] = [{ target: null }];
                        for (const pid of state.players) {
                            for (const c of state.fields.battlefield[pid] || []) {
                                if (c.id === shell) continue;
                                if (isCreatureNow(state, c) || currentTypes(state, c).includes('artifact')) out.push({ target: c.id });
                            }
                        }
                        return out;
                    },
                    validateAnswer: (state, choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (t === null) return true; // the one explicit decline arm
                        if (t === undefined) return 'Answer must be { target: <artifact or creature id> } or { target: null }.';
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
                        // Every arm stamps asEntersResolved (re-arms the SBA; a
                        // declined 0/0 then dies normally). AFTER the copy —
                        // becomeCopyOf rewrites counters wholesale.
                        const resolved = { type: 'MODIFY_ENTITY_COUNTER' as const, payload: { entityId: shell, counterKey: 'asEntersResolved', operation: 'set' as const, value: true } };
                        if (!t) return [resolved];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc) return [resolved];
                        const { base: seq, bump } = mintFromSeq(state);
                        return [
                            ...becomeCopyOf(state, shell, loc.entity as MtgCardInstance, chooserId),
                            resolved,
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
