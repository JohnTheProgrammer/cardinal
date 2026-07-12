// Per-card oracle test for Windswept Heath — "{T}, Pay 1 life, Sacrifice this
// land: Search your library for a Forest or Plains card, put it onto the
// battlefield, then shuffle."
import { mtgCard, makeState, act } from '../../tests/harness.js';

describe('Windswept Heath — fetch a Forest or Plains, pay 1 life, sacrifice', () => {
    it('fetches a Forest, paying 1 life and sacrificing itself', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('fst', 'forest'), mtgCard('isl', 'island')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('heath', 'windswept_heath'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'heath', abilityKey: 'fetch' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.health.player_1).toBe(19); // paid 1 life
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'heath')).toBe(true); // sacrificed
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'fst' } }).state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'fst')).toBe(true);
        expect(s.fields.deck.player_1!.some(c => c.id === 'fst')).toBe(false);
    });

    it('cannot fetch an unrelated basic (an Island is not a Forest or Plains)', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('isl', 'island')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('heath', 'windswept_heath'), counters: { tapped: false } }], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'heath', abilityKey: 'fetch' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'isl' } }).error).toBeDefined();
    });
});
