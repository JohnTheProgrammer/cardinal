import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, gainLife } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

/** Witherbloom Apprentice — magecraft: the same CAST_SPELL trigger,
         *  filtered to instant/sorcery, draining 1. (Cast only; the "or copy"
         *  half has no distinct event, as with prowess.) */
export const witherbloom_apprentice = {
            id: 'witherbloom_apprentice', name: 'Witherbloom Apprentice', types: ['creature'], manaCost: 'BG',
            text: 'Magecraft — Whenever you cast or copy an instant or sorcery spell, each opponent loses 1 life and you gain 1 life.',
            subtypes: ['Human', 'Druid'], colors: ['B', 'G'], power: 2, toughness: 2,
            triggers: {
                magecraft: {
                    on: 'SPELL_CAST',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        const castId = action.payload?.cardId as string | undefined;
                        const cast = castId ? state.fields.stack.find(c => c.id === castId) : undefined;
                        if (!cast) return [];
                        const t = getCardBehavior(getMtgDsl(), cast).types;
                        if (!t.includes('instant') && !t.includes('sorcery')) return [];
                        return [
                            ...state.players.filter(p => p !== controller).map(p =>
                                modifyCounter({ counterId: 'health', playerId: p, operation: 'add', value: -1 })),
                            ...gainLife(state, controller, 1),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
