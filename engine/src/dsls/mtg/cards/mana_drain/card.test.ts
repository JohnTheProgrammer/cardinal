// Per-card oracle test for Mana Drain.
//   "Counter target spell. At the beginning of your next main phase, add an
//    amount of {C} equal to that spell's mana value."
// The delayed gift is a player-anchored dynamicOnly `drain_gift` trigger row
// that resolves off the stack (CR 603.3) at your next main phase.
// NOTE: mana_drain is also spot-checked in the wave suite
// (cube-wave-10c-staples-1-spot-checks); these add the ownership guard, the
// mv-0 case, and the BATCHED two-row collision (failing-by-design).
import { MState, mtgCard, makeState, act, passUntil, drainStack, MtgCardInstance } from '../../tests/harness.js';

const stackSpell = (id: string, entityId: string, pid: string) =>
    ({ ...mtgCard(id, entityId), counters: { controller: pid } }) as MtgCardInstance;
const giftRow = (iid: string, player: string, amount: number) =>
    ({ instanceId: iid, sourceInstanceId: player, sourceTemplateId: 'mana_drain', kind: 'trigger' as const, key: 'drain_gift', order: 0, counters: { player, amount } });

describe('Mana Drain', () => {
    it('counters the target spell and adds {C} equal to its mana value at your next main phase', () => {
        let s = makeState({
            phaseId: 'main1',
            floating: { player_1: 'UU', player_2: '' },
            hand: { player_1: [mtgCard('md', 'mana_drain')], player_2: [] },
            stack: [stackSpell('victim', 'grizzly_bears', 'player_2')], // mana value 2
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'md', targets: ['victim'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Mana Drain resolves
        expect(s.fields.stack.some(c => c.id === 'victim')).toBe(false); // countered
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'victim')).toBe(true);
        expect((s.effects ?? []).some(e => e.key === 'drain_gift' && e.counters?.player === 'player_1')).toBe(true);
        // Reach player_1's post-combat main phase — the gift resolves off the stack.
        s = passUntil(s, 'main2', 'player_1');
        s = drainStack(s);
        expect(s.counters.floating_mana.player_1).toBe('CC'); // 2 colorless, = the spell's mv
        expect((s.effects ?? []).some(e => e.key === 'drain_gift')).toBe(false); // one-shot: row consumed
    });

    it('ownership guard: an opponent\'s main phase does NOT fire the caster\'s gift', () => {
        // A gift belonging to player_1, seeded while player_2 is the active player.
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'main1', priority: 'player_2',
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [mtgCard('q1', 'island')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), giftRow('g1', 'player_1', 2)] } as MState;
        s = passUntil(s, 'main2', 'player_2'); // player_2's own main phases fire MAIN*_BEGAN
        s = drainStack(s);
        expect(s.counters.floating_mana.player_2).toBe(''); // not player_2's gift
        expect((s.effects ?? []).some(e => e.key === 'drain_gift')).toBe(true); // still armed for player_1
        s = passUntil(s, 'main1', 'player_1'); // player_1's next main → fires
        s = drainStack(s);
        expect(s.counters.floating_mana.player_1).toBe('CC');
        expect((s.effects ?? []).some(e => e.key === 'drain_gift')).toBe(false);
    });

    it('no gift is created for a zero-mana-value spell', () => {
        let s = makeState({
            phaseId: 'main1',
            floating: { player_1: 'UU', player_2: '' },
            hand: { player_1: [mtgCard('md', 'mana_drain')], player_2: [] },
            stack: [stackSpell('victim', 'lotus_petal', 'player_2')], // mana value 0
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'md', targets: ['victim'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.stack.some(c => c.id === 'victim')).toBe(false); // still countered
        expect((s.effects ?? []).some(e => e.key === 'drain_gift')).toBe(false); // no gift for mv 0
    });

    // BATCHED (spec §4.1a): two Mana Drains resolved before the same main phase
    // (mv 2 and mv 3) each create a player-anchored `drain_gift` row for
    // player_1. At the next main phase BOTH rows fire in ONE settle pass; each
    // handle now acts on THE FIRING'S OWN row (threaded via `collectTriggerFirings`),
    // not a `.find` that grabbed the first row for both — so 5 total {C} and both
    // rows consumed.
    it('BATCHED: two gifts on one main phase add the SUM of their mana values (2 + 3 = 5)', () => {
        let s = makeState({
            phaseId: 'main1',
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), giftRow('g_a', 'player_1', 2), giftRow('g_b', 'player_1', 3)] } as MState;
        s = passUntil(s, 'main2', 'player_1'); // MAIN2_BEGAN fires both rows in one pass
        s = drainStack(s);
        expect(s.counters.floating_mana.player_1).toBe('CCCCC'); // 2 + 3 = 5 colorless
        expect((s.effects ?? []).some(e => e.key === 'drain_gift')).toBe(false); // BOTH rows consumed
    });
});
