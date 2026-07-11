import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintSpellCopiesOnStack, postChoice } from '../../utils.js';

export const lutri_the_spellchaser = {
            id: 'lutri_the_spellchaser', name: 'Lutri, the Spellchaser', types: ['creature'], manaCost: '1(UR)(UR)',
            text: 'Companion — Each nonland card in your starting deck has a different name. Flash. When Lutri enters, if you cast it, copy target instant or sorcery spell you control. You may choose new targets for the copy.',
            supertypes: ['Legendary'], subtypes: ['Elemental', 'Otter'], power: 3, toughness: 2,
            validateCast: () => true, // Flash
            triggers: {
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
            },
            choices: {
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
            },
        } satisfies MtgCardDef;
