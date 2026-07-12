import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { booleanAnswers, calculatePower, calculateToughness, enterBattlefield, isCreatureNow, postChoice } from '../../utils.js';
import { equipmentDef } from '../shared/builders.js';

// The "you may return" is a pending choice — same graveyard-resident
// (`inherited: true`) shape as Vengevine/Squee, not an automatic return: a
// controller can decline (e.g. to keep it in the yard for a later, better
// 1/1, or simply because returning it is not always wanted).
export const sword_of_the_meek = equipmentDef({
            id: 'sword_of_the_meek', name: 'Sword of the Meek', manaCost: '2', equipCost: '2',
            text: 'Equipped creature gets +1/+2. Equip {2} Whenever a 1/1 creature you control enters, you may return this card from your graveyard to the battlefield, then attach it to that creature.',
            power: 1, toughness: 2,
            triggers: {
                meek_return: {
                    on: 'PERMANENT_ENTERED',
                    inherited: true,
                    handle: (state, self, action, index) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        if (!loc || loc.fieldName !== 'graveyard') return [];
                        const owner = ((self as MtgCardInstance).owner as string | undefined) ?? loc.playerId!;
                        const enteredId = action.payload?.entityId as string | undefined;
                        if (!enteredId) return [];
                        const entered = (state.fields.battlefield[owner] || []).find(c => c.id === enteredId);
                        if (!entered || !isCreatureNow(state, entered)) return [];
                        if (calculatePower(state, entered) !== 1 || calculateToughness(state, entered) !== 1) return [];
                        return postChoice(state, choiceTemplateId('sword_of_the_meek', 'return'), owner, { creature: enteredId, sword: self.id }, index);
                    },
                },
            },
            extra: {
                choices: {
                    return: {
                        name: 'Sword of the Meek: return it from your graveyard and attach it to that 1/1?',
                        // 'return' is not a soup-brewable key — without this the choice was
                    // UNANSWERABLE at the seat (latent hard stall; found by the
                    // batch-5 pool sweep, task #6).
                    enumerateAnswers: booleanAnswers('return'),
                    validateAnswer: (_state, _choice, answer) =>
                            typeof (answer as { return?: unknown })?.return === 'boolean'
                                ? true : 'Answer must be { return: boolean }.',
                        resolveChoice: (state, choice, answer, chooserId) => {
                            if (!(answer as { return: boolean }).return) return [];
                            const self = (state.fields.graveyard[chooserId] || []).find(c => c.id === choice.counters!.sword);
                            const enteredId = choice.counters!.creature as string;
                            if (!self) return [];
                            // The 1/1 may have left the battlefield (or stopped
                            // being a 1/1) between the trigger firing and this
                            // choice resolving — re-check before attaching.
                            const entered = (state.fields.battlefield[chooserId] || []).find(c => c.id === enteredId);
                            if (!entered || !isCreatureNow(state, entered) || calculatePower(state, entered) !== 1 || calculateToughness(state, entered) !== 1) {
                                return enterBattlefield(state, self, chooserId);
                            }
                            return [
                                ...enterBattlefield(state, self, chooserId),
                                modifyEntityCounter({ entityId: self.id, counterKey: 'attachedTo', operation: 'set', value: enteredId }),
                                modifyEntityCounter({ entityId: self.id, counterKey: 'attachedSeq', operation: 'set', value: state.counters.entity_seq as number }),
                            ];
                        },
                    },
                },
            },
        });
