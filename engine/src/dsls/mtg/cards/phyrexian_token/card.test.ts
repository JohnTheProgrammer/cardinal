// Per-card oracle test, co-located with the card def. Phyrexian Token has no
// printed oracle text of its own (Scryfall token stub) — it's the back face
// of Incubator ("Incubate X" mints an Incubator token carrying X as a `plus1`
// counter; "{2}: Transform this token. It becomes an N/N Phyrexian artifact
// creature" — N = the counters carried across the transform). Cross-verified
// against the minting card, incubator_token (Sunfall's "Incubate X").
import { makeState, mtgCard, act, calculatePower, calculateToughness, instanceColors, currentTypes } from '../../tests/harness.js';

describe('Phyrexian token — 0/0 base; the Incubator transform stamps its size via carried +1/+1 counters', () => {
    it('transforming a 3-counter Incubator yields a 3/3 colorless Phyrexian artifact creature', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            battlefield: {
                player_1: [{ ...mtgCard('inc', 'incubator_token'), counters: { plus1: 3 } }],
                player_2: [],
            },
        });
        const activate = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'inc', abilityKey: 'hatch' });
        expect(activate.error).toBeUndefined();
        s = activate.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves off the stack
        const perm = s.fields.battlefield.player_1!.find(c => c.id === 'inc')!;
        expect(perm.entityId).toBe('phyrexian_token'); // transformed
        expect(perm.counters?.plus1).toBe(3); // the counter carried across the flip
        expect(calculatePower(s, perm)).toBe(3); // 0 base + 3 carried counters
        expect(calculateToughness(s, perm)).toBe(3);
        expect(instanceColors(perm)).toEqual([]); // colorless
        expect([...currentTypes(s, perm)].sort()).toEqual(['artifact', 'creature']);
    });

    it('with zero counters carried, the Phyrexian is a vanilla 0/0 (dies to state-based actions)', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            battlefield: { player_1: [{ ...mtgCard('inc', 'incubator_token'), counters: {} }], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'inc', abilityKey: 'hatch' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves off the stack
        // A 0-toughness creature can't survive an SBA sweep.
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'inc')).toBe(false);
    });
});
