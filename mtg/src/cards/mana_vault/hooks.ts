/** Bespoke hooks for mana_vault — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, planAndPay, postChoice } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                rewind: {
                    on: 'UPKEEP_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        if (self.counters?.tapped !== true) return [];
                        return postChoice(state, choiceTemplateId('mana_vault', 'rewind'), controller, { vault: self.id }, index);
                    },
                },
                drain: {
                    on: 'DRAW_STEP_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        if (self.counters?.tapped !== true) return [];
                        return [{ type: 'DAMAGE_TARGET', payload: { targetId: controller, amount: 1, sourceId: self.id } }];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                rewind: {
                    name: 'Mana Vault: pay {4} to untap it? (or decline)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        if (typeof (answer as { pay?: unknown })?.pay !== 'boolean') return 'Answer must be { pay: boolean }.';
                        return (answer as { pay: boolean }).pay && planAndPay(state, chooserId, '4') === null
                            ? 'Cannot pay {4} (floating + untapped sources).' : true;
                    },
                    resolveChoice: (state, choice, answer, chooserId) =>
                        (answer as { pay: boolean }).pay
                            ? [...planAndPay(state, chooserId, '4')!,
                               modifyEntityCounter({ entityId: choice.counters!.vault as string, counterKey: 'tapped', operation: 'set', value: false })]
                            : [],
                },
            };
