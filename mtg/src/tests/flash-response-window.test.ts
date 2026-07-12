// Batch 7 E (true scenario, engine half): with an OPPONENT'S activated ability
// on the stack, a flash creature in hand + open mana MUST be enumerated as a
// CAST_SPELL offer in the responder's window (Snapcaster Mage vs Agatha's Soul
// Cauldron — the dogfooded failure). The guard delegates timing to
// validateCast (flash = () => true), and the enumerator over-proposes then
// guard-filters — this locks that chain for the response window specifically.
import { availableActions } from '@cardinal/engine/engine/index.js';
import { mtgDsl } from '../index.js';
import { makeState, act, MtgCardInstance } from './harness.js';

describe('flash response window (batch 7 E)', () => {
    it("Snapcaster is OFFERED while an opponent's ability is on the stack", () => {
        let s = makeState({
            hand: { player_1: [{ id: 'snap', entityId: 'snapcaster_mage' } as MtgCardInstance], player_2: [] },
            battlefield: {
                player_1: [
                    { id: 'i1', entityId: 'island', counters: { tapped: false } } as MtgCardInstance,
                    { id: 'i2', entityId: 'island', counters: { tapped: false } } as MtgCardInstance,
                ],
                player_2: [{ id: 'cauldron', entityId: 'agathas_soul_cauldron', counters: { tapped: false, summoningSickness: false } } as MtgCardInstance],
            },
            graveyard: { player_1: [{ id: 'gb', entityId: 'lightning_bolt' } as MtgCardInstance], player_2: [{ id: 'gc', entityId: 'shock' } as MtgCardInstance] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state;
        const r = act(s, 'ACTIVATE_ABILITY', 'player_2', { sourceId: 'cauldron', abilityKey: 'harvest', targets: ['gb'] });
        expect(r.error).toBeUndefined();
        s = r.state;
        if (s.counters.priority === 'player_2') s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.priority).toBe('player_1'); // the responder's window
        expect(s.fields.stack).toHaveLength(1);

        const offers = availableActions(mtgDsl, s, 'player_1');
        const snapCasts = offers.filter(a => a.type === 'CAST_SPELL'
            && (a.payload as { cardId?: string }).cardId === 'snap');
        expect(snapCasts.length).toBeGreaterThan(0); // the flash cast IS on offer
    });
});
