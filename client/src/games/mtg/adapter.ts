import type { Application, Container } from 'pixi.js';
import type { GameAdapter, MatchConfig, PoolCard } from '../../runtime/adapter';
import { mtgDsl, artKeyFor, cardDefOf } from './engine';
import { isDeckableMtgCard, validateMtgDeck } from '@cardinal/mtg/index.js';
import { MTG_DECKS } from '@cardinal/mtg/decks.js';
import { mtgArt } from './art';
import { MtgController } from './controller';

// The game module owns the truth: `isDeckableMtgCard` filters the buildable
// pool and `validateMtgDeck` is the legality AUTHORITY. This adapter adds
// only renderer binding, display formatting, and builder UX hints.

function buildPool(): PoolCard[] {
  return Object.values(mtgDsl.cards ?? {})
    .filter(isDeckableMtgCard)
    .map(def => ({
      id: def.id,
      name: def.name,
      cost: def.manaCost ?? (def.types.includes('land') ? '—' : ''),
      type: [...(def.supertypes ?? []), ...def.types, ...(def.subtypes ?? [])].join(' ')
        + (def.power !== undefined ? ` ${def.power}/${def.toughness ?? 0}` : ''),
      ...(def.text !== undefined ? { text: def.text } : {}),
    }))
    .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
}

const adapter: GameAdapter = {
  meta: {
    id: 'mtg',
    name: 'Magic: The Gathering',
    builtinDecks: MTG_DECKS.map(d => ({ name: d.name, cards: [...d.cards] })),
    cardPool: buildPool(),
    // builder UX HINTS only (click caps, size readout) — legality authority
    // is the game module's validateMtgDeck below, so drift here can't
    // corrupt a match
    deckRules: {
      minSize: 0,
      maxCopies: 4,
      isUnlimited: (id: string) => ['island', 'mountain', 'plains', 'swamp'].includes(id),
    },
    validateDeck: cards => {
      const verdict = validateMtgDeck({ main: cards });
      return verdict === true ? null : verdict;
    },
  },
  async preload(app: Application, config?: MatchConfig): Promise<void> {
    // Scope the decode to the decks in play (the cube ships 600+ cards but a
    // match shows ~2 decks). Absent config → the engine's first two builtin
    // decks are the defaults the hotseat uses. Anything we miss (tokens, a
    // swapped deck) lazy-loads on first render, so this only has to be close.
    const decks = [config?.playerDeck?.cards, config?.aiDeck?.cards];
    const keys = new Set<string>();
    decks.forEach((cards, i) => {
      for (const id of cards ?? MTG_DECKS[i]?.cards ?? []) {
        keys.add(artKeyFor(id));
        // The DFC closure (batch 13: a flipped Kytheon and the inspect
        // pager's face 2 rendered procedurally until a lazy fetch + repaint
        // aligned): a decklist card's other faces are knowable up front.
        const def = cardDefOf(id) as { backFace?: string; daybound?: { night?: string }; nightbound?: { day?: string } } | undefined;
        for (const face of [def?.backFace, def?.daybound?.night, def?.nightbound?.day]) {
          if (face) keys.add(artKeyFor(face));
        }
      }
    });
    await mtgArt.preload({ keys });
    mtgArt.warm(app.renderer);
  },
  start(app, root, seed, config): void {
    new MtgController(app, root, seed, config);
  },
};

export default adapter;
