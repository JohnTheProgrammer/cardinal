import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

describe('Ancestral Recall — target player draws three', () => {
    it('the caster draws three cards off their own library', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island'), mtgCard('d4', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('ar', 'ancestral_recall')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ar', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['d1', 'd2', 'd3']);
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['d4']);
    });

    it('can be targeted at the opponent, who draws instead', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            deck: { player_2: [mtgCard('e1', 'mountain'), mtgCard('e2', 'mountain'), mtgCard('e3', 'mountain')], player_1: [] },
            hand: { player_1: [mtgCard('ar', 'ancestral_recall')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ar', targets: ['player_2'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_2!).toHaveLength(3);
        expect(s.fields.deck.player_2!).toHaveLength(0);
    });

    it('rejects a target that is not a player', () => {
        const s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('ar', 'ancestral_recall')], player_2: [] },
            battlefield: { player_1: [], player_2: [{ ...mtgCard('creature', 'hired_claw'), counters: { tapped: false, summoningSickness: false, damage: 0 } }] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ar', targets: ['creature'] }).error).toBeDefined();
    });
});
