/** Bespoke hooks for eagles_of_the_north — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addModifier, findEntity } from '@cardinal/engine/engine/index.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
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
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                charge: { calculatePower: (b: number) => b + 1, grantKeywords: ['firstStrike'], untilEndOfTurn: true },
            };
