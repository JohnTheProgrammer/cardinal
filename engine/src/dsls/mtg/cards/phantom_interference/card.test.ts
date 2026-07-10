// Per-card oracle test for Phantom Interference. Shared driver + toolkit come
// from the MTG test harness barrel; see src/dsls/mtg/tests/harness.ts.
// (The central spree suite covers the combined spirit+counter cast and the
//  CR 608.2b whole-spell fizzle; this file adds the pay arm, batched minting,
//  and totality.)
import { mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Phantom Interference — spree modes, the pay-{2} arm, and batched tokens', () => {
    it('spirit mode alone (min 1 satisfied): mints one 2/2 flying Spirit, no counter choice', () => {
        let s = makeState({
            floating: { player_1: 'UUUU' }, // {U} + {3}
            hand: { player_1: [mtgCard('pi', 'phantom_interference')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'pi', targets: [], options: ['spirit'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'spirit_token')).toHaveLength(1);
        expect(s.fields.pending_choices.some(c => c.entityId === 'pay_or_counter')).toBe(false);
    });

    it('counter mode: the spell\'s controller PAYS {2} → the spell is not countered and resolves', () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: 'UU', player_2: 'RCC' }, // p2: R for Shock + {2} to pay
            hand: { player_1: [mtgCard('pi', 'phantom_interference')], player_2: [mtgCard('sh', 'shock')] },
        });
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'sh', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'pi', targets: ['sh'], options: ['counter'], optionTargets: { counter: ['sh'] } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // phantom resolves → pay_or_counter
        expect(s.fields.pending_choices.some(c => c.entityId === 'pay_or_counter')).toBe(true);
        const pay = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: true } });
        expect(pay.error).toBeUndefined();
        s = drainStack(pay.state);
        expect(s.counters.health.player_1).toBe(18); // Shock survived the counter and dealt 2
    });

    it('counter mode: the controller declines → the spell is countered (no damage)', () => {
        let s = makeState({
            activePlayerId: 'player_2',
            floating: { player_1: 'UU', player_2: 'R' },
            hand: { player_1: [mtgCard('pi', 'phantom_interference')], player_2: [mtgCard('sh', 'shock')] },
        });
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'sh', targets: ['player_1'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'pi', targets: ['sh'], options: ['counter'], optionTargets: { counter: ['sh'] } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const decline = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { pay: false } });
        expect(decline.error).toBeUndefined();
        s = drainStack(decline.state);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'sh')).toBe(true); // countered
        expect(s.counters.health.player_1).toBe(20);
    });

    it('BATCHED: two Phantoms both in spirit mode mint two DISTINCT Spirit tokens', () => {
        let s = makeState({
            floating: { player_1: 'UUUUUUUU' },
            hand: { player_1: [mtgCard('pi1', 'phantom_interference'), mtgCard('pi2', 'phantom_interference')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'pi1', targets: [], options: ['spirit'] }).state;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'pi2', targets: [], options: ['spirit'] }).state;
        s = drainStack(s);
        const tokens = s.fields.battlefield.player_1!.filter(c => c.entityId === 'spirit_token');
        expect(tokens).toHaveLength(2);
        expect(new Set(tokens.map(c => c.id)).size).toBe(2); // distinct ids — no mint collision
    });

    it('totality: bare {U} (no mode) is rejected, and counter mode demands its target', () => {
        const s = makeState({
            floating: { player_1: 'UUUUU' },
            hand: { player_1: [mtgCard('pi', 'phantom_interference')] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'pi', targets: [] }).error).toMatch(/at least 1/i);
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'pi', targets: [], options: ['counter'] }).error).toMatch(/requires 1 target/i);
    });
});
