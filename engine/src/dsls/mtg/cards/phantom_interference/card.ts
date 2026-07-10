import { getCardBehavior } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { chosenOptionTargets, chosenOptions, mintCreatureTokens, postPayOrCounter } from '../../utils.js';

/**
         * Phantom Interference — {U} Spree (choose one or more):
         *   +{3}: create a 2/2 Spirit token.  +{1}: counter target spell
         *   unless its controller pays {2}.
         * The modal convention's first client: chosen modes are optional costs
         * (min 1 makes bare {U} uncastable), the counter mode's target rides
         * BOTH the flat `targets` (fizzle rule + Spell-Stutter-targeting work
         * unchanged — per CR 608.2b, if every target is illegal the WHOLE
         * spell fizzles, tokens included) and `optionTargets` for the
         * mode→target mapping. The pay-or-countered continuation REUSES Spell
         * Stutter's choice template — same clause, same key.
         */
export const phantom_interference = {
            id: 'phantom_interference', name: 'Phantom Interference', types: ['instant'], manaCost: 'U',
            text: 'Spree. + {3}: Create a 2/2 white Spirit creature token with flying. + {1}: Counter target spell unless its controller pays {2}.',
            optionalCosts: {
                min: 1,
                options: {
                    spirit: { cost: '3', name: 'Create a 2/2 Spirit token' },
                    counter: { cost: '1', name: 'Counter target spell unless its controller pays {2}', targets: { min: 1, max: 1 } },
                },
            },
            validateTargets: (state, targets) => {
                for (const t of targets) {
                    const target = state.fields.stack.find(c => c.id === t);
                    if (!target) return `'${t}' is not a spell on the stack.`;
                    if (getCardBehavior(getMtgDsl(), target).types.includes('ability')) {
                        return `'${target.name}' is an ability, not a spell.`;
                    }
                }
                return true;
            },
            resolveEffect: (state, instance, controllerId, _targets) => {
                const opts = chosenOptions(instance);
                const optTargets = chosenOptionTargets(instance);
                const actions: GameAction[] = [];
                if (opts.includes('spirit')) {
                    actions.push(...mintCreatureTokens(state, 'spirit_token', controllerId));
                }
                if (opts.includes('counter')) {
                    const t = optTargets['counter']?.[0];
                    const target = t ? state.fields.stack.find(c => c.id === t) : undefined;
                    if (target) actions.push(...postPayOrCounter(state, target, 2));
                    // Mode skipped if its target raced away while OTHER targets
                    // stayed legal; all-illegal already fizzled the whole spell.
                }
                return actions;
            },
        } satisfies MtgCardDef;
