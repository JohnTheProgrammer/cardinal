import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

describe('Brain Freeze — target player mills three, Storm', () => {
    it('mills exactly three cards off the target player\'s library', () => {
        let s = makeState({
            floating: { player_1: 'CU', player_2: '' },
            hand: { player_1: [mtgCard('bf', 'brain_freeze')], player_2: [] },
            deck: { player_2: [mtgCard('d1', 'mountain'), mtgCard('d2', 'mountain'), mtgCard('d3', 'mountain'), mtgCard('d4', 'mountain')], player_1: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bf', targets: ['player_2'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.graveyard.player_2!.map(c => c.id).sort()).toEqual(['d1', 'd2', 'd3']);
        expect(s.fields.deck.player_2!.map(c => c.id)).toEqual(['d4']);
    });

    it('rejects a non-player target', () => {
        const s = makeState({
            floating: { player_1: 'CU', player_2: '' },
            hand: { player_1: [mtgCard('bf', 'brain_freeze')], player_2: [] },
            battlefield: { player_1: [], player_2: [{ ...mtgCard('creature', 'hired_claw'), counters: { tapped: false, summoningSickness: false, damage: 0 } }] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bf', targets: ['creature'] }).error).toBeDefined();
    });
});
