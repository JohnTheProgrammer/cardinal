// Per-card oracle test. "Squad {3} (...pay {3} any number of times. When this
// creature enters, create that many tokens that are copies of it.) Vigilance.
// Whenever a creature token you control enters, put a +1/+1 counter on it."
import { MState, makeState, mtgCard, act, drainStack, hasKeyword, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Securitron Squadron — Squad {3}, Vigilance, buffs entering creature tokens', () => {
    it('cast plain (no Squad payment): a vanilla 2/2 vigilance Robot, no tokens minted', () => {
        let s: MState = makeState({
            floating: { player_1: 'WC' },
            hand: { player_1: [mtgCard('sec', 'securitron_squadron')] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sec' });
        expect(r.error).toBeUndefined();
        s = r.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        const perms = s.fields.battlefield.player_1!.filter(c => c.entityId === 'securitron_squadron');
        expect(perms).toHaveLength(1); // no Squad copies
        expect(hasKeyword(s, perms[0]!, 'vigilance')).toBe(true);
        expect(calculatePower(s, perms[0]!)).toBe(2);
        expect(calculateToughness(s, perms[0]!)).toBe(2);
    });

    it('cast with Squad paid once (x=1): mints one copy token, which gets a +1/+1 counter', () => {
        let s: MState = makeState({
            floating: { player_1: 'WCCCC' }, // 1W base + {3} for one Squad payment
            hand: { player_1: [mtgCard('sec', 'securitron_squadron')] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sec', x: 1 });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.counters.floating_mana.player_1).toBe('');
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s); // squad mint + the upgrade trigger(s) resolve off the stack

        const perms = s.fields.battlefield.player_1!.filter(c => c.entityId === 'securitron_squadron');
        expect(perms).toHaveLength(2); // the original + one Squad copy
        const tokens = perms.filter(c => c.isToken === true);
        expect(tokens).toHaveLength(1);
        // "Whenever a creature token you control enters, put a +1/+1 counter on
        // it" — the entering TOKEN copy gets the counter (a 3/3 as a result).
        expect(calculatePower(s, tokens[0]!)).toBe(3);
        expect(calculateToughness(s, tokens[0]!)).toBe(3);
        expect(hasKeyword(s, tokens[0]!, 'vigilance')).toBe(true);
    });
});
