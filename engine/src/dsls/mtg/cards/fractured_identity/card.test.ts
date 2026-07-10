// Per-card oracle test for Fractured Identity:
// "Exile target nonland permanent. Each player other than its controller
//  creates a token that's a copy of it."
import { MState, makeState, mtgCard, readyCreature, act, calculatePower } from '../../tests/harness.js';

// Resolve the sorcery off the stack. Bounded + error-checked.
const resolveSpell = (s: MState): MState => {
    for (let i = 0; i < 8 && s.fields.stack.length > 0; i++) {
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
};

describe('Fractured Identity — exile + each other player copies', () => {
    it("exiles an opponent's creature and gives YOU (the only other player) a token copy", () => {
        let s = makeState({
            floating: { player_1: 'CCCWU' }, // {3}{W}{U}
            hand: { player_1: [mtgCard('fi', 'fractured_identity')] },
            battlefield: { player_2: [readyCreature('wurm', 'worldspine_wurm')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fi', targets: ['wurm'] });
        expect(cast.error).toBeUndefined();
        s = resolveSpell(cast.state);
        // Original exiled to its owner's exile.
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'wurm')).toBe(false);
        expect(s.fields.exile.player_2!.some(c => c.id === 'wurm')).toBe(true);
        // Controller (player_2) makes NO copy; player_1 gets one.
        const p1tokens = s.fields.battlefield.player_1!.filter(c => c.entityId === 'worldspine_wurm');
        expect(p1tokens).toHaveLength(1);
        expect(s.fields.battlefield.player_2!.some(c => c.entityId === 'worldspine_wurm')).toBe(false);
        // The token is a copy — printed name/stats follow the copied permanent.
        expect(p1tokens[0]!.name).toBe('Worldspine Wurm');
        expect(calculatePower(s, p1tokens[0]!)).toBe(15);
    });

    it("targeting your OWN permanent hands the copy to the opponent, not you", () => {
        let s = makeState({
            floating: { player_1: 'CCCWU' },
            hand: { player_1: [mtgCard('fi', 'fractured_identity')] },
            battlefield: { player_1: [readyCreature('mine', 'worldspine_wurm')] },
        });
        s = resolveSpell(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fi', targets: ['mine'] }).state);
        expect(s.fields.exile.player_1!.some(c => c.id === 'mine')).toBe(true); // exiled
        // Its controller was player_1, so ONLY player_2 (the other player) copies it.
        expect(s.fields.battlefield.player_2!.filter(c => c.entityId === 'worldspine_wurm')).toHaveLength(1);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'worldspine_wurm')).toBe(false);
    });

    it('rejects a land target and an empty target', () => {
        const s = makeState({
            floating: { player_1: 'CCCWU' },
            hand: { player_1: [mtgCard('fi', 'fractured_identity')] },
            battlefield: { player_2: [{ ...mtgCard('land', 'island'), counters: { tapped: false } }] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fi', targets: ['land'] }).error).toBeDefined();
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fi', targets: [] }).error).toBeDefined();
    });

    // BATCHED (id-mint safety): two casts each mint a token-copy in their own
    // firing. The two minted tokens must carry DISTINCT instance ids (a
    // seq-only mint reading the same snapshot would collide → PLACE_ENTITY
    // throws). Two-player makeState mints one copy per cast, so drive two casts.
    it('BATCHED: two exiles mint two distinct token copies with no id collision', () => {
        let s = makeState({
            floating: { player_1: 'CCCWUCCCWU' },
            hand: { player_1: [mtgCard('fi1', 'fractured_identity'), mtgCard('fi2', 'fractured_identity')] },
            battlefield: { player_2: [readyCreature('a', 'worldspine_wurm'), readyCreature('b', 'grizzly_bears')] },
        });
        s = resolveSpell(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fi1', targets: ['a'] }).state);
        s = resolveSpell(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fi2', targets: ['b'] }).state);
        const tokens = s.fields.battlefield.player_1!.filter(c => c.entityId === 'worldspine_wurm' || c.entityId === 'grizzly_bears');
        expect(tokens).toHaveLength(2);
        expect(new Set(tokens.map(c => c.id)).size).toBe(2); // distinct ids
    });
});
