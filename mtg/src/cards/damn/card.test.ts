// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe('Damn — destroy target creature; Overload {2}{W}{W} destroys all', () => {
    it('destroys a single targeted creature at printed cost', () => {
        let s = makeState({
            floating: { player_1: 'BB', player_2: '' },
            hand: { player_1: [mtgCard('damn', 'damn')], player_2: [] },
            battlefield: { player_1: [readyCreature('mine', 'hired_claw')], player_2: [readyCreature('theirs', 'hired_claw')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'damn', targets: ['theirs'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'theirs')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mine')).toBe(true); // untouched
    });

    it('overloaded for {2}{W}{W}: destroys every creature, no target needed', () => {
        let s = makeState({
            floating: { player_1: 'CCWW', player_2: '' },
            hand: { player_1: [mtgCard('damn', 'damn')], player_2: [] },
            battlefield: { player_1: [readyCreature('mine', 'hired_claw')], player_2: [readyCreature('theirs', 'hired_claw')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'damn', method: 'overload' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'mine')).toBe(true);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'theirs')).toBe(true);
    });
});
