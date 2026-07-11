import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { booleanAnswers, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const squee_goblin_nabob = {
            id: 'squee_goblin_nabob', name: 'Squee, Goblin Nabob', types: ['creature'], manaCost: '2R',
            text: 'At the beginning of your upkeep, you may return this card from your graveyard to your hand.',
            supertypes: ['Legendary'], subtypes: ['Goblin'], power: 1, toughness: 1,
            triggers: {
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
            },
            choices: {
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
            },
        } satisfies MtgCardDef;
