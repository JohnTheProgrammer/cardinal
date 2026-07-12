/** Bespoke hooks for thundertrap_trainer — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, findEntity, getCardBehavior, revealEntity, shuffleField as shuffleFieldAction } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { chosenOptions, expireSourceNotOnBattlefield, mintAbilityOnStack, mintCreatureTokens, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                litter: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (!chosenOptions(self as MtgCardInstance).includes('offspring')) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('thundertrap_trainer', 'litter'), self.id, controller, [], index);
                    },
                },
                scout: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const top = (state.fields.deck[controller] || []).slice(0, 4);
                        if (top.length === 0) return [];
                        return [
                            revealEntity({ field: 'deck', fieldPlayerId: controller, index: 0, amount: top.length, toPlayers: [controller] }),
                            ...postChoice(state, choiceTemplateId('thundertrap_trainer', 'pick'), controller, { ids: top.map(c => c.id).join(',') }, index),
                        ];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                litter: {
                    activated: false,
                    resolveEffect: (state, instance, controllerId) =>
                        mintCreatureTokens(state, 'thundertrap_trainer', (instance.counters?.controller as string | undefined) ?? controllerId, 1, {
                            overrides: { power: 1, toughness: 1 },
                        }),
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                pick: {
                    name: 'Thundertrap Trainer: reveal a noncreature, nonland card to hand? (rest bottom, random)',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (t === null || t === undefined) return true;
                        if (typeof t !== 'string') return 'Answer must be { card } or { card: null }.';
                        const ids = ((choice.counters!.ids as string) || '').split(',').filter(Boolean);
                        if (!ids.includes(t)) return `'${t}' was not among the looked-at cards.`;
                        const card = (state.fields.deck[chooserId] || []).find(c => c.id === t);
                        if (!card) return `'${t}' is no longer in your library.`;
                        const b = getCardBehavior(getMtgDsl(), card);
                        return !b.types.includes('creature') && !b.types.includes('land')
                            ? true : `'${card.name}' is a creature or land.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const ids = ((choice.counters!.ids as string) || '').split(',').filter(Boolean);
                        const picked = (answer as { card?: string | null }).card || null;
                        const actions: GameAction[] = [];
                        const bottomed: string[] = [];
                        for (const id of ids) {
                            if (!(state.fields.deck[chooserId] || []).some(c => c.id === id)) continue;
                            if (id === picked) {
                                actions.push(revealEntity({ entityIds: [id], toPlayers: 'all' }));
                                actions.push(moveEntity({ entityId: id, toField: 'hand', toPlayerId: chooserId }));
                                // The public "taken" reveal is momentary — the card
                                // then sits in (private) hand, so retract it or it
                                // stays known to every player forever (a leak).
                                actions.push(concealEntity({ entityIds: [id] }));
                            } else {
                                actions.push(moveEntity({ entityId: id, toField: 'deck', toPlayerId: chooserId }));
                                bottomed.push(id);
                            }
                        }
                        if (bottomed.length > 1) actions.push(shuffleFieldAction({ field: 'deck', playerId: chooserId, entityIds: bottomed }));
                        return actions;
                    },
                },
            };
