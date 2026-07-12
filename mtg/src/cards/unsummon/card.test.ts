// Per-card oracle test, co-located with the card def.
// Oracle: {U} Instant — "Return target creature to its owner's hand."
import { mtgCard, makeState, readyCreature, act } from '../../tests/harness.js';

describe('Unsummon', () => {
    it("returns the target creature to its OWNER's hand", () => {
        const s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('un', 'unsummon')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'elvish_mystic')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'un', targets: ['bear'] });
        expect(cast.error).toBeUndefined();
        let t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(t.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false);
        expect(t.fields.hand.player_2!.some(c => c.id === 'bear')).toBe(true); // owner's hand, not caster's
        expect(t.fields.hand.player_1!.some(c => c.id === 'bear')).toBe(false);
    });

    it('a bounced TOKEN creature ceases to exist instead of sitting in hand (CR 111.7)', () => {
        const s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('un', 'unsummon')], player_2: [] },
            battlefield: { player_1: [], player_2: [{ ...readyCreature('tok', 'thopter_token'), isToken: true }] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'un', targets: ['tok'] });
        expect(cast.error).toBeUndefined();
        let t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(t.fields.battlefield.player_2!.some(c => c.id === 'tok')).toBe(false);
        expect(t.fields.hand.player_2!.some(c => c.id === 'tok')).toBe(false); // gone, not parked in hand
    });

    it('rejects a target that is not a creature on the battlefield', () => {
        const s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('un', 'unsummon')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('map', 'expedition_map'), counters: { tapped: false } }], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'un', targets: ['map'] }).error).toBeDefined();
    });
});
