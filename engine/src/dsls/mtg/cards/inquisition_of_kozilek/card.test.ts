import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Inquisition of Kozilek — reveal hand, choose a nonland card MV ≤ 3 to discard', () => {
    it('lets the caster choose any nonland card with mana value 3 or less from the revealed hand', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: {
                player_1: [mtgCard('iok', 'inquisition_of_kozilek')],
                // island (land, excluded), lightning_bolt (MV1, qualifies),
                // krang_utrom_warlord (MV9, too expensive — excluded).
                player_2: [mtgCard('isl', 'island'), mtgCard('bolt', 'lightning_bolt'), mtgCard('krang', 'krang_utrom_warlord')],
            },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'iok', targets: ['player_2'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves, posts the pick choice
        expect(s.fields.pending_choices).toHaveLength(1);

        // The land isn't a legal choice.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'isl' } }).error).toBeDefined();
        // The MV9 creature isn't a legal choice either (over the MV3 cap).
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'krang' } }).error).toBeDefined();

        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bolt' } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.hand.player_2!.some(c => c.id === 'bolt')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bolt')).toBe(true);
        // The land stays in hand.
        expect(s.fields.hand.player_2!.some(c => c.id === 'isl')).toBe(true);
    });

    it('a decline (card: null) is only legal when nothing qualifies', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: {
                player_1: [mtgCard('iok', 'inquisition_of_kozilek')],
                player_2: [mtgCard('bolt', 'lightning_bolt')], // qualifies — decline must be illegal
            },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'iok', targets: ['player_2'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } }).error).toBeDefined();
    });
});
