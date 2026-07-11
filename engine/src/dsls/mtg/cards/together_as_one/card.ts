import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { gainLife } from '../../utils.js';

/** Together as One — Converge sink: X = colorsSpent (stamped at cast).
         *  Two targets: a player (draws X) then any target (X damage); you gain
         *  X life. X=0 is legal (a {6} paid with all generic). */
export const together_as_one = {
            id: 'together_as_one', name: 'Together as One', types: ['sorcery'], manaCost: '6',
            targetArity: { min: 2, max: 2 }, // 'target creature and target planeswalker' — client composes both
            text: 'Converge — Target player draws X cards, Together as One deals X damage to any target, and you gain X life, where X is the number of colors of mana spent to cast this spell.',
            tracksColorsSpent: true,
            validateTargets: (state, targets) => {
                if (targets.length !== 2) return 'Requires two targets: a player, then any target.';
                if (!state.players.includes(targets[0]!)) return 'First target must be a player.';
                if (state.players.includes(targets[1]!)) return true;
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[1]!);
                if (loc && loc.fieldName === 'battlefield') {
                    const b = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
                    if (b.types.includes('creature') || b.types.includes('planeswalker')) return true;
                }
                return 'Second target must be any target (creature, planeswalker, or player).';
            },
            resolveEffect: (state, instance, controllerId, targets) => {
                const x = (instance.counters?.colorsSpent as number | undefined) ?? 0;
                if (x <= 0) return [];
                return [
                    { type: 'DRAW_CARD', payload: { playerId: targets[0]!, count: x } },
                    { type: 'DAMAGE_TARGET', payload: { targetId: targets[1]!, amount: x, sourceId: instance.id } },
                    ...gainLife(state, controllerId, x),
                ];
            },
        } satisfies MtgCardDef;
