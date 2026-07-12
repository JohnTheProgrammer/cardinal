// Per-card oracle test for Wooded Foothills — "{T}, Pay 1 life, Sacrifice this
// land: Search your library for a Mountain or Forest card, put it onto the
// battlefield, then shuffle."
import { mtgCard, makeState, act } from '../../tests/harness.js';

describe('Wooded Foothills — fetch a Mountain or Forest, pay 1 life, sacrifice', () => {
    it('fetches a Mountain, paying 1 life and sacrificing itself', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('mtn', 'mountain'), mtgCard('isl', 'island')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('foot', 'wooded_foothills'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'foot', abilityKey: 'fetch' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.health.player_1).toBe(19);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'foot')).toBe(true);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'mtn' } }).state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mtn')).toBe(true);
        expect(s.fields.deck.player_1!.some(c => c.id === 'mtn')).toBe(false);
    });

    it('cannot fetch an unrelated basic (an Island is not a Mountain or Forest)', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('isl', 'island')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('foot', 'wooded_foothills'), counters: { tapped: false } }], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'foot', abilityKey: 'fetch' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'isl' } }).error).toBeDefined();
    });
});
