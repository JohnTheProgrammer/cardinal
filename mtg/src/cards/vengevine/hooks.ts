/** Bespoke hooks for vengevine — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { booleanAnswers, enterBattlefield, postChoice } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                resurgence: {
                    on: 'SPELL_CAST',
                    inherited: true,
                    handle: (state, self, action, index) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        if (!loc || loc.fieldName !== 'graveyard') return [];
                        const owner = ((self as MtgCardInstance).owner as string | undefined) ?? loc.playerId!;
                        if (action.playerId !== owner) return [];
                        if ((state.counters.creature_spells_cast_this_turn[owner] ?? 0) !== 2) return [];
                        // The cast spell itself must be the creature spell that
                        // made it two — a noncreature cast after the second
                        // creature must not re-fire.
                        const castId = action.payload?.cardId as string | undefined;
                        const cast = castId ? state.fields.stack.find(c => c.id === castId) : undefined;
                        if (!cast || !getCardBehavior(getMtgDsl(), cast).types.includes('creature')) return [];
                        return postChoice(state, choiceTemplateId('vengevine', 'rise'), owner, { card: self.id }, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                rise: {
                    name: 'Vengevine: return it from your graveyard to the battlefield?',
                    // 'rise' is not a soup-brewable key — without this the choice was
                    // UNANSWERABLE at the seat (latent hard stall; found by the
                    // batch-5 pool sweep, task #6).
                    enumerateAnswers: booleanAnswers('rise'),
                    validateAnswer: (_state, _choice, answer) =>
                        typeof (answer as { rise?: unknown })?.rise === 'boolean' ? true : 'Answer must be { rise: boolean }.',
                    resolveChoice: (state, choice, answer, chooserId) => {
                        if (!(answer as { rise: boolean }).rise) return [];
                        const id = choice.counters!.card as string;
                        const card = (state.fields.graveyard[chooserId] || []).find(c => c.id === id);
                        return card ? enterBattlefield(state, card, chooserId) : [];
                    },
                },
            };
