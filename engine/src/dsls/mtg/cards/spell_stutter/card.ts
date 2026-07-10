import { getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { postPayOrCounter } from '../../utils.js';

/**
         * Spell Stutter — the stack's proof, now with its real text: "Counter
         * target spell unless its controller pays {2}." A spell whose TARGET is
         * another spell on the stack, and whose resolution demands a decision
         * from a DIFFERENT player — the canonical pending-choice client (the
         * decision can't ride Spell Stutter's own cast payload; it isn't the
         * caster's to make). Resolving posts the pay-or-lose-it choice to the
         * target's controller and finishes (this card is done; the rest of the
         * effect lives in the choice's continuation). The chooser may tap lands
         * mid-freeze to scrape the {2} together.
         *
         * "This spell costs {1} less to cast if you control a Faerie" — the
         * self cost-reduction hook; Faebloom Trick's tokens turn it on. With
         * this, the card's printed text is COMPLETE.
         */
export const spell_stutter = {
            id: 'spell_stutter', name: 'Spell Stutter', types: ['instant'], manaCost: '1U',
            text: 'This spell costs {1} less to cast if you control a Faerie. Counter target spell unless its controller pays {2}.',
            reduceCost: (state, _card, casterId) =>
                (state.fields.battlefield[casterId] || []).some(c =>
                    (getCardBehavior(getMtgDsl(), c).subtypes ?? []).includes('Faerie')) ? 1 : 0,
            validateTargets: (state, targets) => {
                if (targets.length !== 1) return 'Spell Stutter requires exactly one target spell.';
                const target = state.fields.stack.find(c => c.id === targets[0]);
                if (!target) return `'${targets[0]}' is not a spell on the stack.`;
                // "Counter target SPELL": activated/triggered abilities on the
                // stack are not spells and can't be countered by this (CR 113.3b).
                if (getCardBehavior(getMtgDsl(), target).types.includes('ability')) {
                    return `'${target.name}' is an ability, not a spell — it can't be countered by Spell Stutter.`;
                }
                return true;
            },
            resolveEffect: (state, _instance, _controller, targets) => {
                // Targets were re-validated just before this ran, so the target
                // is still on the stack.
                const target = state.fields.stack.find(c => c.id === targets[0])!;
                return postPayOrCounter(state, target, 2);
            },
        } satisfies MtgCardDef;
