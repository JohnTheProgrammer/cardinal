import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { destroyPermanent } from '../../utils.js';

export const force_of_vigor = {
            id: 'force_of_vigor', name: 'Force of Vigor', types: ['instant'], manaCost: '2GG',
            text: "If it's not your turn, you may exile a green card from your hand rather than pay this spell's mana cost. Destroy up to two target artifacts and/or enchantments.",
            alternateCosts: {
                pitch: {
                    name: 'Exile a green card from your hand',
                    available: (state, _card, casterId) =>
                        state.turnState.activePlayerId !== casterId
                            ? true : "Force of Vigor's pitch cost is only available on an opponent's turn.",
                    cost: { exileFromHand: { colors: ['G'], count: 1 } },
                },
            },
            independentTargets: true, // CR 608.2b/c — one dead target doesn't spare the other
            targetArity: { max: 2 }, // "up to two targets" — client composes the multi-target cast
            validateTargets: (state, targets) => {
                if (targets.length < 1 || targets.length > 2) return 'Choose one or two target artifacts and/or enchantments.';
                if (new Set(targets).size !== targets.length) return 'Duplicate targets.';
                for (const t of targets) {
                    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                    if (!loc || loc.fieldName !== 'battlefield') return `'${t}' is not on the battlefield.`;
                    const b = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
                    if (!b.types.includes('artifact') && !b.types.includes('enchantment')) {
                        return `'${(loc.entity as MtgCardInstance).name}' is not an artifact or enchantment.`;
                    }
                }
                return true;
            },
            // Per-target skip on partial fizzle (all-illegal already fizzled
            // the whole spell — CR 608.2b, the Phantom Interference precedent).
            resolveEffect: (state, _i, _c, targets) =>
                targets.flatMap(t => destroyPermanent(state, t)),
        } satisfies MtgCardDef;
