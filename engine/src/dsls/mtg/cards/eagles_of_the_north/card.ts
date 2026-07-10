import { addModifier, findEntity } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow } from '../../utils.js';

export const eagles_of_the_north = {
            id: 'eagles_of_the_north', name: 'Eagles of the North', types: ['creature'], manaCost: '5W',
            text: 'Flying. When this creature enters, creatures you control get +1/+0 and gain first strike until end of turn. Plainscycling {1}',
            subtypes: ['Bird', 'Soldier'], power: 3, toughness: 3, flying: true,
            cycling: { cost: '1', search: { subtypes: ['Plains'] } },
            triggers: {
                muster: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const mine = (state.fields.battlefield[controller] || []).filter(c => isCreatureNow(state, c));
                        const { base: seq, bump } = mintFromSeq(state, mine.length);
                        return [bump, ...mine.map((c, i) => addModifier({ modifier: {
                            instanceId: `eagle_charge_${c.id}_${seq + i}`,
                            sourceInstanceId: self.id, sourceTemplateId: 'eagles_of_the_north',
                            modifierKey: 'charge', layer: 0, targetId: c.id,
                            counters: { grantSeq: seq + i },
                        } }))];
                    },
                },
            },
            modifiers: {
                charge: { calculatePower: (b: number) => b + 1, grantKeywords: ['firstStrike'], untilEndOfTurn: true },
            },
        } satisfies MtgCardDef;
