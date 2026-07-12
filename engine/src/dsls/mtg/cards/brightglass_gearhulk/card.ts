import { concealEntity, findEntity, getCardBehavior, revealEntity, shuffleField as shuffleFieldAction } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, manaValue, postLibrarySearch } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Brightglass Gearhulk — ETB "may search for up to two artifact,
         *  creature, and/or enchantment cards with mana value 1 or less" to
         *  hand (a multi-select tutor: reveal library, pick ≤2 by filter,
         *  reveal them, conceal + shuffle). */
export const brightglass_gearhulk = {
            id: 'brightglass_gearhulk', name: 'Brightglass Gearhulk', types: ['artifact', 'creature'], manaCost: 'GGWW',
            text: 'First strike, trample. When this creature enters, you may search your library for up to two artifact, creature, and/or enchantment cards with mana value 1 or less, reveal them, put them into your hand, then shuffle.',
            subtypes: ['Construct'], colors: ['G', 'W'], power: 4, toughness: 4, firstStrike: true, trample: true,
            triggers: {
                assemble: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || (state.fields.deck[controller] || []).length === 0) return [];
                        return postLibrarySearch(state, choiceTemplateId('brightglass_gearhulk', 'fetch'), controller, { source: self.id }, index);
                    },
                },
            },
            choices: {
                fetch: {
                    name: 'Brightglass Gearhulk: search for up to two artifact/creature/enchantment cards with mana value ≤ 1',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const cards = (answer as { cards?: unknown })?.cards;
                        if (cards == null) return true; // "you may" — decline
                        if (!Array.isArray(cards) || cards.length > 2 || new Set(cards).size !== cards.length) {
                            return 'Answer must be { cards: [up to 2 distinct library card ids] } or omitted.';
                        }
                        for (const id of cards) {
                            const card = typeof id === 'string' ? (state.fields.deck[chooserId] || []).find(c => c.id === id) : undefined;
                            if (!card) return `'${String(id)}' is not in your library.`;
                            const b = getCardBehavior(getMtgDsl(), card);
                            const okType = b.types.includes('artifact') || b.types.includes('creature') || b.types.includes('enchantment');
                            if (!okType || manaValue(card) > 1) return `'${card.name}' is not an artifact/creature/enchantment with mana value ≤ 1.`;
                        }
                        return true;
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const cards = ((answer as { cards?: string[] }).cards ?? []);
                        const actions: GameAction[] = [];
                        for (const id of cards) {
                            actions.push(revealEntity({ entityIds: [id], toPlayers: 'all' }));
                            actions.push(moveEntity({ entityId: id, toField: 'hand', toPlayerId: chooserId }));
                        }
                        // Conceal everything the searcher saw, then shuffle — the
                        // taken cards too: their public "taken" reveal is momentary,
                        // and they sit in (private) hand afterward, so leaving it
                        // un-concealed is a standing leak (known to every player
                        // forever).
                        const rest = (state.fields.deck[chooserId] || []).map(c => c.id).filter(id => !cards.includes(id));
                        const sweep = [...cards, ...rest];
                        if (sweep.length > 0) actions.push(concealEntity({ entityIds: sweep }));
                        actions.push(shuffleFieldAction({ field: 'deck', playerId: chooserId }));
                        return actions;
                    },
                },
            },
        } satisfies MtgCardDef;
