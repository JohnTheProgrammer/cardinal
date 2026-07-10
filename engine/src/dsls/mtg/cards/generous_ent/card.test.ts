import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Generous Ent', () => {
    it('reach, and creates a Food token when it enters', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCG' },
            hand: { player_1: [mtgCard('ge', 'generous_ent')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ge' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ge')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'food_token')).toBe(true);
    });

    it('Forestcycling {1}: discard from hand, search a Forest to hand', () => {
        let s = makeState({
            floating: { player_1: 'C' },
            hand: { player_1: [mtgCard('ge', 'generous_ent')], player_2: [] },
            deck: { player_1: [mtgCard('m1', 'mountain'), mtgCard('f1', 'forest')], player_2: [] },
        });
        const cycle = act(s, 'CYCLE_CARD', 'player_1', { cardId: 'ge' });
        expect(cycle.error).toBeUndefined();
        s = cycle.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ge')).toBe(true); // discarded as the cost
        s = drainStack(s, (st, pc) => pc.entityId === 'cycling_search_pick'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'f1' } }).state : null);
        expect(s.fields.hand.player_1!.some(c => c.id === 'f1')).toBe(true);
    });
});
