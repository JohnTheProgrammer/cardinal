// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe('Prismatic Ending — Converge: exile target nonland permanent if its MV ≤ colors of mana spent', () => {
    const onField = (id: string, entityId: string) => ({ ...mtgCard(id, entityId), counters: {} });

    it('one color spent (X=1 paid all in W) fizzles against an MV-2 permanent; two colors spent exiles it', () => {
        const build = (float: string) => makeState({
            floating: { player_1: float, player_2: '' },
            hand: { player_1: [mtgCard('pe', 'prismatic_ending')], player_2: [] },
            battlefield: { player_1: [], player_2: [onField('rock', 'mind_stone')] }, // MV 2
        });
        // X=1, paid WW (one color, W) → colorsSpent=1 < MV 2 → no exile.
        let s = build('WWW'); // {1}{W} announced as X=1 → cost = 1 generic + W = "1W"; pay with WW covers it (1 generic paid by a W)
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'pe', targets: ['rock'], x: 1 }).state;
        expect(s.fields.stack[0]!.counters!.colorsSpent).toBe(1);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'rock')).toBe(true); // survives — MV 2 > 1 color

        // X=1, paid with 1 generic from U + the W pip (two DISTINCT colors) → colorsSpent=2 ≥ MV 2 → exiled.
        let t = build('UW');
        t = act(t, 'CAST_SPELL', 'player_1', { cardId: 'pe', targets: ['rock'], x: 1 }).state;
        expect(t.fields.stack[0]!.counters!.colorsSpent).toBe(2);
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(t.fields.battlefield.player_2!.some(c => c.id === 'rock')).toBe(false); // exiled
        expect(t.fields.exile.player_2!.some(c => c.id === 'rock')).toBe(true);
    });

    it('exile bypasses indestructible (Prismatic Ending never destroys), but never targets a land', () => {
        // The One Ring: MV 4, printed indestructible. X=4 paid in four
        // distinct colors → colorsSpent=4 ≥ MV 4 → exiled despite indestructible.
        let s = makeState({
            floating: { player_1: 'WUBRGGGG', player_2: '' }, // {4}{W} announced as X=4 → cost "4W"; WUBR pay the 4 generic (one per color) + a spare W for the pip
            hand: { player_1: [mtgCard('pe', 'prismatic_ending')], player_2: [] },
            battlefield: { player_1: [], player_2: [onField('ring', 'the_one_ring')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'pe', targets: ['ring'], x: 4 });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.stack[0]!.counters!.colorsSpent).toBeGreaterThanOrEqual(4);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'ring')).toBe(false); // exiled — indestructible didn't help
        expect(s.fields.exile.player_2!.some(c => c.id === 'ring')).toBe(true);

        const land = makeState({
            floating: { player_1: 'W', player_2: '' },
            hand: { player_1: [mtgCard('pe', 'prismatic_ending')], player_2: [] },
            battlefield: { player_1: [], player_2: [{ ...mtgCard('mtn', 'mountain'), counters: {} }] },
        });
        expect(act(land, 'CAST_SPELL', 'player_1', { cardId: 'pe', targets: ['mtn'], x: 0 }).error).toBeDefined();
    });
});
