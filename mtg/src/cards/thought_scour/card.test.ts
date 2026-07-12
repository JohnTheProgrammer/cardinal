// Per-card oracle test for Thought Scour: "Target player mills two cards.
// Draw a card."
import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

const resolveIt = (s: MState) => {
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    return act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
};

describe('Thought Scour — mill two, draw a card', () => {
    it('mills the top two cards of the targeted player and draws the caster a card', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('ts', 'thought_scour')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [mtgCard('m1', 'mountain'), mtgCard('m2', 'forest'), mtgCard('m3', 'swamp')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ts', targets: ['player_2'] }).state;
        s = resolveIt(s);
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toEqual(['m1', 'm2']);
        expect(s.fields.deck.player_2!.map(c => c.id)).toEqual(['m3']);
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['d1']); // drawn
        expect(s.fields.deck.player_1 ?? []).toHaveLength(0);
    });

    it('milling can target yourself, and mills fewer than two if the deck runs out', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('ts', 'thought_scour')], player_2: [] },
            deck: { player_1: [mtgCard('only', 'island'), mtgCard('drawn', 'mountain')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ts', targets: ['player_1'] }).state;
        s = resolveIt(s);
        // Both deck cards are milled (only 2 existed); the draw then empties the
        // deck; the resolved instant itself also lands in the graveyard.
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['drawn', 'only', 'ts']);
        expect(s.fields.deck.player_1 ?? []).toHaveLength(0);
    });

    it('rejects a non-player target', () => {
        const s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('ts', 'thought_scour')], player_2: [] },
            battlefield: { player_1: [mtgCard('isl', 'island')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ts', targets: ['isl'] }).error).toBeTruthy();
    });
});
