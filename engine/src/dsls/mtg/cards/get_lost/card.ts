import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes, destroyPermanent, isCreatureNow, mintCreatureTokens } from '../../utils.js';

export const get_lost = {
            id: 'get_lost', name: 'Get Lost', types: ['instant'], manaCost: '1W',
            text: 'Destroy target creature, enchantment, or planeswalker. Its controller creates two Map tokens.',
            validateTargets: (state, targets) => {
                const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                if (!loc || loc.fieldName !== 'battlefield') return 'Target a creature, enchantment, or planeswalker.';
                const t = currentTypes(state, loc.entity as MtgCardInstance);
                return isCreatureNow(state, loc.entity as MtgCardInstance) || t.includes('enchantment') || t.includes('planeswalker')
                    ? true : 'Target a creature, enchantment, or planeswalker.';
            },
            resolveEffect: (state, _i, _c, targets) => {
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                if (!loc || loc.fieldName !== 'battlefield') return [];
                return [
                    ...destroyPermanent(state, targets[0]!),
                    ...mintCreatureTokens(state, 'map_token', loc.playerId!, 2),
                ];
            },
        } satisfies MtgCardDef;
