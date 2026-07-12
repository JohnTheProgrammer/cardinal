import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe("Green Sun's Zenith", () => {
    it('X=2: fetches a green creature MV<=2 onto the battlefield and shuffles itself into the library', () => {
        let s = makeState({
            floating: { player_1: 'CCG' }, // {X=2}{G}
            hand: { player_1: [mtgCard('gsz', 'green_suns_zenith')], player_2: [] },
            deck: { player_1: [mtgCard('bear', 'grizzly_bears'), mtgCard('junk', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gsz', x: 2 });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state, (st, pc) => pc.entityId === 'green_suns_zenith_search'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'bear' } }).state : null);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bear')).toBe(true);
        // The Zenith itself goes back into the library, not the graveyard.
        expect(s.fields.deck.player_1!.some(c => c.id === 'gsz')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'gsz')).toBe(false);
    });

    it('cannot fetch a creature above X mana value', () => {
        let s = makeState({
            floating: { player_1: 'G' }, // X=0
            hand: { player_1: [mtgCard('gsz', 'green_suns_zenith')], player_2: [] },
            deck: { player_1: [mtgCard('bear', 'grizzly_bears')], player_2: [] }, // MV 2 > X=0
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gsz', x: 0 });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.pending_choices[0]!.entityId).toBe('green_suns_zenith_search');
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'bear' } }).error).toBeDefined();
    });

    it('cannot fetch a non-green creature', () => {
        let s = makeState({
            floating: { player_1: 'CCCG' },
            hand: { player_1: [mtgCard('gsz', 'green_suns_zenith')], player_2: [] },
            deck: { player_1: [mtgCard('hb', 'hullbreacher')], player_2: [] }, // blue, MV 3
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gsz', x: 3 });
        s = drainStack(cast.state);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'hb' } }).error).toBeDefined();
    });
});
