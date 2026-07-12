/** Bespoke hooks for unearth_card — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { enterBattlefield, manaValue } from '../../utils.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets, casterId) => {
                if (targets.length !== 1) return 'Requires exactly one target creature card in your graveyard.';
                const card = (state.fields.graveyard[casterId] || []).find(c => c.id === targets[0]);
                if (!card) return `'${targets[0]}' is not in your graveyard.`;
                const b = getCardBehavior(getMtgDsl(), card);
                if (!b.types.includes('creature')) return `'${card.name}' is not a creature card.`;
                if (manaValue(b) > 3) return `'${card.name}' has mana value greater than 3.`;
                return true;
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, controllerId, targets) => {
                const card = (state.fields.graveyard[controllerId] || []).find(c => c.id === targets[0]);
                return card ? enterBattlefield(state, card, controllerId) : [];
            };
