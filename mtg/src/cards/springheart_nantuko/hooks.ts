/** Bespoke hooks for springheart_nantuko — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameState } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { chosenMethod, enterBattlefield, isCreatureNow, mintCreatureTokens, mintTokenCopyOf, planAndPay, postChoice } from '../../utils.js';
import { landfallTrigger } from '../shared/builders.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets, _casterId, self) => {
                if (self?.method !== 'bestow') {
                    return targets.length === 0 ? true : 'Cast normally, Springheart Nantuko targets nothing (bestow it to enchant a creature).';
                }
                const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                if (!loc || loc.fieldName !== 'battlefield' || !isCreatureNow(state, loc.entity as MtgCardInstance)) {
                    return 'Bestow: target one creature on the battlefield.';
                }
                return true;
            };

export const resolveSpell: NonNullable<MtgCardDef['resolveSpell']> = (state, instance, controllerId, targets) => {
                const bestowed = chosenMethod(instance) === 'bestow';
                return [
                    ...enterBattlefield(state, instance, controllerId),
                    modifyEntityCounter({ entityId: instance.id, counterKey: 'attachedTo', operation: 'set', value: bestowed ? targets[0]! : '' }),
                    ...(bestowed ? [modifyEntityCounter({ entityId: instance.id, counterKey: 'attachedSeq', operation: 'set', value: state.counters.entity_seq as number })] : []),
                ];
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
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
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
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
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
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
            };
