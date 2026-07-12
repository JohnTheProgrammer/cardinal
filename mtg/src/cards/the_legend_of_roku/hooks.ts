/** Bespoke hooks for the_legend_of_roku — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, findEntity, modifyEntityCounter, revealEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { addFloatingMana, postChoice, sagaTriggers } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = sagaTriggers({
                finalChapter: 3,
                transformInto: 'avatar_roku',
                chapters: {
                    1: (state, self, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const top3 = (state.fields.deck[controller] || []).slice(0, 3);
                        return top3.flatMap(c => [
                            revealEntity({ entityIds: [c.id], toPlayers: 'all' }),
                            moveEntity({ entityId: c.id, toField: 'exile', toPlayerId: controller }),
                            // Exile is public by default, so the move above already
                            // makes it visible to everyone — retract the now-moot
                            // reveals-store record (a no-op for visibility, tidy for
                            // the reveals store).
                            concealEntity({ entityIds: [c.id] }),
                            modifyEntityCounter({ entityId: c.id, counterKey: 'impulsePlayableBy', operation: 'set', value: controller }),
                            // "Until the end of your NEXT turn": valid through
                            // turnNumber + 2 (the >= comparison).
                            modifyEntityCounter({ entityId: c.id, counterKey: 'impulseTurn', operation: 'set', value: state.turnState.turnNumber + 2 }),
                        ]);
                    },
                    2: (state, self, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        return postChoice(state, choiceTemplateId('the_legend_of_roku', 'attune'), controller, {}, index);
                    },
                    3: () => [],
                },
            });

export const choices: NonNullable<MtgCardDef['choices']> = {
                attune: {
                    name: 'The Legend of Roku II: add one mana of any color',
                    validateAnswer: (_state, _choice, answer) => {
                        const c = (answer as { color?: unknown })?.color;
                        return typeof c === 'string' && 'WUBRG'.includes(c) && c.length === 1
                            ? true : 'Answer must be { color: W|U|B|R|G }.';
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) => [
                        addFloatingMana(chooserId, (answer as { color: string }).color),
                    ],
                },
            };
