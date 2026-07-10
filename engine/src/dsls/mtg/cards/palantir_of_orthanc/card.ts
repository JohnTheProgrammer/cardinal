import { concealEntity, findEntity, getCardBehavior, modifyEntityCounter, revealEntity } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { booleanAnswers, expireSourceNotOnBattlefield, manaValue, postChoice } from '../../utils.js';
import { modifyCounter, moveEntity } from '../../writes.js';

/**
         * Palantír of Orthanc — {3} Legendary Artifact. At the beginning of your
         * end step: +1 influence counter and scry 2, THEN target opponent (the
         * sole opponent in 2-player — computed, not formally targeted) decides:
         * have you draw a card, OR you mill X (= influence counters) and they
         * lose life equal to the total mana value milled. Two SEQUENTIAL choices
         * so the scry (controller reorders) resolves BEFORE the mill reads the
         * top of the deck — the scry choice's resolver posts the opponent's
         * `oracle` choice (the barrowgoyf chain pattern, uniq = choice.id). X and
         * the mill's mana value are read LIVE off Palantír at oracle-resolution
         * ("the number of influence counters ON Palantír"), so it drains for 0 if
         * the artifact has left play.
         */
export const palantir_of_orthanc = {
            id: 'palantir_of_orthanc', name: 'Palantír of Orthanc', types: ['artifact'], manaCost: '3',
            text: 'At the beginning of your end step, put an influence counter on Palantír of Orthanc and scry 2. Then target opponent may have you draw a card. If that player doesn\'t, you mill X cards, where X is the number of influence counters on Palantír of Orthanc, and that player loses life equal to the total mana value of those cards.',
            supertypes: ['Legendary'],
            triggers: {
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
            },
            choices: {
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
            },
        } satisfies MtgCardDef;
