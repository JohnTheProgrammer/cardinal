// Batch 9 J: a cross-pile impulse (Ragavan — the loot sits in the VICTIM'S
// exile, playable by the CONTROLLER) must be enumerated + castable. The
// permission counter is the authority, never pile ownership.
import { availableActions } from '@cardinal/engine/engine/index.js';
import { mtgDsl } from '../index.js';
import { makeState, act, MtgCardInstance } from './harness.js';

describe('cross-pile impulse permissions (batch 9 J)', () => {
    it("Ragavan's loot in the victim's exile is offered + castable by the controller", () => {
        const s = makeState({
            battlefield: {
                player_1: [
                    { id: 'm1', entityId: 'mountain', counters: { tapped: false } } as MtgCardInstance,
                ],
                player_2: [],
            },
            exile: {
                // the loot: in PLAYER_2's pile, playable by PLAYER_1 this turn
                player_2: [{ id: 'loot', entityId: 'shock', counters: { impulsePlayableBy: 'player_1', impulseTurn: 99 } } as MtgCardInstance],
            },
        });
        const offers = availableActions(mtgDsl, s, 'player_1')
            .filter(a => a.type === 'CAST_SPELL' && (a.payload as { cardId?: string }).cardId === 'loot');
        expect(offers.length).toBeGreaterThan(0); // enumerated across piles
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'loot', targets: ['player_2'] });
        expect(r.error).toBeUndefined(); // and the guard accepts it
        expect(r.state.fields.stack.some(c => c.id === 'loot')).toBe(true);
    });
});
