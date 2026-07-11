import { addEffect, findEntity, getCardBehavior, modifyEntityCounter, removeEffect } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { mintFromSeq } from '../../../shared.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enterBattlefield, expireSourceNotOnBattlefield, postChoice, postChoiceIfSatisfiable, registerModifier } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Emperor of Bones — combat-start exiles a graveyard card (jailedBy
         *  link) and Adapt 2 reanimates a creature card exiled with it (haste,
         *  finality counter, end-step sacrifice via the dash-return row shape).
         *  NOTE: "whenever +1/+1 counters are put on this" has no engine event,
         *  so the reanimate is COUPLED to adapt (the only counter source in
         *  this pool) rather than a general counter trigger. */
export const emperor_of_bones = {
            id: 'emperor_of_bones', name: 'Emperor of Bones', types: ['creature'], manaCost: '1B',
            text: 'At the beginning of combat on your turn, exile up to one target card from a graveyard.\n{1}{B}: Adapt 2.\nWhenever one or more +1/+1 counters are put on this creature, put a creature card exiled with this creature onto the battlefield under your control with a finality counter on it. It gains haste. Sacrifice it at the beginning of the next end step.',
            subtypes: ['Skeleton', 'Noble'], power: 2, toughness: 2,
            triggers: {
                harvest: {
                    on: 'COMBAT_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        // No card in any graveyard → the reap choice is unsatisfiable; skip it.
                        return postChoiceIfSatisfiable(state, choiceTemplateId('emperor_of_bones', 'reap'), controller, { source: self.id }, index,
                            state.players.some(p => (state.fields.graveyard[p] || []).length > 0));
                    },
                },
                bone_march: {
                    // "Whenever one or more +1/+1 counters are put on this
                    // creature, put a creature card exiled with this creature
                    // onto the battlefield…" — ANY counter placement (his own
                    // adapt, pump spells, proliferate-likes), one firing per
                    // BATCH. Previously the reanimate was hand-coupled to his
                    // adapt only (retrospective G3); the COUNTERS_PLACED
                    // semantic marker generalizes it.
                    on: 'COUNTERS_PLACED',
                    coalesceBatch: true,
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const batch = (action.payload?.coalescedActions as GameAction[] | undefined) ?? [action];
                        if (!batch.some(a => (a.payload as { entityId?: string })?.entityId === self.id)) return [];
                        // Satisfiable only when a creature card exiled WITH HIM
                        // (jailedBy stamp from the reap) exists.
                        const hasJailed = state.players.some(p => (state.fields.exile[p] || [])
                            .some(c => c.counters?.jailedBy === self.id
                                && getCardBehavior(getMtgDsl(), c).types.includes('creature')));
                        return postChoiceIfSatisfiable(state, choiceTemplateId('emperor_of_bones', 'raise'), controller, { source: self.id }, index, hasJailed);
                    },
                },
                emperor_sac: {
                    on: 'END_STEP_BEGAN',
                    dynamicOnly: true,
                    handle: (state, self, _action, _index) => {
                        const row = (state.effects ?? []).find(e => e.key === 'emperor_sac' && e.sourceInstanceId === self.id);
                        if (!row) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        const owner = ((self as MtgCardInstance).owner as string | undefined) ?? loc?.playerId;
                        return [
                            removeEffect({ instanceId: row.instanceId }),
                            ...(loc && loc.fieldName === 'battlefield' && owner
                                ? [{ type: 'CREATURE_DIED', payload: { entityId: self.id, toZone: 'graveyard', controllerId: owner, permanentType: 'creature' } } as GameAction]
                                : []),
                        ];
                    },
                },
            },
            choices: {
                reap: {
                    name: 'Emperor of Bones: exile up to one target card from a graveyard',
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (t === null || t === undefined) return true; // up to one
                        if (typeof t !== 'string') return 'Answer must be { target: <graveyard card id> } or { target: null }.';
                        return state.players.some(p => (state.fields.graveyard[p] || []).some(c => c.id === t))
                            ? true : `'${t}' is not in a graveyard.`;
                    },
                    resolveChoice: (state, choice, answer, _chooser) => {
                        const t = (answer as { target?: string | null }).target;
                        if (!t) return [];
                        for (const p of state.players) {
                            const c = (state.fields.graveyard[p] || []).find(x => x.id === t);
                            if (c) return [
                                modifyEntityCounter({ entityId: t, counterKey: 'jailedBy', operation: 'set', value: choice.counters!.source as string }),
                                moveEntity({ entityId: t, toField: 'exile', toPlayerId: (c.owner as string | undefined) ?? p }),
                            ];
                        }
                        return [];
                    },
                },
                raise: {
                    name: 'Emperor of Bones: reanimate a creature card exiled with it',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (t === null || t === undefined) return true; // no legal/desired target
                        if (typeof t !== 'string') return 'Answer must be { target: <exiled creature card id> } or { target: null }.';
                        const c = (state.fields.exile[chooserId] || []).find(x => x.id === t);
                        return c && c.counters?.jailedBy === choice.counters!.source
                            && getCardBehavior(getMtgDsl(), c).types.includes('creature')
                            ? true : `'${t}' is not a creature card exiled with Emperor of Bones.`;
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const t = (answer as { target?: string | null }).target;
                        if (!t) return [];
                        const card = (state.fields.exile[chooserId] || []).find(c => c.id === t);
                        if (!card) return [];
                        const { base: seq, bump } = mintFromSeq(state);
                        return [
                            ...enterBattlefield(state, card, chooserId),
                            modifyEntityCounter({ entityId: t, counterKey: 'finality', operation: 'set', value: true }),
                            ...registerModifier(state, { key: 'bones_haste', sourceTemplateId: 'emperor_of_bones', sourceInstanceId: t, targetId: t }),
                            bump,
                            addEffect({ effect: {
                                instanceId: `emperor_sac_${t}_${seq}`,
                                sourceInstanceId: t, sourceTemplateId: 'emperor_of_bones',
                                kind: 'trigger', key: 'emperor_sac', order: 0,
                            } }),
                        ];
                    },
                },
            },
            abilities: {
                adapt: {
                    name: 'Emperor of Bones: Adapt 2', manaCost: '1B',
                    resolveEffect: (state, instance, controllerId, _t) => {
                        const src = instance.counters!.source as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, src);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const perm = loc.entity as MtgCardInstance;
                        if (((perm.counters?.plus1 as number | undefined) ?? 0) > 0) return []; // Adapt: only if no +1/+1 counters
                        // The reanimate is NOT posted here: the counter add
                        // emits COUNTERS_PLACED and the `bone_march` trigger
                        // observes it — adapt is just one source of counters.
                        return [
                            modifyEntityCounter({ entityId: src, counterKey: 'plus1', operation: 'add', value: 2 }),
                        ];
                    },
                },
            },
            modifiers: {
                bones_haste: { grantKeywords: ['haste'] },
            },
        } satisfies MtgCardDef;
