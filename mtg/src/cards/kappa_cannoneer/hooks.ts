/** Bespoke hooks for kappa_cannoneer — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addModifier, findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes, expireSourceNotOnBattlefield } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                cannonade: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const enteredId = action.payload?.entityId as string | undefined;
                        if (!enteredId) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const entered = (state.fields.battlefield[controller] || []).find(c => c.id === enteredId);
                        if (!entered) return [];
                        if (enteredId !== self.id && !currentTypes(state, entered).includes('artifact')) return [];
                        // §4.1a: sibling firings in ONE settle pass (several artifacts
                        // entering in the same batch) share this entity_seq snapshot,
                        // so `seq` alone repeats across them — the modifier id must
                        // also carry the firing `index` (the pass disambiguator) or
                        // the second ADD_EFFECT collides on a duplicate instanceId.
                        const { base: seq, bump } = mintFromSeq(state);
                        return [
                            modifyEntityCounter({ entityId: self.id, counterKey: 'plus1', operation: 'add', value: 1 }),
                            bump,
                            addModifier({ modifier: {
                                instanceId: `kappa_slip_${self.id}_${seq}_${index}`,
                                sourceInstanceId: self.id, sourceTemplateId: 'kappa_cannoneer',
                                modifierKey: 'slip', layer: 0, targetId: self.id,
                                counters: { grantSeq: seq },
                            } }),
                        ];
                    },
                },
            };
