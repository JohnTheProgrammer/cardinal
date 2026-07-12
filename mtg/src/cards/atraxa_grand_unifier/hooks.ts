/** Bespoke hooks for atraxa_grand_unifier — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, findEntity, getCardBehavior, revealEntity, shuffleField as shuffleFieldAction } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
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
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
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
            };
