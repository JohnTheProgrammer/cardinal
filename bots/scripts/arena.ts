// ─── Bot arena: offer-driven bot vs the greedy baseline ──────────────────────
// Full matches through LocalMatchSession (both bots host-side, real decks).
// Prints per-seed results + winrate and per-move timing for the offer bot.
//   npx tsx scripts/arena.ts [seeds=10] [stepCap=4000]
// Deterministic per seed. NOT part of any timed tier — run manually/nightly.

import { LocalMatchSession } from '@cardinal/engine/session/index.js';
import { mtgDsl, buildMtgState, MTG_DECKS } from '@cardinal/engine/dsls/mtg/index.js';
import { greedyMtgBot } from '@cardinal/engine/simulation/mtg-greedy.js';
import { makeOfferMtgBot } from '../src/mtg-offer-bot.js';

const SEEDS = Number(process.argv[2] ?? 10);
const P1 = 'player_1'; // offer bot
const P2 = 'player_2'; // greedy baseline

let offerWins = 0, greedyWins = 0, draws = 0;
const moveTimes: number[] = [];

for (let i = 0; i < SEEDS; i++) {
    const seed = `arena-${i}`;
    const offerBot = makeOfferMtgBot();
    const timedOfferBot: typeof offerBot = (state, pid) => {
        const t0 = performance.now();
        const a = offerBot(state, pid);
        moveTimes.push(performance.now() - t0);
        return a;
    };
    // Alternate decks per seed so neither bot owns the stronger list.
    const [d1, d2] = i % 2 === 0
        ? [MTG_DECKS[0]!.cards, MTG_DECKS[1]!.cards]
        : [MTG_DECKS[1]!.cards, MTG_DECKS[0]!.cards];
    const session = new LocalMatchSession({
        dsl: mtgDsl,
        initialState: buildMtgState({ seed, decks: { [P1]: [...d1], [P2]: [...d2] } }),
        bots: { [P1]: timedOfferBot, [P2]: greedyMtgBot },
        maxBotActions: 20000,
    });
    // Both seats are bots: the constructor's drain plays the whole match.
    const view = session.seat(P1).view() as { counters: { game_over?: boolean; winner?: string }; turnState: { turnNumber: number } };
    const winner = view.counters.game_over ? view.counters.winner : undefined;
    if (winner === P1) offerWins++;
    else if (winner === P2) greedyWins++;
    else draws++;
    console.log(`${seed}: ${winner ?? `no result by drain end (turn ${view.turnState.turnNumber})`}${winner === P1 ? ' — OFFER' : winner === P2 ? ' — greedy' : ''}`);
}

moveTimes.sort((a, b) => a - b);
const mean = moveTimes.reduce((a, b) => a + b, 0) / Math.max(1, moveTimes.length);
const p95 = moveTimes[Math.floor(moveTimes.length * 0.95)] ?? 0;
console.log(`\noffer bot ${offerWins} — greedy ${greedyWins} — other ${draws}  (${SEEDS} matches, decks alternated)`);
console.log(`offer-bot move time: mean ${mean.toFixed(1)}ms, p95 ${p95.toFixed(1)}ms, max ${(moveTimes[moveTimes.length - 1] ?? 0).toFixed(1)}ms over ${moveTimes.length} moves`);
