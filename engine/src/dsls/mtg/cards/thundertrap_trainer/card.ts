import { concealEntity, findEntity, getCardBehavior, revealEntity, shuffleField as shuffleFieldAction } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { chosenOptions, expireSourceNotOnBattlefield, mintAbilityOnStack, mintCreatureTokens, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Thundertrap Trainer — offspring {4} (zero-min optionalCosts; the
         *  kicked ETB mints a 1/1 printed-override copy — the anticipated
         *  mintCreatureTokens overrides seam) + the Narset dig-4 shape. */
export const thundertrap_trainer = {
            id: 'thundertrap_trainer', name: 'Thundertrap Trainer', types: ['creature'], manaCost: '1U',
            text: 'Offspring {4}\nWhen this creature enters, look at the top four cards of your library. You may reveal a noncreature, nonland card from among them and put it into your hand. Put the rest on the bottom of your library in a random order.',
            subtypes: ['Otter', 'Wizard'], power: 1, toughness: 2,
            optionalCosts: {
                min: 0, max: 1,
                options: { offspring: { cost: '4', name: 'Offspring {4} — a 1/1 copy on entry' } },
            },
            triggers: {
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
            },
            abilities: {
                litter: {
                    activated: false,
                    resolveEffect: (state, instance, controllerId) =>
                        mintCreatureTokens(state, 'thundertrap_trainer', (instance.counters?.controller as string | undefined) ?? controllerId, 1, {
                            overrides: { power: 1, toughness: 1 },
                        }),
                },
            },
            choices: {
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
            },
        } satisfies MtgCardDef;
