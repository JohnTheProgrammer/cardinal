/** Bespoke hooks for map_token — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, findEntity, getCardBehavior, modifyEntityCounter, revealEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { postChoice, targetCreature } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                chart: {
                    name: 'Map: target creature you control explores',
                    manaCost: '1', tapCost: true, sacrificeSourceCost: true, sorceryOnly: true,
                    validateTargets: targetCreature('a creature you control', { controller: 'self' }),
                    resolveEffect: (state, instance, controllerId, targets) => {
                        const top = (state.fields.deck[controllerId] || [])[0];
                        if (!top) return [];
                        const isLand = getCardBehavior(getMtgDsl(), top).types.includes('land');
                        if (isLand) {
                            return [
                                revealEntity({ entityIds: [top.id], toPlayers: 'all' }),
                                moveEntity({ entityId: top.id, toField: 'hand', toPlayerId: controllerId }),
                                // No choice window for the land branch — the public
                                // reveal is momentary and the card then sits in
                                // (private) hand, so retract it here or it stays
                                // known to every player forever (a standing leak).
                                concealEntity({ entityIds: [top.id] }),
                            ];
                        }
                        return [
                            revealEntity({ entityIds: [top.id], toPlayers: 'all' }),
                            ...(findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!)
                                ? [modifyEntityCounter({ entityId: targets[0]!, counterKey: 'plus1', operation: 'add', value: 1 })]
                                : []),
                            ...postChoice(state, choiceTemplateId('map_token', 'sift'), controllerId, { card: top.id }, instance.id),
                        ];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                sift: {
                    name: 'Explore: leave the nonland card on top, or bin it?',
                    validateAnswer: (_s, _c, answer) =>
                        typeof (answer as { toGraveyard?: unknown })?.toGraveyard === 'boolean'
                            ? true : 'Answer must be { toGraveyard: boolean }.',
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const id = choice.counters!.card as string;
                        const actions: GameAction[] = [concealEntity({ entityIds: [id] })];
                        if ((answer as { toGraveyard: boolean }).toGraveyard
                            && (state.fields.deck[chooserId] || []).some(c => c.id === id)) {
                            actions.push(moveEntity({ entityId: id, toField: 'graveyard', toPlayerId: chooserId }));
                        }
                        return actions;
                    },
                },
            };
