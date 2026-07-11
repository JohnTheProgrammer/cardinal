import { addModifier, addTrigger, findEntity } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { becameTargeted, becomeCopyOf, expireSourceNotOnBattlefield, isCreatureNow, postChoice } from '../../utils.js';

export const phantasmal_image = {
            id: 'phantasmal_image', name: 'Phantasmal Image', types: ['creature'], manaCost: '1U',
            text: 'You may have this creature enter as a copy of any creature on the battlefield, except it\'s an Illusion in addition to its other types and it has "When this creature becomes the target of a spell or ability, sacrifice it."',
            subtypes: ['Illusion'], power: 0, toughness: 0,
            asEntersDecision: true, // SBA-exempt until the mirror resolves (see types.ts)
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
                    // Authored enumeration: the legal copy targets + the explicit
                    // decline. Without this the generic soup's pseudo-answers
                    // ({card: x}, {keep: y} — target undefined) all validated as
                    // DECLINES, so the client rendered fake "targets" whose pick
                    // silently declined → 0/0 shell → SBA death ("it just dies",
                    // dogfood batch 3 — the cycling_search disease, 2nd instance).
                    enumerateAnswers: (state, choice, _chooserId) => {
                        const shell = choice.counters?.shell;
                        const out: unknown[] = [{ target: null }];
                        for (const pid of state.players) {
                            for (const c of state.fields.battlefield[pid] || []) {
                                if (c.id !== shell && isCreatureNow(state, c)) out.push({ target: c.id });
                            }
                        }
                        return out;
                    },
                    validateAnswer: (state, choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (t === null) return true; // the one explicit decline arm
                        if (t === undefined) return 'Answer must be { target: <creature id> } or { target: null }.';
                        if (typeof t !== 'string') return 'Answer must be { target: <creature id> } or { target: null }.';
                        if (t === choice.counters?.shell) return 'A clone cannot copy itself.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield' && isCreatureNow(state, loc.entity as MtgCardInstance)
                            ? true : `'${t}' is not a creature on the battlefield.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const t = (answer as { target?: string | null }).target;
                        const shell = choice.counters!.shell as string;
                        // EVERY arm stamps asEntersResolved — re-arms the SBA
                        // (a declined shell is a 0/0 that then dies normally).
                        const resolved = { type: 'MODIFY_ENTITY_COUNTER' as const, payload: { entityId: shell, counterKey: 'asEntersResolved', operation: 'set' as const, value: true } };
                        if (!t) return [resolved];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc) return [resolved];
                        const { base: seq, bump } = mintFromSeq(state, 2);
                        return [
                            // resolved stamp AFTER the copy: becomeCopyOf rewrites
                            // the instance's counters wholesale (serial application
                            // order) and would clobber an earlier stamp.
                            ...becomeCopyOf(state, shell, loc.entity as MtgCardInstance, chooserId),
                            resolved,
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
