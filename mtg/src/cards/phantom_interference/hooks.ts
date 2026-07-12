/** Bespoke hooks for phantom_interference — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { chosenOptionTargets, chosenOptions, mintCreatureTokens, postPayOrCounter } from '../../utils.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) => {
                for (const t of targets) {
                    const target = state.fields.stack.find(c => c.id === t);
                    if (!target) return `'${t}' is not a spell on the stack.`;
                    if (getCardBehavior(getMtgDsl(), target).types.includes('ability')) {
                        return `'${target.name}' is an ability, not a spell.`;
                    }
                }
                return true;
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) => {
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
            };
