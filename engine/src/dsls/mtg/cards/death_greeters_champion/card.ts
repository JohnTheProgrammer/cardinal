import { addEffect, findEntity, modifyEntityCounter, removeEffect } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { chosenMethod, expireSourceNotOnBattlefield, isCreatureNow, postChoice, registerModifier } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Death-Greeter's Champion — dash (alternate cost + haste grant +
         *  a one-shot end-step return row, the Bauble pattern) and backup 1
         *  (Scalelord's shape, granting double strike). */
export const death_greeters_champion = {
            id: 'death_greeters_champion', name: "Death-Greeter's Champion", types: ['creature'], manaCost: '2R',
            text: "Dash {3}{R}\nBackup 1 (When this creature enters, put a +1/+1 counter on target creature. If that's another creature, it also gains double strike until end of turn.)\nDouble strike",
            subtypes: ['Human', 'Warrior'], power: 2, toughness: 1, doubleStrike: true,
            alternateCosts: {
                dash: { name: 'Dash {3}{R}', cost: { mana: '3R' } },
            },
            triggers: {
                backup: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        return postChoice(state, choiceTemplateId('death_greeters_champion', 'back'), controller, { champ: self.id }, index);
                    },
                },
                dashed: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (chosenMethod(self as MtgCardInstance) !== 'dash') return [];
                        const { base: seq, bump } = mintFromSeq(state);
                        return [
                            ...registerModifier(state, { key: 'dashing', sourceTemplateId: 'death_greeters_champion', sourceInstanceId: self.id, targetId: self.id }),
                            bump,
                            // The dash return: a one-shot end-step row (Bauble).
                            addEffect({ effect: {
                                instanceId: `dash_return_${self.id}_${seq}`,
                                sourceInstanceId: self.id, sourceTemplateId: 'death_greeters_champion',
                                kind: 'trigger', key: 'dash_return', order: 0,
                            } }),
                        ];
                    },
                },
                dash_return: {
                    on: 'END_STEP_BEGAN',
                    dynamicOnly: true,
                    handle: (state, self, _action, _index) => {
                        const row = (state.effects ?? []).find(e => e.key === 'dash_return' && e.sourceInstanceId === self.id);
                        if (!row) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        return [
                            removeEffect({ instanceId: row.instanceId }),
                            ...(loc && loc.fieldName === 'battlefield'
                                ? [moveEntity({ entityId: self.id, toField: 'hand', toPlayerId: ((self as MtgCardInstance).owner as string | undefined) ?? loc.playerId! })]
                                : []),
                        ];
                    },
                },
            },
            choices: {
                back: {
                    name: "Backup 1: +1/+1 counter on target creature (another also gains double strike)",
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <creature id> }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield' && isCreatureNow(state, loc.entity as MtgCardInstance)
                            ? true : `'${t}' is not a creature.`;
                    },
                    resolveChoice: (state, choice, answer) => {
                        const t = (answer as { target: string }).target;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [
                            modifyEntityCounter({ entityId: t, counterKey: 'plus1', operation: 'add', value: 1 }),
                            ...(t !== choice.counters!.champ
                                ? registerModifier(state, { key: 'backup_ds', sourceTemplateId: 'death_greeters_champion', sourceInstanceId: t, targetId: t })
                                : []),
                        ];
                    },
                },
            },
            modifiers: {
                dashing: { grantKeywords: ['haste'] },
                backup_ds: { grantKeywords: ['doubleStrike'], untilEndOfTurn: true },
            },
        } satisfies MtgCardDef;
