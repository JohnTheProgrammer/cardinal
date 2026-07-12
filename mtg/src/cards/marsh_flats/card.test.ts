import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Marsh Flats — {T}, pay 1 life, sacrifice: search a Plains or Swamp onto the battlefield', () => {
    it('pays 1 life, sacrifices itself, and fetches a Plains or Swamp untapped', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('sw', 'swamp'), mtgCard('mtn', 'mountain')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('flats', 'marsh_flats'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'flats', abilityKey: 'fetch' });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves, posts the search choice
        expect(s.counters.health.player_1).toBe(19); // paid 1 life
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'flats')).toBe(false); // sacrificed

        // A Mountain is not a legal fetch target.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'mtn' } }).error).toBeDefined();

        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'sw' } });
        expect(done.error).toBeUndefined();
        expect(done.state.fields.battlefield.player_1!.find(c => c.id === 'sw')).toBeDefined();
        expect(done.state.fields.battlefield.player_1!.find(c => c.id === 'sw')!.counters?.tapped).not.toBe(true);
    });
});
