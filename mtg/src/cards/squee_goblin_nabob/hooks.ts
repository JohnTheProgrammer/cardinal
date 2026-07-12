/** Bespoke hooks for squee_goblin_nabob — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { booleanAnswers, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                persistence: {
                    on: 'UPKEEP_BEGAN',
                    inherited: true, // fires FROM THE GRAVEYARD — that is the card
                    handle: (state, self, action, index) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        if (!loc || loc.fieldName !== 'graveyard') return [];
                        const owner = ((self as MtgCardInstance).owner as string | undefined) ?? loc.playerId!;
                        if (action.payload?.playerId !== owner) return [];
                        return postChoice(state, choiceTemplateId('squee_goblin_nabob', 'return'), owner, { squee: self.id }, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                return: {
                    name: 'Squee: return him from the graveyard to your hand? (or decline)',
                    // 'return' is not a soup-brewable key — without this the choice was
                    // UNANSWERABLE at the seat (latent hard stall; found by the
                    // batch-5 pool sweep, task #6).
                    enumerateAnswers: booleanAnswers('return'),
                    validateAnswer: (_state, _choice, answer) =>
                        typeof (answer as { return?: unknown })?.return === 'boolean'
                            ? true : 'Answer must be { return: boolean }.',
                    resolveChoice: (state, choice, answer, chooserId) => {
                        if (!(answer as { return: boolean }).return) return [];
                        const id = choice.counters!.squee as string;
                        return (state.fields.graveyard[chooserId] || []).some(c => c.id === id)
                            ? [moveEntity({ entityId: id, toField: 'hand', toPlayerId: chooserId })] : [];
                    },
                },
            };
