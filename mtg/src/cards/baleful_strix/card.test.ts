import { MState, mtgCard, makeState, act, calculatePower, calculateToughness, hasKeyword } from '../../tests/harness.js';

describe('Baleful Strix — 1/1 flying deathtouch artifact creature, draw on entry', () => {
    it('is a 1/1 flying deathtouch artifact Bird', () => {
        let s = makeState({
            floating: { player_1: 'UB', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('strix', 'baleful_strix')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'strix' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        const strix = s.fields.battlefield.player_1!.find(c => c.id === 'strix')!;
        expect(calculatePower(s, strix)).toBe(1);
        expect(calculateToughness(s, strix)).toBe(1);
        expect(hasKeyword(s, strix, 'flying')).toBe(true);
        expect(hasKeyword(s, strix, 'deathtouch')).toBe(true);
    });

    it('draws a card when it enters', () => {
        let s = makeState({
            floating: { player_1: 'UB', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('strix', 'baleful_strix')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'strix' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves + ETB trigger stacks
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // the draw trigger resolves
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['d1']);
    });
});
