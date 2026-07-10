import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

describe('Bloodstained Mire — fetch a Swamp or Mountain, pay 1 life, sacrifice', () => {
    it('fetches a Swamp, paying 1 life and sacrificing itself', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('swp', 'swamp'), mtgCard('isl', 'island')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('mire', 'bloodstained_mire'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mire', abilityKey: 'fetch' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.health.player_1).toBe(19);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'mire')).toBe(true);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'swp' } }).state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'swp')).toBe(true);
    });

    it('cannot fetch an unrelated basic (a Forest is not a Swamp or Mountain)', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('forest', 'forest')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('mire', 'bloodstained_mire'), counters: { tapped: false } }], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mire', abilityKey: 'fetch' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'forest' } }).error).toBeDefined();
    });
});
