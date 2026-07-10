import { addTrigger, findEntity, removeEffect } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { enterBattlefield, expireSourceNotOnBattlefield, mintAbilityOnStack, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const flickerwisp = {
            id: 'flickerwisp', name: 'Flickerwisp', types: ['creature'], manaCost: '1WW',
            text: 'Flying. When this creature enters, exile another target permanent. Return that card to the battlefield under its owner\'s control at the beginning of the next end step.',
            subtypes: ['Elemental'], power: 3, toughness: 1, flying: true,
            triggers: {
                blink: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const hasOther = state.players.some(p =>
                            (state.fields.battlefield[p] || []).some(c => c.id !== self.id));
                        if (!hasOther) return [];
                        return postChoice(state, choiceTemplateId('flickerwisp', 'pick'), controller, { source: self.id }, index);
                    },
                },
                // Registered onto the EXILED card at flicker time; `inherited`
                // keeps it live (and firing) from exile until the end step.
                return_home: {
                    on: 'END_STEP_BEGAN',
                    inherited: true,
                    dynamicOnly: true,
                    handle: (state, self, _action, _index) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        if (!loc || loc.fieldName !== 'exile') return [];
                        const owner = ((self as MtgCardInstance).owner as string | undefined) ?? loc.playerId!;
                        return [
                            ...enterBattlefield(state, self as MtgCardInstance, owner),
                            // One-shot: consume this delayed trigger — its
                            // anchor is live again, so the sweep won't.
                            ...(state.effects ?? [])
                                .filter(e => e.kind === 'trigger' && e.key === 'return_home' && e.sourceInstanceId === self.id)
                                .map(e => removeEffect({ instanceId: e.instanceId })),
                        ];
                    },
                },
            },
            choices: {
                pick: {
                    name: 'Flickerwisp: exile another target permanent until the end step',
                    validateAnswer: (state, choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <permanent id> }.';
                        if (t === choice.counters?.source) return 'Flickerwisp must exile ANOTHER permanent.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield' ? true : `'${t}' is not a permanent on the battlefield.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) =>
                        mintAbilityOnStack(state, abilityTemplateId('flickerwisp', 'flick'),
                            choice.counters!.source as string, chooserId,
                            [(answer as { target: string }).target], choice.id),
                },
            },
            abilities: {
                flick: {
                    activated: false,
                    validateTargets: (state, targets) => {
                        const loc = targets[0] ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]) : null;
                        return loc && loc.fieldName === 'battlefield' ? true : `'${targets[0]}' is not on the battlefield.`;
                    },
                    resolveEffect: (state, _instance, _c, targets) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!)!;
                        const perm = loc.entity as MtgCardInstance;
                        const { base: seq, bump } = mintFromSeq(state);
                        return [
                            bump,
                            moveEntity({ entityId: perm.id, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! }),
                            addTrigger({ trigger: {
                                instanceId: `flick_return_${perm.id}_${seq}`,
                                sourceInstanceId: perm.id, sourceTemplateId: 'flickerwisp',
                                triggerKey: 'return_home', order: 0,
                            } }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
