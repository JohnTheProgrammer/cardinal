// ─── Game registry ───────────────────────────────────────────────────────────
// One entry per hostable game: how to validate a submitted deck and how to
// stand up a LocalMatchSession from the seated decks. The server is otherwise
// game-agnostic — it just streams each seat's JSON. MTG is wired now; adding
// Hearthstone/Grand Archive is a matter of another entry (buildHearthstoneState
// / buildGrandArchiveState already exist in the engine).

import { LocalMatchSession } from '../../engine/src/session/index.js';
import {
  mtgDsl,
  buildMtgState,
  validateMtgDeck,
} from '../../engine/src/dsls/mtg/index.js';
import {
  hearthstoneDsl,
  buildHearthstoneState,
  validateHearthstoneDeck,
} from '../../engine/src/dsls/hearthstone/index.js';
import {
  grandArchiveDsl,
  buildGrandArchiveState,
  validateGrandArchiveDeck,
} from '../../engine/src/dsls/grand-archive/index.js';
import type { DeckPayload } from '../../protocol/src/index.js';

/** A hostable seat: the engine playerId the server assigns and that player's deck. */
export interface SeatSpec {
  playerId: string;
  deck: DeckPayload;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export type AnySession = LocalMatchSession<any, any, any, any>;

export interface GameModule {
  id: string;
  name: string;
  /** Number of seats the match needs. */
  capacity: number;
  /** Engine playerIds assigned to seats, in join order (host first). */
  seatIds: string[];
  /** null = legal; otherwise the engine's human-readable rejection. */
  validateDeck(deck: DeckPayload): string | null;
  /** Build (and settle) a running session from the seated decks. Throws on an
   *  illegal deck — the caller validates first, this is the backstop.
   *  `opts.allowTakebacks` enables the lobby's consent-takeback rewind. */
  buildSession(seats: SeatSpec[], seed: string, opts?: MatchOpts): AnySession;
}

/** Per-match options the lobby chooses at start. */
export interface MatchOpts {
  /** Enable consent takebacks (lichess-style undo) for this match. */
  allowTakebacks?: boolean;
}

const mtg: GameModule = {
  id: 'mtg',
  name: 'Magic: The Gathering',
  capacity: 2,
  seatIds: ['player_1', 'player_2'],
  validateDeck(deck) {
    const verdict = validateMtgDeck({ main: deck.cards });
    return verdict === true ? null : verdict;
  },
  buildSession(seats, seed, opts) {
    const decks: Record<string, string[]> = {};
    for (const s of seats) decks[s.playerId] = s.deck.cards;
    const raw = buildMtgState({ seed, decks, validateDecks: true });
    return new LocalMatchSession({
      dsl: mtgDsl,
      initialState: raw,
      bots: {}, // all seats are human clients in a networked match
      maxBotActions: 5000,
      allowTakebacks: opts?.allowTakebacks,
      // A bare priority pass only flips the priority counter (journal-neutral)
      // but un-passing would retract "no responses" — never a free undo.
      localUndoExclude: new Set(['EXCHANGE_PRIORITY']),
    });
  },
};

const hearthstone: GameModule = {
  id: 'hearthstone',
  name: 'Hearthstone',
  capacity: 2,
  seatIds: ['player_1', 'player_2'],
  validateDeck(deck) {
    const verdict = validateHearthstoneDeck({ main: deck.cards });
    return verdict === true ? null : verdict;
  },
  buildSession(seats, seed, opts) {
    const decks: Record<string, string[]> = {};
    const heroPowers: Record<string, string> = {};
    for (const s of seats) {
      decks[s.playerId] = s.deck.cards;
      if (s.deck.heroPower) heroPowers[s.playerId] = s.deck.heroPower;
    }
    const raw = buildHearthstoneState({ seed, decks, heroPowers, validateDecks: true });
    return new LocalMatchSession({
      dsl: hearthstoneDsl, initialState: raw, bots: {}, maxBotActions: 5000,
      allowTakebacks: opts?.allowTakebacks,
      localUndoExclude: new Set(['HEARTHSTONE_END_TURN']),
    });
  },
};

const grandArchive: GameModule = {
  id: 'grand-archive',
  name: 'Grand Archive',
  capacity: 2,
  seatIds: ['player_1', 'player_2'],
  validateDeck(deck) {
    const verdict = validateGrandArchiveDeck({ main: deck.cards, material: deck.material ?? [] });
    return verdict === true ? null : verdict;
  },
  buildSession(seats, seed, opts) {
    const decks: Record<string, { main: string[]; material: string[] }> = {};
    for (const s of seats) decks[s.playerId] = { main: s.deck.cards, material: s.deck.material ?? [] };
    const raw = buildGrandArchiveState({ seed, decks, validateDecks: true });
    return new LocalMatchSession({
      dsl: grandArchiveDsl, initialState: raw, bots: {}, maxBotActions: 5000,
      allowTakebacks: opts?.allowTakebacks,
      localUndoExclude: new Set(['EXCHANGE_PRIORITY']),
    });
  },
};

// MTG is the wired-through premium path; HS + GA are registered so the SERVER
// can host them, but the browser client's remote glue for them is still deferred
// (the shell steers online play to MTG). See setup.ts renderLobby.
const REGISTRY: Record<string, GameModule> = {
  [mtg.id]: mtg,
  [hearthstone.id]: hearthstone,
  [grandArchive.id]: grandArchive,
};

export function getGameModule(gameId: string): GameModule | undefined {
  return REGISTRY[gameId];
}

export function listGames(): { id: string; name: string; capacity: number }[] {
  return Object.values(REGISTRY).map(g => ({ id: g.id, name: g.name, capacity: g.capacity }));
}
