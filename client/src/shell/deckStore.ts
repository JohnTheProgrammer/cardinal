// ─── Deck storage ────────────────────────────────────────────────────────────
// localStorage today; the planned local lobby server replaces this module
// (same interface, server-backed) without touching the setup UI. Decks are
// plain data — card template ids + optional per-game extras (HS hero power).

export interface SavedDeck {
  id: string;
  name: string;
  cards: string[];
  /** Hearthstone: hero power id ('fireblast' | 'reinforce'). */
  heroPower?: string;
  /** Grand Archive: the material deck (champions/regalia). */
  material?: string[];
}

const key = (gameId: string): string => `cgc-decks-${gameId}`;

export function listDecks(gameId: string): SavedDeck[] {
  try {
    const raw = localStorage.getItem(key(gameId));
    return raw ? (JSON.parse(raw) as SavedDeck[]) : [];
  } catch {
    return [];
  }
}

export function saveDeck(gameId: string, deck: SavedDeck): void {
  const decks = listDecks(gameId).filter(d => d.id !== deck.id);
  decks.push(deck);
  localStorage.setItem(key(gameId), JSON.stringify(decks));
}

export function deleteDeck(gameId: string, id: string): void {
  localStorage.setItem(key(gameId), JSON.stringify(listDecks(gameId).filter(d => d.id !== id)));
}

export function newDeckId(): string {
  return `deck_${Date.now().toString(36)}_${Math.floor(Math.random() * 1e6).toString(36)}`;
}
