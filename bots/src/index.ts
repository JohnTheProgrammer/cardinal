// ─── @cardinal/bots — THE product-facing bot surface ─────────────────────────
// A bot that selects among the host's enumerated offers is a CLIENT of the
// session API (a peer of the browser client), not part of the rules engine —
// hence its own workspace. Hosts (browser client, server) import their
// opponents from HERE and only here.
//
// The greedy baselines are RE-EXPORTED from engine/src/simulation, not moved:
// they double as the engine's own self-play TEST DRIVERS (soundness suite,
// enumeration tests, session tests), and moving them would hand the engine's
// test suite a dependency on a package that depends on the engine. One file,
// two roles, one product-facing name. When the offer bot reaches arena parity
// (scripts/arena.ts is the gate), the DEFAULT below flips — no host changes.

export { makeOfferMtgBot, offerMtgBot, evaluateMtg, rolloutToQuiescence, type OfferBotOpts } from './mtg-offer-bot.js';
export { greedyMtgBot } from '@cardinal/engine/simulation/mtg-greedy.js';
export { greedyHearthstoneBot } from '@cardinal/engine/simulation/greedy.js';

// The DEFAULT opponents hosts should reach for (flip here on arena parity):
export { greedyMtgBot as defaultMtgBot } from '@cardinal/engine/simulation/mtg-greedy.js';
export { greedyHearthstoneBot as defaultHearthstoneBot } from '@cardinal/engine/simulation/greedy.js';
