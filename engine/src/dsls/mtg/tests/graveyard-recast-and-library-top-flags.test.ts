// Proves the `graveyardRecast` and `castFromLibraryTop` behavior flags are
// GENERIC: a synthetic card carrying either flag gets the mechanic with ZERO
// core edits (no entityId anywhere in actions.ts/utils.ts). See the debt-ledger
// bucket (b) in docs/patterns.md — this is the acceptance evidence for retiring
// the Lurrus/Serra/Bolas's-Citadel hardcodes.
import { MState, mtgCard, makeState, readyCreature, act, availableActions, mtgDsl, MtgCardDef, MtgCardInstance } from './harness.js';

describe('graveyardRecast + castFromLibraryTop flags (generic, no entityId)', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    // Synthetic permanents controlling MV precisely via `manaCost`.
    const perm = (id: string, mana: string): MtgCardDef => ({ id, name: id, types: ['creature'], manaCost: mana, power: 1, toughness: 1 });

    beforeAll(() => {
        // A recaster with an MV cap of 4 — DISTINCT from Lurrus (2) and Serra (3),
        // so a passing test can only mean the cap is read from the flag.
        mtgDsl.cards!.syn_recaster = { id: 'syn_recaster', name: 'Synthetic Recaster', types: ['creature'], power: 2, toughness: 2, graveyardRecast: { method: 'echorecast', maxManaValue: 4 } };
        // A second, independent recaster (cap 1, own method) for the batched
        // two-source latch-independence test.
        mtgDsl.cards!.syn_recaster2 = { id: 'syn_recaster2', name: 'Synthetic Recaster II', types: ['creature'], power: 2, toughness: 2, graveyardRecast: { method: 'twinrecast', maxManaValue: 1 } };
        // A library-top caster (life = MV, method 'topcast').
        mtgDsl.cards!.syn_libtop = { id: 'syn_libtop', name: 'Synthetic Library Top', types: ['artifact'], castFromLibraryTop: { method: 'topcast', costMode: 'life' } };
        mtgDsl.cards!.syn_mv1 = perm('syn_mv1', '1');
        mtgDsl.cards!.syn_mv4 = perm('syn_mv4', '4');
        mtgDsl.cards!.syn_mv5 = perm('syn_mv5', '5');
        mtgDsl.cards!.syn_instant = { id: 'syn_instant', name: 'Synthetic Instant', types: ['instant'], manaCost: '1', resolveEffect: () => [] };
    });
    afterAll(() => {
        for (const k of ['syn_recaster', 'syn_recaster2', 'syn_libtop', 'syn_mv1', 'syn_mv4', 'syn_mv5', 'syn_instant']) delete mtgDsl.cards![k];
    });

    it('a synthetic graveyardRecast card offers, MV-gates, casts, and latches — its own MV cap (4), zero core edits', () => {
        let s: MState = makeState({
            floating: { player_1: 'CCCC', player_2: '' },
            graveyard: { player_1: [mtgCard('gy4', 'syn_mv4'), mtgCard('gy5', 'syn_mv5'), mtgCard('gyi', 'syn_instant'), mtgCard('gy1', 'syn_mv1')], player_2: [] },
            battlefield: { player_1: [readyCreature('rec', 'syn_recaster')], player_2: [] },
        });

        // ENUMERATION offers the MV4 permanent under the synthetic method (Lurrus's
        // cap-2 / Serra's cap-3 would both refuse it — the offer proves the cap is
        // read from the flag), and does NOT offer the MV5 permanent or the instant.
        const offers = availableActions(mtgDsl, s, 'player_1').filter(a => a.type === 'CAST_SPELL' && (a.payload as { method?: string }).method === 'echorecast');
        const offered = offers.map(a => (a.payload as { cardId: string }).cardId);
        expect(offered).toContain('gy4');
        expect(offered).toContain('gy1');
        expect(offered).not.toContain('gy5'); // MV5 > cap 4
        expect(offered).not.toContain('gyi'); // non-permanent

        // GUARD enforces the cap and permanents-only for a hand-built announce.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'gy5', method: 'echorecast' }).error).toMatch(/mana value greater than 4/i);
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'gyi', method: 'echorecast' }).error).toMatch(/not a permanent/i);

        // CASTING works: the MV4 permanent pays its normal cost (4 generic) and
        // resolves onto the battlefield.
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gy4', method: 'echorecast' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.counters.floating_mana.player_1).toBe(''); // 4 generic spent
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'gy4')).toBe(true);

        // LATCH blocks a second recast this turn (the once-per-turn `activations_echorecast`).
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'gy1', method: 'echorecast' }).error).toMatch(/already been used/i);
    });

    it('two synthetic recasters each keep an INDEPENDENT once-per-turn latch (batched two-source)', () => {
        let s: MState = makeState({
            floating: { player_1: 'CC', player_2: '' },
            graveyard: { player_1: [mtgCard('a', 'syn_mv1'), mtgCard('b', 'syn_mv1')], player_2: [] },
            battlefield: { player_1: [readyCreature('r1', 'syn_recaster'), readyCreature('r2', 'syn_recaster2')], player_2: [] },
        });
        // Both recasters offer their OWN method for the MV1 permanent in one snapshot.
        const methods = new Set(availableActions(mtgDsl, s, 'player_1')
            .filter(a => a.type === 'CAST_SPELL' && (a.payload as { cardId?: string }).cardId === 'a')
            .map(a => (a.payload as { method?: string }).method));
        expect(methods.has('echorecast')).toBe(true);
        expect(methods.has('twinrecast')).toBe(true);

        // Spend recaster #1's latch (resolve the recast off the stack — a
        // permanent spell is sorcery-speed, so the stack must clear first).
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'a', method: 'echorecast' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'a')).toBe(true);
        // #1's latch is spent, but #2's is untouched (independent counters).
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'b', method: 'echorecast' }).error).toMatch(/already been used/i);
        const r2 = act(s, 'CAST_SPELL', 'player_1', { cardId: 'b', method: 'twinrecast' });
        expect(r2.error).toBeUndefined();
        s = r2.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'b')).toBe(false); // moved to stack
        // And now #2's latch is spent too — no further recast either way.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(availableActions(mtgDsl, s, 'player_1').some(a => a.type === 'CAST_SPELL'
            && ((a.payload as { method?: string }).method === 'echorecast' || (a.payload as { method?: string }).method === 'twinrecast'))).toBe(false);
    });

    it('a synthetic castFromLibraryTop card casts the top of the library for life equal to its mana value', () => {
        let s: MState = makeState({
            health: { player_1: 20, player_2: 20 },
            deck: { player_1: [mtgCard('top', 'syn_mv4'), mtgCard('next', 'syn_mv1')], player_2: [] },
            battlefield: { player_1: [onField('lib', 'syn_libtop', { tapped: false })], player_2: [] },
        });
        // Only the TOP card is castable this way; a deeper card is refused.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'next', method: 'topcast' }).error).toMatch(/top card/i);
        // Cast the MV4 top for 4 life, no mana.
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'top', method: 'topcast' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.counters.health.player_1).toBe(16); // paid life == MV 4
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'top')).toBe(true);
    });
});
