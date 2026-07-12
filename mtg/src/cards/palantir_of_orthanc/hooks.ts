/** Bespoke hooks for palantir_of_orthanc — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, findEntity, getCardBehavior, modifyEntityCounter, revealEntity } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { booleanAnswers, expireSourceNotOnBattlefield, manaValue, postChoice } from '../../utils.js';
import { modifyCounter, moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                seeing: {
                    on: 'END_STEP_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const controller = loc.playerId!;
                        if (action.payload?.playerId !== controller) return []; // YOUR end step
                        const opp = state.players.find(p => p !== controller)!;
                        const scryN = Math.min(2, (state.fields.deck[controller] || []).length);
                        return [
                            modifyEntityCounter({ entityId: self.id, counterKey: 'influence', operation: 'add', value: 1 }),
                            // scry 2 (controller), which chains the opponent's oracle
                            // choice on resolve; if the library is empty, offer the
                            // oracle choice directly (the scry is skipped).
                            ...(scryN > 0
                                ? [
                                    revealEntity({ field: 'deck', fieldPlayerId: controller, index: 0, amount: scryN, toPlayers: [controller] }),
                                    ...postChoice(state, choiceTemplateId('palantir_of_orthanc', 'scry'), controller, { n: scryN, source: self.id }, self.id),
                                  ]
                                : postChoice(state, choiceTemplateId('palantir_of_orthanc', 'oracle'), opp, { controller, source: self.id }, self.id)),
                        ];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                scry: {
                    name: 'Palantír: scry 2 (keep some on top in order, bottom the rest)',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const a = answer as { toTop?: unknown; toBottom?: unknown };
                        const actual = choice.counters!.n as number;
                        const top = (state.fields.deck[chooserId] || []).slice(0, actual).map(c => c.id);
                        const toTop = Array.isArray(a.toTop) ? a.toTop as string[] : null;
                        const toBottom = Array.isArray(a.toBottom) ? a.toBottom as string[] : null;
                        if (!toTop || !toBottom
                            || [...toTop, ...toBottom].sort().join() !== [...top].sort().join()) {
                            return `Answer must be { toTop: [...], toBottom: [...] } — a partition of the top ${actual} card ids.`;
                        }
                        return true;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const a = answer as { toTop: string[]; toBottom: string[] };
                        const opp = state.players.find(p => p !== chooserId)!;
                        return [
                            // Bottoms first (append), then tops reversed so toTop[0] ends topmost.
                            ...a.toBottom.map(id => moveEntity({ entityId: id, toField: 'deck', toPlayerId: chooserId })),
                            ...a.toTop.slice().reverse().map(id => moveEntity({ entityId: id, toField: 'deck', toPlayerId: chooserId, index: 0 })),
                            // Retract the scry-time reveal — both bins stay on the
                            // (private) library, so an un-concealed reveal there is
                            // a standing leak.
                            ...(a.toTop.length || a.toBottom.length ? [concealEntity({ entityIds: [...a.toTop, ...a.toBottom] })] : []),
                            // THEN the opponent's draw-vs-mill decision (post-scry order).
                            ...postChoice(state, choiceTemplateId('palantir_of_orthanc', 'oracle'), opp,
                                { controller: chooserId, source: choice.counters!.source as string }, choice.id),
                        ];
                    },
                },
                oracle: {
                    name: 'Palantír: let them draw a card, or refuse (they mill X and you drain that mana value)',
                    enumerateAnswers: booleanAnswers('letDraw'),
                    validateAnswer: (_state, _choice, answer) =>
                        typeof (answer as { letDraw?: unknown })?.letDraw === 'boolean'
                            ? true : 'Answer must be { letDraw: boolean }.',
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const controller = choice.counters!.controller as string;
                        if ((answer as { letDraw: boolean }).letDraw) {
                            return [{ type: 'DRAW_CARD', payload: { playerId: controller } }];
                        }
                        // Refused: you mill X (= live influence on Palantír), and the
                        // target opponent (chooserId) loses life = total MV milled.
                        const palantir = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, choice.counters!.source as string);
                        const x = (palantir?.entity as MtgCardInstance | undefined)?.counters?.influence as number | undefined ?? 0;
                        const milled = (state.fields.deck[controller] || []).slice(0, x);
                        const totalMV = milled.reduce((sum, c) => sum + manaValue(getCardBehavior(getMtgDsl(), c)), 0);
                        return [
                            ...milled.map(c => moveEntity({ entityId: c.id, toField: 'graveyard', toPlayerId: controller })),
                            ...(totalMV > 0 ? [modifyCounter({ counterId: 'health', playerId: chooserId, operation: 'add', value: -totalMV })] : []),
                        ];
                    },
                },
            };
