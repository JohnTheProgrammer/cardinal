import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { GameState } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { chosenMethod, enterBattlefield, isCreatureNow } from '../../utils.js';

export const detectives_phoenix = {
            id: 'detectives_phoenix', name: "Detective's Phoenix", types: ['enchantment', 'creature'], manaCost: '2R',
            text: 'Bestow—{R}, Collect evidence 6. (To pay this bestow cost, pay {R} and exile cards with total mana value 6 or greater from your graveyard.)\nFlying, haste\nEnchanted creature gets +2/+2 and has flying and haste.\nYou may cast this card from your graveyard using its bestow ability.',
            subtypes: ['Phoenix'], power: 2, toughness: 2, flying: true, haste: true,
            bestow: { mana: 'R', collectEvidence: { value: 6 } },
            alternateCosts: { bestow: { name: 'Bestow — {R}, Collect evidence 6', cost: { mana: 'R', collectEvidence: { value: 6 } } } },
            // "Cast from your graveyard using its bestow ability" (CR 702.103i):
            // only the bestow method is granted from the graveyard.
            graveyardCasting: { method: 'bestow' },
            staticAbilities: ['bestow_strip', 'bestow_boost'],
            validateTargets: (state, targets, _casterId, self) => {
                if (self?.method !== 'bestow') {
                    return targets.length === 0 ? true : "Cast normally, Detective's Phoenix targets nothing (bestow it to enchant a creature).";
                }
                const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                if (!loc || loc.fieldName !== 'battlefield' || !isCreatureNow(state, loc.entity as MtgCardInstance)) {
                    return 'Bestow: target one creature on the battlefield.';
                }
                return true;
            },
            resolveSpell: (state, instance, controllerId, targets) => {
                const bestowed = chosenMethod(instance) === 'bestow';
                return [
                    ...enterBattlefield(state, instance, controllerId),
                    modifyEntityCounter({ entityId: instance.id, counterKey: 'attachedTo', operation: 'set', value: bestowed ? targets[0]! : '' }),
                    ...(bestowed ? [modifyEntityCounter({ entityId: instance.id, counterKey: 'attachedSeq', operation: 'set', value: state.counters.entity_seq as number })] : []),
                ];
            },
            modifiers: {
                bestow_strip: {
                    modifyTypes: (types: string[], _state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, target: MtgCardInstance) =>
                        target.counters?.attachedTo ? types.filter(t => t !== 'creature') : types,
                },
                bestow_boost: {
                    aura: true,
                    matchTarget: (state, source, target) =>
                        (findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.entity as MtgCardInstance | undefined)?.counters?.attachedTo === target.id,
                    calculatePower: (base: number) => base + 2,
                    calculateToughness: (base: number) => base + 2,
                    grantKeywords: ['flying', 'haste'],
                },
            },
        } satisfies MtgCardDef;
