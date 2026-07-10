import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, planAndPay, postChoice } from '../../utils.js';

export const mana_vault = {
            id: 'mana_vault', name: 'Mana Vault', types: ['artifact'], manaCost: '1',
            text: "This artifact doesn't untap during your untap step. At the beginning of your upkeep, you may pay {4}. If you do, untap this artifact. At the beginning of your draw step, if this artifact is tapped, it deals 1 damage to you. {T}: Add {C}{C}{C}.",
            producesMana: 'CCC', skipsUntap: true,
            manaAbilities: { ccc: { produces: 'CCC' } },
            triggers: {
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
            },
            choices: {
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
            },
        } satisfies MtgCardDef;
