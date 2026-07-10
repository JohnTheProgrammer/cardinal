import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';

/**
         * Brineborn Cutthroat — Flash; "whenever you cast a spell during an
         * opponent's turn, put a +1/+1 counter on this creature." The first
         * +1/+1-counter client: permanent counters live in `plus1` and apply
         * after the modifier fold (layer 7d). Its own flash-cast can't
         * self-count — the trigger registers only when it resolves, after that
         * CAST_SPELL already settled.
         */
export const brineborn_cutthroat = {
            id: 'brineborn_cutthroat', name: 'Brineborn Cutthroat', types: ['creature'], manaCost: '1U',
            text: 'Flash. Whenever you cast a spell during an opponent\'s turn, put a +1/+1 counter on Brineborn Cutthroat.',
            subtypes: ['Merfolk', 'Pirate'], power: 2, toughness: 1,
            validateCast: () => true, // Flash
            triggers: {
                brine_growth: {
                    on: 'SPELL_CAST',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        if (state.turnState.activePlayerId === controller) return []; // opponent's turn only
                        return [modifyEntityCounter({ entityId: self.id, counterKey: 'plus1', operation: 'add', value: 1 })];
                    },
                },
            },
        } satisfies MtgCardDef;
