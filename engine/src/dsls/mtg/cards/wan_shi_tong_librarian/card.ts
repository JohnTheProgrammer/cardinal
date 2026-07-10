import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { enterBattlefield, expireSourceNotOnBattlefield } from '../../utils.js';

export const wan_shi_tong_librarian = {
            id: 'wan_shi_tong_librarian', name: 'Wan Shi Tong, Librarian', types: ['creature'], manaCost: 'XUU',
            text: 'Flash\nFlying, vigilance\nWhen Wan Shi Tong enters, put X +1/+1 counters on him. Then draw half X cards, rounded down.\nWhenever an opponent searches their library, put a +1/+1 counter on Wan Shi Tong and draw a card.',
            supertypes: ['Legendary'], subtypes: ['Bird', 'Spirit'], power: 1, toughness: 1,
            flying: true, vigilance: true,
            validateCast: () => true, // Flash
            // X counters must land AT entry (the Walking Ballista shape — a bare
            // ETB trigger is a beat too late); the draw rides along.
            resolveSpell: (state, instance, controllerId, _targets) => {
                const x = (instance.counters?.x as number | undefined) ?? 0;
                const draw = Math.floor(x / 2);
                return [
                    ...enterBattlefield(state, instance, controllerId),
                    ...(x > 0 ? [modifyEntityCounter({ entityId: instance.id, counterKey: 'plus1', operation: 'add', value: x })] : []),
                    ...(draw > 0 ? [{ type: 'DRAW_CARD', payload: { playerId: controllerId, count: draw } } as GameAction] : []),
                ];
            },
            triggers: {
                research: {
                    on: 'LIBRARY_SEARCHED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const searcher = action.payload?.playerId as string | undefined;
                        if (!searcher || searcher === controller) return []; // an OPPONENT searches THEIR library
                        return [
                            modifyEntityCounter({ entityId: self.id, counterKey: 'plus1', operation: 'add', value: 1 }),
                            { type: 'DRAW_CARD', payload: { playerId: controller } },
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
