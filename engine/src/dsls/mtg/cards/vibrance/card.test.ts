// Per-card oracle test for Vibrance:
//   Evoke {R/G}{R/G}
//   "When this creature enters, if {R}{R} was spent to cast it, this creature
//    deals 3 damage to any target."
//   "When this creature enters, if {G}{G} was spent to cast it, search your
//    library for a land card, reveal it, put it into your hand, then shuffle.
//    You gain 2 life."
import { MState, mtgCard, makeState, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

// Resolve the whole cascade after Vibrance is cast: order any simultaneous ETB
// triggers, aim blaze at player_2, take (or decline) the bloom fetch.
const settle = (s: MState, fetchId: string | null): MState =>
    drainStack(s, (st, pc) => {
        if (pc.entityId === 'vibrance_blaze') return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'player_2' } }).state;
        if (pc.entityId === 'vibrance_fetch') return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: fetchId } }).state;
        return null;
    });

describe('Vibrance — pip-gated ETB modes + evoke', () => {
    it('evoke paying {R}{R}: deals 3 to any target, then is sacrificed', () => {
        let s = makeState({
            floating: { player_1: 'RR', player_2: '' },
            hand: { player_1: [mtgCard('vb', 'vibrance')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'vb', method: 'evoke' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → ETB triggers
        s = settle(s, null);
        expect(s.counters.health.player_2).toBe(17); // 3 damage landed
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'vb')).toBe(true); // evoke sacrifice
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'vb')).toBe(false);
    });

    it('evoke paying {G}{G}: fetch a land to hand + gain 2 life, then sacrificed', () => {
        let s = makeState({
            floating: { player_1: 'GG', player_2: '' },
            hand: { player_1: [mtgCard('vb', 'vibrance')], player_2: [] },
            deck: { player_1: [mtgCard('L', 'forest'), mtgCard('x', 'opt')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'vb', method: 'evoke' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = settle(s, 'L');
        expect(s.counters.health.player_1).toBe(22); // gained 2
        expect(s.fields.hand.player_1!.some(c => c.id === 'L')).toBe(true); // land fetched
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'vb')).toBe(true); // sacrificed
    });

    it('evoke {G}{G} with an empty land pool: the search is declined, still gain 2', () => {
        let s = makeState({
            floating: { player_1: 'GG', player_2: '' },
            hand: { player_1: [mtgCard('vb', 'vibrance')], player_2: [] },
            deck: { player_1: [mtgCard('x', 'opt')], player_2: [] }, // no land to find
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'vb', method: 'evoke' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = settle(s, null); // decline arm — no land found
        expect(s.counters.health.player_1).toBe(22); // life still gained
        expect(s.fields.hand.player_1!.some(c => c.entityId === 'opt')).toBe(false); // nothing drawn
    });

    it('HARDCAST paying {R}{R} (no evoke): blaze fires, Vibrance stays (not sacrificed)', () => {
        let s = makeState({
            floating: { player_1: 'CCCRR', player_2: '' }, // {3}{R}{R}
            hand: { player_1: [mtgCard('vb', 'vibrance')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'vb' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = settle(s, null);
        expect(s.counters.health.player_2).toBe(17); // blaze dealt 3
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'vb')).toBe(true); // no evoke sac
    });

    it('BATCHED: {R}{R}{G}{G} paid on one cast fires BOTH ETB modes (damage AND fetch)', () => {
        let s = makeState({
            floating: { player_1: 'RRGGC', player_2: '' }, // pays {3}(RG)(RG): all colored consumed
            hand: { player_1: [mtgCard('vb', 'vibrance')], player_2: [] },
            deck: { player_1: [mtgCard('L', 'forest')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'vb' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = settle(s, 'L');
        expect(s.counters.health.player_2).toBe(17); // blaze (RR mode)
        expect(s.counters.health.player_1).toBe(22); // bloom gain 2 (GG mode)
        expect(s.fields.hand.player_1!.some(c => c.id === 'L')).toBe(true); // bloom fetch
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'vb')).toBe(true); // hardcast: not sacrificed
    });

    it('neither pip pair spent: no ETB mode fires (mono-color hardcast)', () => {
        let s = makeState({
            floating: { player_1: 'CCCRG', player_2: '' }, // one R + one G — no RR, no GG
            hand: { player_1: [mtgCard('vb', 'vibrance')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'vb' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = settle(s, null);
        expect(s.counters.health.player_2).toBe(20); // no blaze
        expect(s.counters.health.player_1).toBe(20); // no bloom
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'vb')).toBe(true);
    });
});
