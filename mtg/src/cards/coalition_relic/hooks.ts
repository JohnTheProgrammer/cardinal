/** Bespoke hooks for coalition_relic — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { addFloatingMana, expireSourceNotOnBattlefield, postChoice } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                charge: {
                    name: 'Coalition Relic: put a charge counter',
                    tapCost: true,
                    resolveEffect: (_state, instance, _c, _targets) => [
                        modifyEntityCounter({ entityId: instance.counters!.source as string, counterKey: 'charge', operation: 'add', value: 1 }),
                    ],
                },
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                release: {
                    on: 'MAIN1_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        const n = ((self as MtgCardInstance).counters?.charge as number | undefined) ?? 0;
                        if (n === 0) return [];
                        return [
                            modifyEntityCounter({ entityId: self.id, counterKey: 'charge', operation: 'set', value: 0 }),
                            ...postChoice(state, choiceTemplateId('coalition_relic', 'hues'), controller, { n }, index),
                        ];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                hues: {
                    name: 'Coalition Relic: choose a color for each charge counter removed',
                    validateAnswer: (_state, choice, answer) => {
                        const c = (answer as { colors?: unknown })?.colors;
                        const n = choice.counters!.n as number;
                        if (typeof c !== 'string' || c.length !== n || [...c].some(ch => !'WUBRG'.includes(ch))) {
                            return `Answer must be { colors: <${n} letters from WUBRG> }.`;
                        }
                        return true;
                    },
                    // `{colors: <n WUBRG letters>}` — a fixed-length symbol STRING the
                    // generic soup can't brew (it emits single `{color}` picks). Offer
                    // the five monochromatic strings (n of one color); the client
                    // composes any mixed hue.
                    enumerateAnswers: (_state, choice) => {
                        const n = choice.counters!.n as number;
                        return ['W', 'U', 'B', 'R', 'G'].map(ch => ({ colors: ch.repeat(n) }));
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) => [
                        addFloatingMana(chooserId, (answer as { colors: string }).colors),
                    ],
                },
            };
