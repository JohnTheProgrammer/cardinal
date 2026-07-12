// Per-card oracle test, co-located with the card def. Remand: "Counter
// target spell. If that spell is countered this way, put it into its owner's
// hand instead of into that player's graveyard. Draw a card." — {1}{U} instant.
import { MState, makeState, mtgCard, act } from '../../tests/harness.js';

describe('Remand', () => {
    it("counters the target spell into its OWNER'S HAND (not the graveyard), and draws a card", () => {
        let s = makeState({
            priority: 'player_2',
            floating: { player_1: 'UU', player_2: 'R' },
            hand: { player_1: [mtgCard('rm', 'remand')], player_2: [mtgCard('bolt', 'lightning_bolt')] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        // p2 casts a spell that goes onto the stack.
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.stack).toHaveLength(1);

        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // pass to p1
        const remandCast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'rm', targets: ['bolt'] });
        expect(remandCast.error).toBeUndefined();
        s = remandCast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Remand resolves: counters Bolt into hand, draws

        expect(s.fields.stack).toHaveLength(0);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bolt')).toBe(false); // NOT the graveyard
        expect(s.fields.hand.player_2!.some(c => c.id === 'bolt')).toBe(true); // owner's hand
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1')).toBe(true); // Remand's caster drew
    });
});
