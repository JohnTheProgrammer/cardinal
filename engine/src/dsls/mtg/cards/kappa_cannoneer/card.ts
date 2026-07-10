import { addModifier, findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes, expireSourceNotOnBattlefield } from '../../utils.js';

export const kappa_cannoneer = {
            id: 'kappa_cannoneer', name: 'Kappa Cannoneer', types: ['artifact', 'creature'], manaCost: '5U',
            text: "Improvise. Ward {4}. Whenever this creature or another artifact you control enters, put a +1/+1 counter on this creature. It can't be blocked this turn.",
            subtypes: ['Turtle', 'Warrior'], power: 4, toughness: 4,
            improvise: true, ward: 4,
            triggers: {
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
            },
            modifiers: {
                slip: { grantKeywords: ['cantBeBlocked'], untilEndOfTurn: true },
            },
        } satisfies MtgCardDef;
