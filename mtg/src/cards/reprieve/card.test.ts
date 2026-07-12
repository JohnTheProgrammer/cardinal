// Per-card oracle test, co-located with the card def. Reprieve: "Return
// target spell to its owner's hand. Draw a card." — {1}{W} instant.
//
// DIVERGENCE FIXED: card.ts originally reused the shared `targetStackSpell()`
// helper (built for the counterspell suite) for validateTargets. That helper
// rejects "can't be countered" spells (uncounterable / cantBeCountered /
// grantsUncounterable) — but Reprieve is a RETURN, not a counter (its own
// resolveEffect comment already said "works through can't be countered"), so
// the validateTargets contradicted the resolveEffect and real Magic rulings:
// a spell that can't be countered CAN still be bounced by Reprieve. Fixed by
// giving Reprieve its own validateTargets that only rejects targeting a
// non-spell stack object (an ability), not "can't be countered" spells.
import { MState, makeState, mtgCard, act } from '../../tests/harness.js';

describe('Reprieve', () => {
    it('bounces the target spell to its owner\'s hand (not a counter — no graveyard trip) and draws a card', () => {
        let s = makeState({
            priority: 'player_2',
            floating: { player_1: 'WW', player_2: 'R' },
            hand: { player_1: [mtgCard('rp', 'reprieve')], player_2: [mtgCard('bolt', 'lightning_bolt')] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['player_1'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;

        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // pass to p1
        const rpCast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'rp', targets: ['bolt'] });
        expect(rpCast.error).toBeUndefined();
        s = rpCast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Reprieve resolves

        expect(s.fields.stack).toHaveLength(0);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bolt')).toBe(false);
        expect(s.fields.hand.player_2!.some(c => c.id === 'bolt')).toBe(true);
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1')).toBe(true);
    });

    it("can target a spell that CAN'T BE COUNTERED (Hexing Squelcher) — Reprieve isn't countering it", () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            floating: { player_1: 'WW', player_2: 'RR' },
            hand: { player_1: [mtgCard('rp', 'reprieve')], player_2: [mtgCard('hs', 'hexing_squelcher')] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'hs' });
        expect(cast.error).toBeUndefined();
        s = cast.state;

        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // pass to p1
        const rpCast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'rp', targets: ['hs'] });
        expect(rpCast.error).toBeUndefined(); // NOT rejected as "can't be countered"
        s = rpCast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Reprieve resolves

        expect(s.fields.stack).toHaveLength(0);
        expect(s.fields.hand.player_2!.some(c => c.id === 'hs')).toBe(true); // bounced back
    });
});
