// Per-card oracle test: Paradoxical Outcome — "Return any number of target
// nonland, nontoken permanents you control to their owners' hands. Draw a
// card for each card returned to your hand this way."
import { makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe('Paradoxical Outcome', () => {
    it('bounces any number of chosen nonland, nontoken permanents you control and draws one card per permanent bounced', () => {
        let s = makeState({
            floating: { player_1: '111U', player_2: '' },
            hand: { player_1: [mtgCard('po', 'paradoxical_outcome')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('mind', 'mind_stone'), readyCreature('bear', 'grizzly_bears')],
                player_2: [],
            },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'po', targets: ['mind', 'bear'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mind' || c.id === 'bear')).toBe(false);
        expect(s.fields.hand.player_1!.some(c => c.id === 'mind')).toBe(true);
        expect(s.fields.hand.player_1!.some(c => c.id === 'bear')).toBe(true);
        // Two permanents returned this way -> two cards drawn.
        expect(s.fields.hand.player_1!.filter(c => c.id === 'd1' || c.id === 'd2')).toHaveLength(2);
    });

    it('rejects lands and tokens as targets, and returns nothing/draws nothing when zero targets are chosen', () => {
        let s = makeState({
            floating: { player_1: '111U', player_2: '' },
            hand: { player_1: [mtgCard('po', 'paradoxical_outcome')], player_2: [] },
            battlefield: {
                player_1: [
                    readyCreature('isl', 'island'),
                    { ...readyCreature('tok', 'myr_token'), isToken: true },
                ],
                player_2: [],
            },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'po', targets: ['isl'] }).error).toBeDefined();
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'po', targets: ['tok'] }).error).toBeDefined();

        // Zero targets is legal ("any number", including none) — no bounce, no draw.
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'po', targets: [] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1')).toBe(false);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'isl')).toBe(true);
    });

    // BUG FOUND & FIXED (card-local, cards/paradoxical_outcome/card.ts): the
    // pre-existing draft of this test asserted the caster draws for EVERY
    // target returned, even one that lands in an OPPONENT's hand (a stolen
    // permanent you control but don't own). Oracle text is explicit: "Draw a
    // card for each card returned to YOUR hand this way" — a card that goes
    // to its owner's (not your) hand must not count. resolveEffect's
    // `returned` counter incremented unconditionally per moveEntity, ignoring
    // which player's hand it actually landed in; fixed to only count returns
    // where `owner === controllerId`.
    it('returns a STOLEN (controlled-not-owned) permanent to its OWNER\'s hand, not the controller\'s — and does NOT draw for it', () => {
        let s = makeState({
            floating: { player_1: '111U', player_2: '' },
            hand: { player_1: [mtgCard('po', 'paradoxical_outcome')], player_2: [] },
            battlefield: {
                player_1: [{ ...readyCreature('stolen', 'grizzly_bears'), owner: 'player_2' }],
                player_2: [],
            },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'po', targets: ['stolen'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'stolen')).toBe(false);
        expect(s.fields.hand.player_2!.some(c => c.id === 'stolen')).toBe(true); // owner's hand
        expect(s.fields.hand.player_1!.some(c => c.id === 'stolen')).toBe(false);
        // The CASTER (player_1) does NOT draw — the card never reached their own hand.
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1')).toBe(false);
        expect(s.fields.deck.player_1!.some(c => c.id === 'd1')).toBe(true); // library untouched
    });

    // BATCHED (per this task's test convention): a mixed target set — two
    // permanents the caster OWNS plus one they merely CONTROL (stolen) — must
    // draw exactly 2 (only the own-hand returns), not 3 (every return) and
    // not 1 (only counting one arbitrarily).
    it('BATCHED: draw count exactly matches the number returned to the CASTER\'s own hand — 2 owned + 1 stolen draws exactly 2', () => {
        let s = makeState({
            floating: { player_1: '111U', player_2: '' },
            hand: { player_1: [mtgCard('po', 'paradoxical_outcome')], player_2: [] },
            battlefield: {
                player_1: [
                    readyCreature('mind', 'mind_stone'),
                    readyCreature('bear', 'grizzly_bears'),
                    { ...readyCreature('stolen', 'llanowar_elves'), owner: 'player_2' },
                ],
                player_2: [],
            },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'po', targets: ['mind', 'bear', 'stolen'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        // All three left the battlefield.
        expect(s.fields.battlefield.player_1!.some(c => ['mind', 'bear', 'stolen'].includes(c.id))).toBe(false);
        // Owned ones went to the caster's own hand; the stolen one went to its owner's.
        expect(s.fields.hand.player_1!.some(c => c.id === 'mind')).toBe(true);
        expect(s.fields.hand.player_1!.some(c => c.id === 'bear')).toBe(true);
        expect(s.fields.hand.player_2!.some(c => c.id === 'stolen')).toBe(true);
        expect(s.fields.hand.player_1!.some(c => c.id === 'stolen')).toBe(false);
        // Exactly 2 cards drawn (d1, d2) — NOT 3, NOT 1.
        const drawn = s.fields.hand.player_1!.filter(c => c.id === 'd1' || c.id === 'd2' || c.id === 'd3');
        expect(drawn).toHaveLength(2);
        expect(s.fields.deck.player_1!.some(c => c.id === 'd3')).toBe(true); // third stayed in library
    });
});
