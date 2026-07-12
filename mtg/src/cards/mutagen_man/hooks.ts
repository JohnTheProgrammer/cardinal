/** Bespoke hooks for mutagen_man — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance } from '../../types.js';
import { enterBattlefield, mintCreatureTokens } from '../../utils.js';

            // Scoped ability cost reduction — artifact TOKENS only. No floor
            // clause (abilityCostFloor unset), so a {1} token ability drops to {0}.
export const reduceAbilityCostFor: NonNullable<MtgCardDef['reduceAbilityCostFor']> = (state, source) =>
                (getCardBehavior(getMtgDsl(), source).types.includes('artifact') && (source as MtgCardInstance).isToken === true) ? 1 : 0;

            // "Create X Mutagen tokens" at entry (X = the announced X, the Walking
            // Ballista resolveSpell shape reading counters.x).
export const resolveSpell: NonNullable<MtgCardDef['resolveSpell']> = (state, instance, controllerId) => {
                const x = (instance.counters?.x as number | undefined) ?? 0;
                return [
                    ...enterBattlefield(state, instance, controllerId),
                    ...(x > 0 ? mintCreatureTokens(state, 'mutagen_token', controllerId, x) : []),
                ];
            };
