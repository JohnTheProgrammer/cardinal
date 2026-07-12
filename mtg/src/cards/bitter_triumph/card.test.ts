import { MState, mtgCard, makeState, readyCreature, act } from '../../tests/harness.js';

describe('Bitter Triumph — additional cost (discard or pay 3 life), destroy target creature/planeswalker', () => {
    it('paying 3 life destroys the target creature', () => {
        let s = makeState({
            floating: { player_1: 'CB', player_2: '' },
            hand: { player_1: [mtgCard('bt', 'bitter_triumph')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('sailor', 'spectral_sailor')] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bt', targets: ['sailor'], method: 'life' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.health.player_1).toBe(17); // paid 3 life
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'sailor')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'sailor')).toBe(true);
    });

    it('discarding a card is the alternate additional cost', () => {
        let s = makeState({
            floating: { player_1: 'CB', player_2: '' },
            hand: { player_1: [mtgCard('bt', 'bitter_triumph'), mtgCard('junk', 'island')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('sailor', 'spectral_sailor')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bt', targets: ['sailor'], method: 'discard', payment: { discard: ['junk'] } }).state;
        expect(s.counters.health.player_1).toBe(20); // no life paid
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'junk')).toBe(true); // discarded (no madness)
    });

    it('requires choosing one of the two additional costs — a bare cast fails', () => {
        const s = makeState({
            floating: { player_1: 'CB', player_2: '' },
            hand: { player_1: [mtgCard('bt', 'bitter_triumph')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('sailor', 'spectral_sailor')] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bt', targets: ['sailor'] }).error).toBeDefined();
    });
});
