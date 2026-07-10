// Runnable end-to-end demo: simulates a full Mage vs Paladin game and prints the
// complete action delta, then the result.
//
//   npx tsc && node dist/run-simulation.js [seed]
//
import { simulateGame, formatDelta } from './simulate.js';
import { MAGE_DECK, PALADIN_DECK } from '../dsls/hearthstone/decks.js';

const seed = process.argv[2] ?? 'demo-1';

const result = simulateGame({
    seed,
    decks: { player_1: MAGE_DECK, player_2: PALADIN_DECK },
    heroPowers: { player_1: 'fireblast', player_2: 'reinforce' },
});

console.log(`Mage (player_1) vs Paladin (player_2) — seed "${seed}"\n`);
for (const line of formatDelta(result.delta)) console.log(line);

const { health } = result.finalState.counters;
console.log(`\nResult: ${result.winner} wins in ${result.turns} turns.`);
console.log(`Final health — player_1: ${health.player_1}, player_2: ${health.player_2}`);
