import { getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { enterBattlefield, manaValue } from '../../utils.js';

export const unearth_card = {
            id: 'unearth_card', name: 'Unearth', types: ['sorcery'], manaCost: 'B',
            text: 'Return target creature card with mana value 3 or less from your graveyard to the battlefield. Cycling {2}',
            cycling: { cost: '2' },
            validateTargets: (state, targets, casterId) => {
                if (targets.length !== 1) return 'Requires exactly one target creature card in your graveyard.';
                const card = (state.fields.graveyard[casterId] || []).find(c => c.id === targets[0]);
                if (!card) return `'${targets[0]}' is not in your graveyard.`;
                const b = getCardBehavior(getMtgDsl(), card);
                if (!b.types.includes('creature')) return `'${card.name}' is not a creature card.`;
                if (manaValue(b) > 3) return `'${card.name}' has mana value greater than 3.`;
                return true;
            },
            resolveEffect: (state, _i, controllerId, targets) => {
                const card = (state.fields.graveyard[controllerId] || []).find(c => c.id === targets[0]);
                return card ? enterBattlefield(state, card, controllerId) : [];
            },
        } satisfies MtgCardDef;
