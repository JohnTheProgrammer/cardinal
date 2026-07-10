// Per-card oracle test for Lingering Souls: casting from hand ({2}{W}) makes
// two 1/1 white flying Spirit tokens; Flashback {1}{B} (a DIFFERENT cost from
// the front side) casts the same card from the graveyard for the SAME two
// tokens, then exiles the card on RESOLUTION (not merely on cast).
import { MState, makeState, mtgCard, act } from '../../tests/harness.js';

const spirits = (s: MState, pid: string) => s.fields.battlefield[pid]!.filter(c => c.entityId === 'spirit_token_11');

describe('Lingering Souls — two Spirit tokens from hand, then flashback for a different cost', () => {
    it('cast from hand for {2}{W} creates two 1/1 white flying Spirits', () => {
        let s: MState = makeState({
            floating: { player_1: 'CCW', player_2: '' },
            hand: { player_1: [mtgCard('ls', 'lingering_souls')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ls' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        const tokens = spirits(s, 'player_1');
        expect(tokens).toHaveLength(2);
        for (const t of tokens) {
            expect(t.types).toContain('creature');
        }
        // The card itself goes to the graveyard after a normal cast (not exiled).
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ls')).toBe(true);
    });

    it('flashback costs {1}{B} — different from the {2}{W} front cost — makes two MORE Spirits, then exiles the card on resolution', () => {
        let s: MState = makeState({
            floating: { player_1: '1B', player_2: '' },
            graveyard: { player_1: [mtgCard('ls', 'lingering_souls')], player_2: [] },
        });
        // The front cost ({2}{W} = 3 mana) would not be payable with only '1B'
        // (2 mana, no W) — this only succeeds via the flashback alternate cost.
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ls', method: 'flashback' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        // Card leaves the graveyard onto the stack; NOT exiled yet (exile is a
        // resolution-time effect, per graveyardCasting.destination).
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ls')).toBe(false);
        expect(s.fields.exile.player_1!.some(c => c.id === 'ls')).toBe(false);
        expect(s.fields.stack.some(c => c.id === 'ls')).toBe(true);

        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(spirits(s, 'player_1')).toHaveLength(2);
        // NOW it's exiled (flashback resolution), not sitting in the graveyard.
        expect(s.fields.exile.player_1!.some(c => c.id === 'ls')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ls')).toBe(false);
    });

    it('flashback cannot be paid with the front-side mana alone if it lacks black (cost is genuinely different)', () => {
        const s: MState = makeState({
            floating: { player_1: 'CCW', player_2: '' }, // exactly the FRONT cost, no black
            graveyard: { player_1: [mtgCard('ls', 'lingering_souls')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ls', method: 'flashback' });
        expect(cast.error).toBeDefined();
    });
});
