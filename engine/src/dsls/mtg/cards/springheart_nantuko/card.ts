import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { GameState } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { chosenMethod, enterBattlefield, isCreatureNow, mintCreatureTokens, mintTokenCopyOf, planAndPay, postChoice } from '../../utils.js';
import { landfallTrigger } from '../shared/builders.js';

export const springheart_nantuko = {
            id: 'springheart_nantuko', name: 'Springheart Nantuko', types: ['enchantment', 'creature'], manaCost: '1G',
            text: 'Bestow {1}{G} (If you cast this card for its bestow cost, it\'s an Aura spell that\'s an enchantment. It becomes a creature if it\'s not attached to a creature.)\nEnchanted creature gets +1/+1.\nLandfall — Whenever a land you control enters, you may pay {1}{G} if this permanent is attached to a creature you control. If you do, create a token that\'s a copy of that creature. If you didn\'t create a token this way, create a 1/1 green Insect creature token.',
            subtypes: ['Insect', 'Monk'], power: 1, toughness: 1,
            bestow: { mana: '1G' },
            alternateCosts: { bestow: { name: 'Bestow {1}{G}', cost: { mana: '1G' } } },
            staticAbilities: ['bestow_strip', 'bestow_boost'],
            validateTargets: (state, targets, _casterId, self) => {
                if (self?.method !== 'bestow') {
                    return targets.length === 0 ? true : 'Cast normally, Springheart Nantuko targets nothing (bestow it to enchant a creature).';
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
            triggers: {
                landfall: landfallTrigger((state, self, controller, _landId, index) => {
                    const host = self.counters?.attachedTo as string | undefined;
                    const hostLoc = host ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, host) : null;
                    const onControlledCreature = !!hostLoc && hostLoc.fieldName === 'battlefield'
                        && hostLoc.playerId === controller && isCreatureNow(state, hostLoc.entity as MtgCardInstance);
                    return onControlledCreature
                        ? postChoice(state, choiceTemplateId('springheart_nantuko', 'landfall_pay'), controller, { host: host! }, index)
                        // uniq = firing index: two unattached Springhearts landfall
                        // off one land entry mint against one entity_seq snapshot
                        // and would collide at PLACE_ENTITY (the mole_man fix).
                        : mintCreatureTokens(state, 'green_insect_token', controller, 1, { uniq: index });
                }),
            },
            choices: {
                landfall_pay: {
                    name: 'Springheart Nantuko: pay {1}{G} to copy the enchanted creature? (or make a 1/1 Insect)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        if (typeof (answer as { pay?: unknown })?.pay !== 'boolean') return 'Answer must be { pay: boolean }.';
                        return (answer as { pay: boolean }).pay && planAndPay(state, chooserId, '1G') === null
                            ? 'Cannot pay {1}{G} (floating + untapped sources).' : true;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const host = choice.counters!.host as string;
                        const hostLoc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, host);
                        if ((answer as { pay: boolean }).pay && hostLoc?.fieldName === 'battlefield') {
                            return [
                                ...planAndPay(state, chooserId, '1G')!,
                                ...mintTokenCopyOf(state, hostLoc.entity as MtgCardInstance, chooserId),
                            ];
                        }
                        return mintCreatureTokens(state, 'green_insect_token', chooserId, 1);
                    },
                },
            },
            modifiers: {
                // While attached it's an Aura, not a creature (the reconfigure
                // strip; self-targeted, gated on attachedTo).
                bestow_strip: {
                    modifyTypes: (types: string[], _state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, target: MtgCardInstance) =>
                        target.counters?.attachedTo ? types.filter(t => t !== 'creature') : types,
                },
                bestow_boost: {
                    aura: true,
                    matchTarget: (state, source, target) =>
                        (findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.entity as MtgCardInstance | undefined)?.counters?.attachedTo === target.id,
                    calculatePower: (base: number) => base + 1,
                    calculateToughness: (base: number) => base + 1,
                },
            },
        } satisfies MtgCardDef;
