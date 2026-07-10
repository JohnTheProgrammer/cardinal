import { addModifier, addTrigger, findEntity } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { becameTargeted, becomeCopyOf, expireSourceNotOnBattlefield, isCreatureNow, postChoice } from '../../utils.js';

export const phantasmal_image = {
            id: 'phantasmal_image', name: 'Phantasmal Image', types: ['creature'], manaCost: '1U',
            text: 'You may have this creature enter as a copy of any creature on the battlefield, except it\'s an Illusion in addition to its other types and it has "When this creature becomes the target of a spell or ability, sacrifice it."',
            subtypes: ['Illusion'], power: 0, toughness: 0,
            triggers: {
                enter_copy: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postChoice(state, choiceTemplateId('phantasmal_image', 'mirror'), controller, { shell: self.id }, index);
                    },
                },
                skittish: {
                    // The copy exception: registered DYNAMICALLY onto the copy
                    // (its entityId is the copied template's by then).
                    on: ['SPELL_CAST', 'ACTIVATE_ABILITY'],
                    dynamicOnly: true,
                    handle: (state, self, action) => {
                        // Targeted by ANY spell or ability → sacrifice it.
                        if (becameTargeted(state, self, action).length === 0) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [{ type: 'CREATURE_DIED', payload: { entityId: self.id, toZone: 'graveyard', controllerId: loc.playerId!, permanentType: 'creature' } }];
                    },
                },
            },
            modifiers: {
                illusion_mark: {
                    modifySubtypes: (subtypes) => subtypes.includes('Illusion') ? subtypes : [...subtypes, 'Illusion'],
                },
            },
            choices: {
                mirror: {
                    name: 'Phantasmal Image: enter as a copy of which creature? (or stay a 0/0)',
                    validateAnswer: (state, choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (t === null || t === undefined) return true;
                        if (typeof t !== 'string') return 'Answer must be { target: <creature id> } or { target: null }.';
                        if (t === choice.counters?.shell) return 'A clone cannot copy itself.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield' && isCreatureNow(state, loc.entity as MtgCardInstance)
                            ? true : `'${t}' is not a creature on the battlefield.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const t = (answer as { target?: string | null }).target;
                        const shell = choice.counters!.shell as string;
                        if (!t) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc) return [];
                        const { base: seq, bump } = mintFromSeq(state, 2);
                        return [
                            ...becomeCopyOf(state, shell, loc.entity as MtgCardInstance, chooserId),
                            bump,
                            // The two printed exceptions ride as dynamic rows.
                            addModifier({ modifier: {
                                instanceId: `illusion_${shell}_${seq}`,
                                sourceInstanceId: shell, sourceTemplateId: 'phantasmal_image',
                                modifierKey: 'illusion_mark', layer: 0, targetId: shell,
                            } }),
                            addTrigger({ trigger: {
                                instanceId: `skittish_${shell}_${seq + 1}`,
                                sourceInstanceId: shell, sourceTemplateId: 'phantasmal_image',
                                triggerKey: 'skittish', order: 0,
                            } }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
