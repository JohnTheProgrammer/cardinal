// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, readyCreature, act, drainStack } from '../../tests/harness.js';

describe('Pyrokinesis — pitch a red card OR pay {4}{R}{R}; 4 damage divided among any number of creatures', () => {
    it('pitch-casts by exiling a red card from hand (no mana spent), dividing damage as announced', () => {
        let s = makeState({
            floating: { player_1: '', player_2: '' },
            hand: { player_1: [mtgCard('pyro', 'pyrokinesis'), mtgCard('pitch', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('a', 'elvish_mystic'), readyCreature('b', 'tempest_djinn')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'pyro', method: 'pitch', payment: { exileFromHand: ['pitch'] },
            targets: ['a', 'b'], division: { a: 1, b: 3 },
        });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.exile.player_1!.some(c => c.id === 'pitch')).toBe(true); // pitched, not cast
        expect(s.fields.hand.player_1!.some(c => c.id === 'pitch')).toBe(false);
        s = drainStack(s);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'a')).toBe(true); // 1 damage kills the 1/1
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'b')!.counters!.damage).toBe(3); // 0/4 survives at 3
    });

    it('the pitch cost demands a RED card specifically — a blue/colorless card cannot pay it', () => {
        const s = makeState({
            floating: { player_1: '', player_2: '' },
            hand: { player_1: [mtgCard('pyro', 'pyrokinesis'), mtgCard('notred', 'opt')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('a', 'elvish_mystic')] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'pyro', method: 'pitch', payment: { exileFromHand: ['notred'] },
            targets: ['a'], division: { a: 4 },
        }).error).toMatch(/not R/i);
    });

    it('the mana-cost path requires the division to sum EXACTLY to 4', () => {
        const s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: '', player_2: 'CCCCRR' },
            hand: { player_1: [], player_2: [mtgCard('pyro', 'pyrokinesis')] },
            battlefield: { player_1: [readyCreature('a', 'elvish_mystic'), readyCreature('b', 'tempest_djinn')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'pyro', targets: ['a', 'b'], division: { a: 1, b: 2 } }).error)
            .toMatch(/sum to 4/i);
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'pyro', targets: ['a', 'b'], division: { a: 1, b: 3 } }).error)
            .toBeUndefined();
    });
});
