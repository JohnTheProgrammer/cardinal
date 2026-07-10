import { concealEntity, findEntity, getCardBehavior, revealEntity, shuffleField as shuffleFieldAction } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Atraxa, Grand Unifier — ETB reveal top 10; for each card type, you
         *  may put one card of that type to hand; rest to the bottom in a
         *  random order. The answer assigns cards to types explicitly
         *  (`picks: {type: cardId}`), so "one per type, each card once" is a
         *  trivial check rather than a bipartite matching. */
export const atraxa_grand_unifier = {
            id: 'atraxa_grand_unifier', name: 'Atraxa, Grand Unifier', types: ['creature'], manaCost: '3GWUB',
            text: 'Flying, vigilance, deathtouch, lifelink. When Atraxa enters, reveal the top ten cards of your library. For each card type, you may put a card of that type from among the revealed cards into your hand. Put the rest on the bottom of your library in a random order.',
            supertypes: ['Legendary'], subtypes: ['Phyrexian', 'Angel'], colors: ['G', 'W', 'U', 'B'],
            power: 7, toughness: 7, flying: true, vigilance: true, deathtouch: true, lifelink: true,
            triggers: {
                unify: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const n = Math.min(10, (state.fields.deck[controller] || []).length);
                        if (n === 0) return [];
                        return [
                            revealEntity({ field: 'deck', fieldPlayerId: controller, index: 0, amount: n, toPlayers: [controller] }),
                            ...postChoice(state, choiceTemplateId('atraxa_grand_unifier', 'gather'), controller, { n }, index),
                        ];
                    },
                },
            },
            choices: {
                gather: {
                    name: 'Atraxa: for each card type, you may take one revealed card of that type; the rest go to the bottom in a random order',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const picks = (answer as { picks?: unknown })?.picks;
                        if (picks == null) return true; // take nothing
                        if (typeof picks !== 'object' || Array.isArray(picks)) return 'Answer must be { picks: { <cardType>: <cardId> } } or omitted.';
                        const n = choice.counters!.n as number;
                        const top = (state.fields.deck[chooserId] || []).slice(0, n);
                        const CARD_TYPES = ['artifact', 'battle', 'creature', 'enchantment', 'instant', 'land', 'planeswalker', 'sorcery'];
                        const seen = new Set<string>();
                        for (const [type, id] of Object.entries(picks as Record<string, unknown>)) {
                            if (!CARD_TYPES.includes(type)) return `'${type}' is not a card type.`;
                            if (typeof id !== 'string') return 'Each pick must be a card id.';
                            if (seen.has(id)) return `'${id}' is assigned to more than one type — a card can be taken only once.`;
                            seen.add(id);
                            const card = top.find(c => c.id === id);
                            if (!card) return `'${id}' is not among the revealed cards.`;
                            if (!getCardBehavior(getMtgDsl(), card).types.includes(type)) return `'${card.name}' is not a ${type}.`;
                        }
                        return true;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const picks = ((answer as { picks?: Record<string, string> }).picks) ?? {};
                        const taken = new Set(Object.values(picks));
                        const n = choice.counters!.n as number;
                        const top = (state.fields.deck[chooserId] || []).slice(0, n);
                        const actions: GameAction[] = [];
                        for (const id of taken) {
                            actions.push(revealEntity({ entityIds: [id], toPlayers: 'all' }));
                            actions.push(moveEntity({ entityId: id, toField: 'hand', toPlayerId: chooserId }));
                            // The public "taken" reveal is momentary — the card
                            // then sits in (private) hand, so retract it or it
                            // stays known to every player forever (a standing leak).
                            actions.push(concealEntity({ entityIds: [id] }));
                        }
                        const rest: string[] = [];
                        for (const c of top) {
                            if (taken.has(c.id)) continue;
                            rest.push(c.id);
                            actions.push(concealEntity({ entityIds: [c.id] }));
                            actions.push(moveEntity({ entityId: c.id, toField: 'deck', toPlayerId: chooserId }));
                        }
                        if (rest.length > 1) actions.push(shuffleFieldAction({ field: 'deck', playerId: chooserId, entityIds: rest }));
                        return actions;
                    },
                },
            },
        } satisfies MtgCardDef;
