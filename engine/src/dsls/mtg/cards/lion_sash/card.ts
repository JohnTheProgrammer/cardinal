import { findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { Effect, GameState } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, isPermanent } from '../../types.js';
import { targetCreature } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const lion_sash = {
            id: 'lion_sash', name: 'Lion Sash', types: ['artifact', 'creature'], manaCost: '1W',
            text: '{W}: Exile target card from a graveyard. If it was a permanent card, put a +1/+1 counter on this permanent. Equipped creature gets +1/+1 for each +1/+1 counter on this Equipment. Reconfigure {2}',
            subtypes: ['Equipment', 'Cat'], power: 1, toughness: 1,
            staticAbilities: ['sash_boost', 'reconfigured'],
            abilities: {
                consume_grave: {
                    name: 'Lion Sash: exile a graveyard card (permanent: +1/+1 counter)', manaCost: 'W',
                    validateTargets: (state, targets) => {
                        if (targets.length !== 1) return 'Target one card in a graveyard.';
                        for (const p of state.players) {
                            if ((state.fields.graveyard[p] || []).some(c => c.id === targets[0])) return true;
                        }
                        return `'${targets[0]}' is not in a graveyard.`;
                    },
                    resolveEffect: (state, instance, _c, targets) => {
                        const source = instance.counters!.source as string;
                        for (const p of state.players) {
                            const card = (state.fields.graveyard[p] || []).find(c => c.id === targets[0]);
                            if (!card) continue;
                            return [
                                moveEntity({ entityId: card.id, toField: 'exile', toPlayerId: p }),
                                ...(isPermanent(getCardBehavior(getMtgDsl(), card))
                                    && findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName === 'battlefield'
                                    ? [modifyEntityCounter({ entityId: source, counterKey: 'plus1', operation: 'add', value: 1 })]
                                    : []),
                            ];
                        }
                        return [];
                    },
                },
                reconfigure_attach: {
                    name: 'Lion Sash: reconfigure — attach to a creature you control', manaCost: '2', sorceryOnly: true,
                    validateTargets: targetCreature('a creature you control', { controller: 'self' }),
                    resolveEffect: (state, instance, _c, targets) => {
                        const source = instance.counters!.source as string;
                        if (findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName !== 'battlefield') return [];
                        if (targets[0] === source) return [];
                        return [
                            modifyEntityCounter({ entityId: source, counterKey: 'attachedTo', operation: 'set', value: targets[0]! }),
                            modifyEntityCounter({ entityId: source, counterKey: 'attachedSeq', operation: 'set', value: state.counters.entity_seq as number }),
                        ];
                    },
                },
                reconfigure_unattach: {
                    name: 'Lion Sash: reconfigure — unattach', manaCost: '2', sorceryOnly: true,
                    resolveEffect: (state, instance, _c, _t) => {
                        const source = instance.counters!.source as string;
                        return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName === 'battlefield'
                            ? [modifyEntityCounter({ entityId: source, counterKey: 'attachedTo', operation: 'set', value: '' })]
                            : [];
                    },
                },
            },
            modifiers: {
                // "Equipped creature gets +1/+1 for each +1/+1 counter on
                // this Equipment" — an aura-style boost keyed to attachedTo.
                sash_boost: {
                    aura: true,
                    matchTarget: (state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, source: MtgCardInstance, target: MtgCardInstance) =>
                        (findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.entity as MtgCardInstance | undefined)?.counters?.attachedTo === target.id,
                    calculatePower: (b: number, state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, target: MtgCardInstance, effect?: Effect) => {
                        const sash = effect ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, effect.sourceInstanceId)?.entity as MtgCardInstance | undefined : undefined;
                        return b + ((sash?.counters?.plus1 as number | undefined) ?? 0);
                    },
                    calculateToughness: (b: number, state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, target: MtgCardInstance, effect?: Effect) => {
                        const sash = effect ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, effect.sourceInstanceId)?.entity as MtgCardInstance | undefined : undefined;
                        return b + ((sash?.counters?.plus1 as number | undefined) ?? 0);
                    },
                },
                // Reconfigure (CR 702.151c): while attached, it isn't a creature.
                reconfigured: {
                    modifyTypes: (types: string[], _state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, target: MtgCardInstance) =>
                        target.counters?.attachedTo ? types.filter(t => t !== 'creature') : types,
                },
            },
        } satisfies MtgCardDef;
