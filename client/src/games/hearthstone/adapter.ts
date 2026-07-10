import type { Application, Container } from 'pixi.js';
import type { GameAdapter, PoolCard } from '../../runtime/adapter';
import { hearthstoneDsl } from './engine';
import { isDeckableHearthstoneCard, validateHearthstoneDeck } from '@cardinal/engine/dsls/hearthstone/index.js';
import { HEARTHSTONE_DECKS, HS_HERO_POWERS } from '@cardinal/engine/dsls/hearthstone/decks.js';
import { preloadArt, warmTextures } from './art';
import { Controller } from './controller';

// The game module owns the truth: `isDeckableHearthstoneCard` filters the
// buildable pool and `validateHearthstoneDeck` is the legality AUTHORITY.
// This adapter adds only renderer binding, display formatting, and builder
// UX hints.

function buildPool(): PoolCard[] {
  return Object.values(hearthstoneDsl.cards ?? {})
    .filter(isDeckableHearthstoneCard)
    .map(def => ({
      id: def.id,
      name: def.name,
      cost: `${def.cost}`,
      type: def.type + (def.baseAttack !== undefined ? ` ${def.baseAttack}/${def.baseHealth ?? def.durability ?? 0}` : ''),
      ...(def.text !== undefined ? { text: def.text } : {}),
    }))
    .sort((a, b) => Number(a.cost) - Number(b.cost) || a.name.localeCompare(b.name));
}

const adapter: GameAdapter = {
  meta: {
    id: 'hearthstone',
    name: 'Hearthstone',
    builtinDecks: HEARTHSTONE_DECKS.map(d => ({ name: d.name, cards: [...d.cards], heroPower: d.heroPower })),
    cardPool: buildPool(),
    // builder UX HINTS only (click caps, size readout) — legality authority
    // is the game module's validateHearthstoneDeck below, so drift here
    // can't corrupt a match
    deckRules: { minSize: 30, maxSize: 30, maxCopies: 2 },
    heroPowers: HS_HERO_POWERS,
    validateDeck: cards => {
      const verdict = validateHearthstoneDeck({ main: cards });
      return verdict === true ? null : verdict;
    },
  },
  async preload(app: Application): Promise<void> {
    await Promise.all([preloadArt()]);
    warmTextures(app.renderer);
  },
  start(app, root, seed, config): void {
    new Controller(app, root, seed, config);
  },
};

export default adapter;
