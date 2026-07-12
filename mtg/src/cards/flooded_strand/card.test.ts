// Factory-built via fetchland('flooded_strand', ..., {subtypes:['Plains','Island']}).
// Reference pattern: arid_mesa/card.test.ts.
import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

describe('Flooded Strand — fetch a Plains or Island, pay 1 life, sacrifice', () => {
    it('fetches an Island, paying 1 life and sacrificing itself', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('isl', 'island'), mtgCard('mtn', 'mountain')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('strand', 'flooded_strand'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'strand', abilityKey: 'fetch' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.health.player_1).toBe(19); // paid 1 life
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'strand')).toBe(true); // sacrificed
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'isl' } }).state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'isl')).toBe(true);
        expect(s.fields.deck.player_1!.some(c => c.id === 'isl')).toBe(false);
    });

    it('fetches a Plains too (dual subtype filter)', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('pln', 'plains'), mtgCard('mtn', 'mountain')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('strand', 'flooded_strand'), counters: { tapped: false } }], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'strand', abilityKey: 'fetch' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'pln' } }).state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'pln')).toBe(true);
    });

    it('cannot fetch an unrelated basic (a Mountain is not a Plains or Island)', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('mtn', 'mountain')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('strand', 'flooded_strand'), counters: { tapped: false } }], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'strand', abilityKey: 'fetch' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'mtn' } }).error).toBeDefined();
    });
});
