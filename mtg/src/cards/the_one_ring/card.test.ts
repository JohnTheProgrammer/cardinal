// Per-card oracle test for The One Ring, co-located with card.ts.
// Oracle: Indestructible. "When The One Ring enters, if you cast it, you gain
// protection from everything until your next turn. At the beginning of your
// upkeep, you lose 1 life for each burden counter on The One Ring. {T}: Put a
// burden counter on The One Ring, then draw a card for each burden counter."
import { MState, mtgCard, makeState, act, drainStack, passUntil, mtgDsl, MtgCardInstance } from '../../tests/harness.js';

describe('The One Ring — shelter / burden / draw', () => {
    const ring = (s: MState) => s.fields.battlefield.player_1!.find(c => c.id === 'ring')!;
    const burdenRow = (src: string) =>
        ({ instanceId: `bd_${src}`, sourceInstanceId: src, sourceTemplateId: 'the_one_ring', kind: 'trigger', key: 'burden', order: 0 });

    it('is printed Indestructible (survives destroyPermanent — Abrade cannot smash it)', () => {
        expect(mtgDsl.cards!.the_one_ring!.indestructible).toBe(true);
        let s = makeState({
            floating: { player_1: '', player_2: 'UR' },
            hand: { player_1: [], player_2: [mtgCard('ab', 'abrade')] },
            battlefield: { player_1: [{ ...mtgCard('ring', 'the_one_ring'), counters: { tapped: false, burden: 0 } } as MtgCardInstance], player_2: [] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // priority → p2
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'ab', targets: ['ring'], options: ['smash'], optionTargets: { smash: ['ring'] } });
        expect(cast.error).toBeUndefined();
        s = act(cast.state, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // Abrade resolves (destroy attempt)
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ring')).toBe(true); // indestructible: still there
    });

    it('casting it grants protection from everything; the opponent cannot target you', () => {
        let s = makeState({
            floating: { player_1: 'CCCC', player_2: 'R' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('ring', 'the_one_ring')], player_2: [mtgCard('shk', 'shock')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ring' });
        expect(cast.error).toBeUndefined();
        s = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s); // shelter ETB resolves
        expect((s.effects ?? []).some(e => e.key === 'protection_everything' && e.targetId === 'player_1')).toBe(true);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // hand priority to p2
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['player_1'] }).error)
            .toMatch(/protection from everything/i);
    });

    it('the shelter does NOT fire when the Ring is not cast (reanimated: no controller stamp)', () => {
        // A hand-seeded Ring on the battlefield never carried a cast-time
        // `controller` stamp — the "if you cast it" guard means no protection.
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('ring', 'the_one_ring'), counters: { tapped: false, burden: 0 } } as MtgCardInstance], player_2: [] },
        });
        expect((s.effects ?? []).some(e => e.key === 'protection_everything')).toBe(false);
        expect(ring(s).counters!.controller).toBeUndefined();
    });

    it('{T}: adds a burden counter, then draws a card for EACH burden counter (scales)', () => {
        // Seed the Ring already bearing 2 burden counters → tap draws 3.
        let s = makeState({
            deck: { player_1: ['d1', 'd2', 'd3', 'd4'].map(id => mtgCard(id, 'island')), player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('ring', 'the_one_ring'), counters: { tapped: false, burden: 2 } } as MtgCardInstance], player_2: [] },
        });
        const a = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ring', abilityKey: 'delve_deep' });
        expect(a.error).toBeUndefined();
        s = a.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves
        s = drainStack(s);
        expect(ring(s).counters!.burden).toBe(3);        // one more counter
        expect(s.fields.hand.player_1!).toHaveLength(3); // drew for all 3 burdens
        expect(ring(s).counters!.tapped).toBe(true);
    });

    it('a fresh Ring taps for exactly one draw (burden 0 → 1)', () => {
        let s = makeState({
            deck: { player_1: ['d1', 'd2'].map(id => mtgCard(id, 'island')), player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('ring', 'the_one_ring'), counters: { tapped: false, burden: 0 } } as MtgCardInstance], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ring', abilityKey: 'delve_deep' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        expect(ring(s).counters!.burden).toBe(1);
        expect(s.fields.hand.player_1!).toHaveLength(1);
    });

    it('at your upkeep you lose 1 life per burden counter (scales); zero burdens → no loss', () => {
        const withBurden = (n: number) => {
            let s = makeState({
                deck: {
                    player_1: Array.from({ length: 8 }, (_, i) => mtgCard(`d${i}`, 'island')),
                    player_2: Array.from({ length: 8 }, (_, i) => mtgCard(`q${i}`, 'island')),
                },
                battlefield: { player_1: [{ ...mtgCard('ring', 'the_one_ring'), counters: { tapped: false, burden: n } } as MtgCardInstance], player_2: [] },
            });
            s = { ...s, effects: [...(s.effects ?? []), burdenRow('ring')] } as MState;
            // Cross to p1's NEXT upkeep (turn 4); the burden trigger bites there.
            s = passUntil(s, 'main1', 'player_2');
            s = passUntil(s, 'main1', 'player_1');
            return s.counters.health.player_1;
        };
        expect(withBurden(3)).toBe(17); // lost 3
        expect(withBurden(0)).toBe(20); // guard n>0: no life loss, no crash
    });
});
