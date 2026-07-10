// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Prismatic Vista — {T}, Pay 1 life, Sacrifice: search for a BASIC land, untapped', () => {
    const onField = (id: string, entityId: string) => ({ ...mtgCard(id, entityId), counters: {} });

    it('fetches any basic (untapped), but NOT a nonbasic dual that merely carries basic land types', () => {
        let s = makeState({
            health: { player_1: 20, player_2: 20 },
            // Plateau is "Land — Mountain Plains" but carries NO Basic
            // supertype (see shared/lands.ts dualLand) — Vista's basicOnly
            // filter must reject it even though it has basic land subtypes.
            deck: { player_1: [mtgCard('forest', 'forest'), mtgCard('plateau', 'plateau')], player_2: [] },
            battlefield: { player_1: [onField('vista', 'prismatic_vista')], player_2: [] },
        });
        const fetch = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'vista', abilityKey: 'fetch' });
        expect(fetch.error).toBeUndefined();
        s = fetch.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_1).toBe(19);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'vista')).toBe(false); // sacrificed
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'plateau' } }).error).toBeDefined(); // not Basic
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'forest' } }).state;
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'forest')!;
        expect(land.counters?.tapped).toBeFalsy(); // enters untapped
    });
});
