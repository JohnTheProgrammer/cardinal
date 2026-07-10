// Per-card oracle test for Witherbloom Apprentice — "Magecraft — Whenever you
// cast or copy an instant or sorcery spell, each opponent loses 1 life and you
// gain 1 life." A SPELL_CAST trigger filtered to instant/sorcery. Cast the
// apprentices through the real path so their trigger rows register (a
// hand-built board never runs registerPrintedAbilities).
import { mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Witherbloom Apprentice — magecraft drain on instant/sorcery casts', () => {
    it('BATCHED: two apprentices both drain on one instant cast (opp -2, you +2)', () => {
        let s = makeState({
            floating: { player_1: 'BBGGR', player_2: '' },
            hand: {
                player_1: [mtgCard('a1', 'witherbloom_apprentice'), mtgCard('a2', 'witherbloom_apprentice'), mtgCard('bolt', 'lightning_bolt')],
                player_2: [],
            },
        });
        // Resolve both apprentices onto the battlefield (registers each magecraft row).
        for (const id of ['a1', 'a2']) {
            const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: id });
            expect(cast.error).toBeUndefined();
            s = cast.state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        }
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'witherbloom_apprentice')).toHaveLength(2);

        // Cast an instant at the opponent: both magecraft triggers fire in one batch.
        const bolt = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['player_2'] });
        expect(bolt.error).toBeUndefined();
        s = drainStack(bolt.state);
        // 2 magecraft drains + Bolt's 3: opponent 20 - 2 - 3 = 15.
        expect(s.counters.health.player_2).toBe(15);
        // Controller gained 1 per apprentice.
        expect(s.counters.health.player_1).toBe(22);
    });

    it('does not trigger on a creature spell (wrong class)', () => {
        let s = makeState({
            floating: { player_1: 'BGG', player_2: '' },
            hand: { player_1: [mtgCard('a1', 'witherbloom_apprentice'), mtgCard('birds', 'birds_of_paradise')], player_2: [] },
        });
        let cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'a1' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;

        cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'birds' }); // a creature spell
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.counters.health.player_2).toBe(20); // no drain
        expect(s.counters.health.player_1).toBe(20); // no gain
    });
});
