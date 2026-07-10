import { addModifier, findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { isCreatureNow, mintEmblem } from '../../utils.js';

export const jace_telepath_unbound = {
            id: 'jace_telepath_unbound', name: 'Jace, Telepath Unbound', types: ['planeswalker'],
            text: '+1: Up to one target creature gets -2/-0 until your next turn. −3: You may cast target instant or sorcery card from your graveyard this turn (exiled instead of regraved). −9: Emblem — whenever you cast a spell, target opponent mills five.',
            supertypes: ['Legendary'], subtypes: ['Jace'], loyalty: 5,
            abilities: {
                dampen: {
                    name: 'Jace +1: a creature gets -2/-0 until your next turn', loyaltyCost: 1,
                    validateTargets: (state, targets) => {
                        if (targets.length === 0) return true; // "up to one"
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        return targets.length === 1 && loc && loc.fieldName === 'battlefield'
                            && isCreatureNow(state, loc.entity as MtgCardInstance)
                            ? true : 'Up to one target creature.';
                    },
                    resolveEffect: (state, _instance, _c, targets) => {
                        if (!targets[0] || !findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0])) return [];
                        const { base: seq, bump } = mintFromSeq(state);
                        return [bump, addModifier({ modifier: {
                            instanceId: `dampen_${targets[0]}_${seq}`,
                            sourceInstanceId: targets[0], sourceTemplateId: 'jace_telepath_unbound',
                            modifierKey: 'dampen', layer: 0, targetId: targets[0],
                            counters: { expiresAfterTurn: state.turnState.turnNumber + 1 },
                        } })];
                    },
                },
                flashback_gift: {
                    name: 'Jace −3: cast an instant or sorcery from your graveyard this turn', loyaltyCost: -3,
                    validateTargets: (state, targets, casterId) => {
                        const card = targets.length === 1 ? (state.fields.graveyard[casterId] || []).find(c => c.id === targets[0]) : undefined;
                        if (!card) return 'Target an instant or sorcery in your graveyard.';
                        const b = getCardBehavior(getMtgDsl(), card);
                        return b.types.includes('instant') || b.types.includes('sorcery')
                            ? true : `'${card.name}' is not an instant or sorcery.`;
                    },
                    resolveEffect: (state, _instance, _c, targets) => {
                        const t = targets[0]!;
                        const card = state.players.flatMap(p => state.fields.graveyard[p] || []).find(c => c.id === t);
                        if (!card) return [];
                        return [
                            modifyEntityCounter({ entityId: t, counterKey: 'grantedCastCost', operation: 'set', value: getCardBehavior(getMtgDsl(), card).manaCost ?? '' }),
                            modifyEntityCounter({ entityId: t, counterKey: 'grantedCastDestination', operation: 'set', value: 'exile' }),
                            modifyEntityCounter({ entityId: t, counterKey: 'grantedCastTurn', operation: 'set', value: state.turnState.turnNumber }),
                        ];
                    },
                },
                mindstorm: {
                    name: 'Jace −9: the mill emblem', loyaltyCost: -9,
                    resolveEffect: (state, _instance, controllerId, _targets) =>
                        mintEmblem(state, controllerId, 'jace_emblem'),
                },
            },
            modifiers: {
                dampen: { calculatePower: (b) => b - 2 },
            },
        } satisfies MtgCardDef;
