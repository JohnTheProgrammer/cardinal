// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Expedition Map — {2}, {T}, Sacrifice: search for a land, reveal, hand', () => {
    it('tutors a land to hand', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            deck: { player_1: [mtgCard('mtn', 'mountain'), mtgCard('isl', 'island')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('map', 'expedition_map'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'map', abilityKey: 'chart' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.battlefield.player_1 ?? []).toHaveLength(0); // sacrificed
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → search choice
        expect(s.fields.pending_choices[0]!.entityId).toBe('expedition_map_search');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'mtn' } }).state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'mtn')).toBe(true);
        expect(s.fields.deck.player_1!.some(c => c.id === 'mtn')).toBe(false);
    });

    it('rejects a non-land search target', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            deck: { player_1: [mtgCard('shock', 'shock')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('map', 'expedition_map'), counters: { tapped: false } }], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'map', abilityKey: 'chart' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'shock' } }).error).toBeTruthy();
    });
});
