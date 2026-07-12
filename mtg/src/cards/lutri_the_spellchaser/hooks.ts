/** Bespoke hooks for lutri_the_spellchaser — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintSpellCopiesOnStack, postChoice } from '../../utils.js';

export const validateCast: NonNullable<MtgCardDef['validateCast']> = () => true;

 // Flash
export const triggers: NonNullable<MtgCardDef['triggers']> = {
                echo: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (self.counters?.controller === undefined) return []; // "if you cast it"
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const candidates = state.fields.stack.filter(c =>
                            c.counters?.controller === controller
                            && (getCardBehavior(getMtgDsl(), c).types.includes('instant') || getCardBehavior(getMtgDsl(), c).types.includes('sorcery')));
                        if (candidates.length === 0) return [];
                        return postChoice(state, choiceTemplateId('lutri_the_spellchaser', 'echo_pick'), controller, {}, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                echo_pick: {
                    name: 'Lutri: copy which instant or sorcery spell you control?',
                    // Authored enumeration (batch-5 pool sweep, task #6): the answer
                    // key is not soup-brewable — latent-unanswerable until enumerated.
                    enumerateAnswers: (state, _choice, chooserId) =>
                        state.fields.stack.filter(c => c.counters?.controller === chooserId).map(c => ({ spell: c.id })),
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { spell?: unknown })?.spell;
                        if (typeof t !== 'string') return 'Answer must be { spell: <stack spell id> }.';
                        const spell = state.fields.stack.find(c => c.id === t);
                        if (!spell || spell.counters?.controller !== chooserId) return `'${t}' is not a spell you control on the stack.`;
                        const b = getCardBehavior(getMtgDsl(), spell);
                        return b.types.includes('instant') || b.types.includes('sorcery')
                            ? true : `'${spell.name}' is not an instant or sorcery.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const spell = state.fields.stack.find(c => c.id === (answer as { spell: string }).spell);
                        if (!spell) return [];
                        const { actions, ids } = mintSpellCopiesOnStack(state, spell, chooserId, 1, choice.id);
                        actions.push(...postChoice(state, 'copy_retarget', chooserId, { copy: ids[0]! }, choice.id));
                        return actions;
                    },
                },
            };
