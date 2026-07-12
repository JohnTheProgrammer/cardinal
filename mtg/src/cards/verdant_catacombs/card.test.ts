// Per-card oracle test, co-located with the card def.
// Oracle: Land — "{T}, Pay 1 life, Sacrifice this land: Search your library
// for a Swamp or Forest card, put it onto the battlefield, then shuffle."
import { mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Verdant Catacombs', () => {
    it('taps, pays 1 life, sacrifices itself, and fetches a Swamp or Forest onto the battlefield untapped', () => {
        let s = makeState({
            battlefield: { player_1: [{ ...mtgCard('vc', 'verdant_catacombs'), counters: { tapped: false } }], player_2: [] },
            deck: { player_1: [mtgCard('sw', 'swamp'), mtgCard('isl', 'island')], player_2: [] },
        });
        const activate = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'vc', abilityKey: 'fetch' });
        expect(activate.error).toBeUndefined();
        s = drainStack(activate.state, (st, pc) => pc.entityId === 'fetch_land_search'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'sw' } }).state : null);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'vc')).toBe(false); // sacrificed
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'vc')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'sw')).toBe(true); // fetched onto the battlefield
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'sw')!.counters?.tapped).toBeFalsy(); // a plain basic Swamp enters untapped
        expect(s.counters.health.player_1).toBe(19); // paid 1 life
    });

    it('cannot fetch an Island (not a Swamp or Forest)', () => {
        let s = makeState({
            battlefield: { player_1: [{ ...mtgCard('vc', 'verdant_catacombs'), counters: { tapped: false } }], player_2: [] },
            deck: { player_1: [mtgCard('isl', 'island')], player_2: [] },
        });
        const activate = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'vc', abilityKey: 'fetch' });
        s = drainStack(activate.state, (st, pc) => pc.entityId === 'fetch_land_search' ? st : null);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'isl' } }).error).toBeDefined();
    });

    it('the fetch costs exactly 1 life — paying it at 1 life is legal and immediately loses the game (0 life SBA)', () => {
        const s = makeState({
            health: { player_1: 1, player_2: 20 },
            battlefield: { player_1: [{ ...mtgCard('vc', 'verdant_catacombs'), counters: { tapped: false } }], player_2: [] },
            deck: { player_1: [mtgCard('fo', 'forest')], player_2: [] },
        });
        const activate = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'vc', abilityKey: 'fetch' });
        expect(activate.error).toBeUndefined(); // paying exactly 1 life is legal, not more
        expect(activate.state.counters.health.player_1).toBe(0);
        expect(activate.state.counters.game_over).toBe(true);
        expect(activate.state.counters.winner).toBe('player_2');
    });
});
