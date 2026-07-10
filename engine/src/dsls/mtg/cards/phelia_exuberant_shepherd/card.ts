import { addEffect, findEntity, modifyEntityCounter, removeEffect } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { currentTypes, enterBattlefield, expireSourceNotOnBattlefield, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const phelia_exuberant_shepherd = {
            id: 'phelia_exuberant_shepherd', name: 'Phelia, Exuberant Shepherd', types: ['creature'], manaCost: '1W',
            text: 'Flash. Whenever Phelia attacks, exile up to one other target nonland permanent. At the beginning of the next end step, return that card to the battlefield under its owner\'s control. If it entered under your control, put a +1/+1 counter on Phelia.',
            supertypes: ['Legendary'], subtypes: ['Dog'], power: 2, toughness: 2,
            validateCast: () => true, // Flash
            triggers: {
                herd: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        return postChoice(state, choiceTemplateId('phelia_exuberant_shepherd', 'fetch'), controller, { phelia: self.id }, index);
                    },
                },
                shepherd_return: {
                    on: 'END_STEP_BEGAN',
                    dynamicOnly: true,
                    inherited: true, // anchored to the exiled card
                    handle: (state, self, _action, _index) => {
                        const row = (state.effects ?? []).find(e => e.key === 'shepherd_return' && e.sourceInstanceId === self.id);
                        if (!row) return [];
                        const owner = ((self as MtgCardInstance).owner as string | undefined)
                            ?? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!owner) return [];
                        const phelia = row.counters?.phelia as string | undefined;
                        const pheliaLoc = phelia ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, phelia) : null;
                        const shepherdController = row.counters?.controller as string | undefined;
                        return [
                            removeEffect({ instanceId: row.instanceId }),
                            ...enterBattlefield(state, self as MtgCardInstance, owner),
                            ...(owner === shepherdController && pheliaLoc?.fieldName === 'battlefield'
                                ? [modifyEntityCounter({ entityId: phelia!, counterKey: 'plus1', operation: 'add', value: 1 })]
                                : []),
                        ];
                    },
                },
            },
            choices: {
                fetch: {
                    name: 'Phelia: exile which other nonland permanent? (or decline)',
                    validateAnswer: (state, choice, answer, _chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (t === null || t === undefined) return true;
                        if (typeof t !== 'string') return 'Answer must be { target } or { target: null }.';
                        if (t === choice.counters!.phelia) return 'Another permanent.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield'
                            && !currentTypes(state, loc.entity as MtgCardInstance).includes('land')
                            ? true : `'${t}' is not a nonland permanent.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const t = (answer as { target?: string | null }).target;
                        if (!t) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const perm = loc.entity as MtgCardInstance;
                        return [
                            moveEntity({ entityId: t, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! }),
                            addEffect({ effect: {
                                instanceId: `shepherd_return_${t}`,
                                sourceInstanceId: t, sourceTemplateId: 'phelia_exuberant_shepherd',
                                kind: 'trigger', key: 'shepherd_return', order: 0,
                                counters: { phelia: choice.counters!.phelia as string, controller: chooserId },
                            } }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
