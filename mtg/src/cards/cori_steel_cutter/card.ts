import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens, postChoice } from '../../utils.js';
import { equipmentDef } from '../shared/builders.js';

export const cori_steel_cutter = equipmentDef({
            id: 'cori_steel_cutter', name: 'Cori-Steel Cutter', manaCost: '1R', equipCost: '1R',
            text: 'Equipped creature gets +1/+1 and has trample and haste. Flurry — Whenever you cast your second spell each turn, create a 1/1 white Monk creature token with prowess. You may attach this Equipment to it. Equip {1}{R}',
            power: 1, toughness: 1, grants: ['trample', 'haste'],
            triggers: {
                flurry: {
                    on: 'SPELL_CAST',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        // "Your second spell each turn" — casts are serial, so
                        // the counter read at fire time is the exact ordinal.
                        if ((state.counters.spells_cast_this_turn[controller] ?? 0) !== 2) return [];
                        // Mint through the token spine with the firing `index` as
                        // the uniq disambiguator (spec §4.1a): two Cutters firing
                        // Flurry off ONE second-spell event must not read the same
                        // entity_seq snapshot and collide at PLACE_ENTITY.
                        const base = state.counters.entity_seq ?? 0;
                        const monkId = `token_monk_prowess_token_${controller}_${base}_${index}`;
                        return [
                            ...mintCreatureTokens(state, 'monk_prowess_token', controller, 1, { uniq: index }),
                            ...postChoice(state, choiceTemplateId('cori_steel_cutter', 'attach'), controller, { monk: monkId, cutter: self.id }, index),
                        ];
                    },
                },
            },
            abilities: {},
            extra: {
                choices: {
                    attach: {
                        name: 'Cori-Steel Cutter: attach to the new Monk?',
                        validateAnswer: (_state, _choice, answer) =>
                            typeof (answer as { attach?: unknown })?.attach === 'boolean'
                                ? true : 'Answer must be { attach: boolean }.',
                        resolveChoice: (state, choice, answer, _chooserId) => {
                            if (!(answer as { attach: boolean }).attach) return [];
                            const cutter = choice.counters!.cutter as string;
                            const monk = choice.counters!.monk as string;
                            if (!findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, cutter)
                                || !findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, monk)) return [];
                            return [
                                modifyEntityCounter({ entityId: cutter, counterKey: 'attachedTo', operation: 'set', value: monk }),
                                modifyEntityCounter({ entityId: cutter, counterKey: 'attachedSeq', operation: 'set', value: state.counters.entity_seq as number }),
                            ];
                        },
                    },
                },
            },
        });
