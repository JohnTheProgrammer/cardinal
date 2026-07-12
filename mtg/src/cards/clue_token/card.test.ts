// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Clue token — {2}, Sacrifice: Draw a card', () => {
    it('cracks for a card', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            deck: { player_1: [mtgCard('top', 'island')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('clue', 'clue_token'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'clue', abilityKey: 'solve' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.battlefield.player_1 ?? []).toHaveLength(0); // sacrificed as the cost
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves
        expect(s.fields.hand.player_1!.some(c => c.id === 'top')).toBe(true);
    });

    it('is an Artifact — Clue', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('clue', 'clue_token'), counters: { tapped: false } }], player_2: [] },
        });
        const clue = s.fields.battlefield.player_1!.find(c => c.id === 'clue')!;
        expect(clue.types).toEqual(['artifact']);
    });
});
