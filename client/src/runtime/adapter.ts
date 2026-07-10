// ─── GameAdapter: the contract a game module fulfils ─────────────────────────
// Deliberately small while the seams are still being discovered. A game
// adapter module default-exports one of these; the shell picks it (setup
// screen or ?game= URL param) and calls preload → start. Everything else —
// tables, animators, choice UIs — is the adapter's own business, built on
// core/ + runtime/. `meta` feeds the setup shell: card pool for the deck
// builder, deck rules for validation, builtin decks as starting points.

import type { Application, Container } from 'pixi.js';

/** A deck as the shell hands it to a match (plain data). */
export interface DeckChoice {
  name: string;
  cards: string[];
  /** Game-specific extras ride along (e.g. HS hero power). */
  heroPower?: string;
  /** GA material deck (two-deck games); absent for single-deck games. */
  material?: string[];
}

/** Per-match configuration from the setup shell (absent → adapter defaults). */
export interface MatchConfig {
  playerDeck?: DeckChoice;
  aiDeck?: DeckChoice;
  /** Debug scenario overrides applied to the raw initial state (see
   *  runtime/debugTools.ts) — from ?scenario= or __game.debugLoadScenario. */
  scenario?: import('./debugTools').Scenario;
  /** Present in a NETWORKED match: the socket-backed seat this client plays.
   *  When set, the adapter drives a remote match (server holds the truth) rather
   *  than an in-process LocalMatchSession. Only this seat's own player acts. */
  remote?: import('../net/remoteSeat').RemoteSeat;
  /** Networked match only: the lobby enabled consent takebacks — surface the
   *  REQUEST TAKEBACK control and honor the opponent's offers. */
  allowTakebacks?: boolean;
}

/** One entry of the buildable card pool (presentation data for the builder). */
export interface PoolCard {
  id: string;
  name: string;
  cost: string;
  type: string;
  text?: string;
}

export interface DeckRules {
  minSize: number;
  maxSize?: number;
  maxCopies: number;
  /** Cards exempt from maxCopies (MTG basic lands). */
  isUnlimited?: (cardId: string) => boolean;
}

export interface GameAdapterMeta {
  id: string;
  name: string;
  builtinDecks: DeckChoice[];
  cardPool: PoolCard[];
  deckRules: DeckRules;
  /** HS-style per-deck extras the builder should offer (empty → none). */
  heroPowers?: { id: string; name: string }[];
  /** Two-deck games (GA): the second pool + its own size/copy rules. When
   *  present the builder shows a Material Deck section editing
   *  DeckChoice.material alongside the main list. */
  materialPool?: PoolCard[];
  materialRules?: { minSize: number; maxSize: number; maxCopies: number };
  /** Engine-backed legality check (null = legal) — the DSL's validateDeck. */
  validateDeck?: (cards: string[]) => string | null;
}

export interface GameAdapter {
  meta: GameAdapterMeta;
  /** Load + GPU-warm this game's assets. Called once before start. The match
   *  `config` (when known) lets the adapter scope preload to the decks in play
   *  instead of the whole card pool — anything outside scope lazy-loads. */
  preload(app: Application, config?: MatchConfig): Promise<void>;
  /** Boot a match into `root`. The adapter owns everything inside it. */
  start(app: Application, root: Container, seed: string, config?: MatchConfig): void;
}
