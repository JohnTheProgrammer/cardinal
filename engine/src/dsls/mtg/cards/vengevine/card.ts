import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { booleanAnswers, enterBattlefield, postChoice } from '../../utils.js';

/** Vengevine — a graveyard-RESIDENT trigger (`inherited: true`, the
         *  Sword of the Meek seam) keyed to the creature_spells_cast_this_turn
         *  ordinal (already incremented when triggers collect, so "second"
         *  ⇔ count === 2). The "may" is a pending choice; the return is
         *  enterBattlefield of the existing card (no id mint ⇒ two Vengevines
         *  on one cast are batch-safe). */
export const vengevine = {
            id: 'vengevine', name: 'Vengevine', types: ['creature'], manaCost: '2GG',
            text: "Haste\nWhenever you cast a spell, if it's the second creature spell you cast this turn, you may return this card from your graveyard to the battlefield.",
            subtypes: ['Elemental'], power: 4, toughness: 3, haste: true,
            triggers: {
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
            },
            choices: {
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
            },
        } satisfies MtgCardDef;
