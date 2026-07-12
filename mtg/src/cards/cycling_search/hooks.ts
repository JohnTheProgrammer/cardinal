/** Bespoke hooks for cycling_search — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, revealEntity, shuffleField as shuffleFieldAction } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice, searchAnswerHooks } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _t) => {
                const n = (state.fields.deck[controllerId] || []).length;
                if (n === 0) return [];
                return [
                    revealEntity({ field: 'deck', fieldPlayerId: controllerId, index: 0, amount: n, toPlayers: [controllerId] }),
                    // `source` = the CYCLED CARD (the ability's own source counter) so
                    // the picker header wears its art (batch 10 B: landcycling
                    // searches rendered fallback art).
                    ...postChoice(state, choiceTemplateId('cycling_search', 'pick'), controllerId, { subtypes: instance.counters!.subtypes as string, source: (instance.counters?.source as string | undefined) ?? instance.id }, instance.id),
                ];
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                pick: {
                    name: 'Typecycling: take a matching card to hand (or decline)',
                    // searchAnswerHooks derives BOTH hooks from one filter: the
                    // seat's enumerated offers are the real legal picks (plus the
                    // decline arm), never the generic soup. The old hand-rolled
                    // validateAnswer had no enumerateAnswers sibling, so the soup
                    // (whose key list lacks `cardId`) offered ONLY answers this
                    // template read as declines — every conformance guard stayed
                    // green while the seat literally could not express a take
                    // (dogfood batch 3: "choosing a legal target didn't give me a
                    // card"). One filter, both hooks — the legality predicate is
                    // never written twice.
                    ...searchAnswerHooks((_state, choice, _chooserId) => {
                        // Defensive on params: a choice missing `subtypes` matches
                        // nothing — restricted:true keeps the decline arm, so the
                        // choice stays answerable in ANY state (totality law).
                        const raw = choice.counters?.subtypes;
                        const wanted = typeof raw === 'string' ? (JSON.parse(raw) as string[]) : [];
                        return {
                            restricted: true, // typed search — may fail to find (CR 701.19.5)
                            matches: (behavior) => wanted.some(w => (behavior.subtypes ?? []).includes(w)),
                        };
                    }),
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const t = (answer as { cardId?: string | null }).cardId;
                        const seen = (state.fields.deck[chooserId] || []).map(c => c.id);
                        const actions: GameAction[] = [];
                        if (t) {
                            actions.push(revealEntity({ entityIds: [t], toPlayers: 'all' }));
                            actions.push(moveEntity({ entityId: t, toField: 'hand', toPlayerId: chooserId }));
                        }
                        // Conceal the whole revealed set, INCLUDING the taken card —
                        // its public "taken" reveal is momentary and it then sits in
                        // (private) hand, so leaving it un-concealed is a standing
                        // leak (known to every player forever).
                        actions.push(concealEntity({ entityIds: seen }));
                        actions.push(shuffleFieldAction({ field: 'deck', playerId: chooserId }));
                        return actions;
                    },
                },
            };
