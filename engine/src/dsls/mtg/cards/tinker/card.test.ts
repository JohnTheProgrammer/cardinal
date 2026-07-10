// Per-card oracle test, co-located with the card def.
// Oracle: "As an additional cost to cast this spell, sacrifice an artifact.
// Search your library for an artifact card, put that card onto the
// battlefield, then shuffle." Mirrors Natural Order's sacrifice+search shape
// (natural_order/card.test.ts) but the additional cost is TYPE artifact, and
// the found card goes straight to the battlefield (not hand).
import { makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe('Tinker', () => {
    it('cannot be cast without any artifact to sacrifice', () => {
        const s = makeState({
            floating: { player_1: 'CCU' },
            hand: { player_1: [mtgCard('tk', 'tinker')] },
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')] }, // no artifact at all
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tk' });
        expect(cast.error).toBeTruthy();
    });

    it('rejects a non-artifact permanent as the sacrifice', () => {
        const s = makeState({
            floating: { player_1: 'CCU' },
            hand: { player_1: [mtgCard('tk', 'tinker')] },
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tk', payment: { sacrifice: ['bear'] } });
        expect(cast.error).toBeTruthy();
    });

    it('sacrifices the chosen artifact and puts a found artifact card DIRECTLY onto the battlefield', () => {
        let s = makeState({
            floating: { player_1: 'CCU' },
            hand: { player_1: [mtgCard('tk', 'tinker')] },
            battlefield: { player_1: [{ ...mtgCard('junk', 'sol_ring'), counters: { tapped: false } }] },
            deck: { player_1: [mtgCard('bear2', 'grizzly_bears'), mtgCard('sr2', 'sol_ring')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tk', payment: { sacrifice: ['junk'] } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'junk')).toBe(true); // sacrificed as the ADDITIONAL COST, pre-resolution
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Tinker resolves -> posts the search choice

        const bad = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'bear2' } });
        expect(bad.error).toBeTruthy(); // creature card doesn't match "an artifact card"

        const good = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'sr2' } });
        expect(good.error).toBeUndefined();
        s = good.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'sr2')).toBe(true); // onto the battlefield
        expect(s.fields.hand.player_1!.some(c => c.id === 'sr2')).toBe(false); // NOT into hand
    });
});
