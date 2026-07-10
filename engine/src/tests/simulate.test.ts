import { simulateGame } from '../simulation/simulate.js';
import { MAGE_DECK, PALADIN_DECK } from '../dsls/hearthstone/decks.js';

describe('simulateGame', () => {
    const decks = { player_1: MAGE_DECK, player_2: PALADIN_DECK };
    const heroPowers = { player_1: 'fireblast', player_2: 'reinforce' };

    it('has well-formed 30-card decks', () => {
        expect(MAGE_DECK).toHaveLength(30);
        expect(PALADIN_DECK).toHaveLength(30);
    });

    it('plays two decks to a decisive finish', () => {
        const res = simulateGame({ seed: 'match-1', decks, heroPowers });
        expect(res.finalState.counters.game_over).toBe(true);
        expect(['player_1', 'player_2']).toContain(res.winner);
        expect(res.turns).toBeGreaterThan(1);
        expect(res.turns).toBeLessThan(200);
        // The delta is the full action log — it must at least contain setup + play.
        expect(res.delta.some(a => a.type === 'GAME_SETUP')).toBe(true);
        expect(res.delta.some(a => a.type === 'PLAY_CARD')).toBe(true);
        // The loser is dead; the winner survives.
        const loser = res.winner === 'player_1' ? 'player_2' : 'player_1';
        expect(res.finalState.counters.health[loser]).toBeLessThanOrEqual(0);
        expect(res.finalState.counters.health[res.winner]).toBeGreaterThan(0);
    });

    it('is fully deterministic in the seed (identical delta)', () => {
        const a = simulateGame({ seed: 'match-det', decks, heroPowers });
        const b = simulateGame({ seed: 'match-det', decks, heroPowers });
        expect(a.winner).toBe(b.winner);
        expect(a.turns).toBe(b.turns);
        expect(a.delta).toEqual(b.delta);
    });

    it('reaches different outcomes across seeds (not hard-wired)', () => {
        const winners = new Set<string>();
        for (const seed of ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8']) {
            const res = simulateGame({ seed, decks, heroPowers });
            expect(res.finalState.counters.game_over).toBe(true);
            winners.add(res.winner);
        }
        expect(winners.size).toBeGreaterThan(1);
    });
});
