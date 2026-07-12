// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Polluted Delta — {T}, Pay 1 life, Sacrifice: search for an Island or Swamp, untapped', () => {
    const onField = (id: string, entityId: string) => ({ ...mtgCard(id, entityId), counters: {} });

    it('fetches an Island or Swamp UNTAPPED, pays 1 life, and sacrifices itself', () => {
        let s = makeState({
            health: { player_1: 20, player_2: 20 },
            deck: { player_1: [mtgCard('isl', 'island'), mtgCard('mtn', 'mountain')], player_2: [] },
            battlefield: { player_1: [onField('delta', 'polluted_delta')], player_2: [] },
        });
        const fetch = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'delta', abilityKey: 'fetch' });
        expect(fetch.error).toBeUndefined();
        s = fetch.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // the fetch ability resolves off the stack
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'delta')).toBe(false); // sacrificed
        expect(s.counters.health.player_1).toBe(19); // paid 1 life
        expect(s.fields.pending_choices[0]!.entityId).toBe('fetch_land_search');
        // The Mountain does NOT match Island/Swamp.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'mtn' } }).error).toBeDefined();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'isl' } }).state;
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'isl')!;
        expect(land.counters?.tapped).toBeFalsy(); // fetchlands enter UNTAPPED (unlike Path to Exile's ransom)
        expect(s.fields.deck.player_1!.some(c => c.id === 'isl')).toBe(false);
    });

    it("declining the search is legal (fetch anyway pays the life and sacrifices)", () => {
        let s = makeState({
            deck: { player_1: [mtgCard('isl', 'island')], player_2: [] },
            battlefield: { player_1: [onField('delta', 'polluted_delta')], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'delta', abilityKey: 'fetch' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: null } }).error).toBeUndefined();
    });
});
