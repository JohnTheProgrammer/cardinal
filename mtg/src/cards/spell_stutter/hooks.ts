/** Bespoke hooks for spell_stutter — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { postPayOrCounter } from '../../utils.js';

export const reduceCost: NonNullable<MtgCardDef['reduceCost']> = (state, _card, casterId) =>
                (state.fields.battlefield[casterId] || []).some(c =>
                    (getCardBehavior(getMtgDsl(), c).subtypes ?? []).includes('Faerie')) ? 1 : 0;

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) => {
                if (targets.length !== 1) return 'Spell Stutter requires exactly one target spell.';
                const target = state.fields.stack.find(c => c.id === targets[0]);
                if (!target) return `'${targets[0]}' is not a spell on the stack.`;
                // "Counter target SPELL": activated/triggered abilities on the
                // stack are not spells and can't be countered by this (CR 113.3b).
                if (getCardBehavior(getMtgDsl(), target).types.includes('ability')) {
                    return `'${target.name}' is an ability, not a spell — it can't be countered by Spell Stutter.`;
                }
                return true;
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _instance, _controller, targets) => {
                // Targets were re-validated just before this ran, so the target
                // is still on the stack.
                const target = state.fields.stack.find(c => c.id === targets[0])!;
                return postPayOrCounter(state, target, 2);
            };
