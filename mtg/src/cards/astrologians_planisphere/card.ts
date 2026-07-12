import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { enterBattlefield, expireSourceNotOnBattlefield } from '../../utils.js';
import { placeEntity } from '../../writes.js';
import { equipmentDef } from '../shared/builders.js';

export const astrologians_planisphere = equipmentDef({
            id: 'astrologians_planisphere', name: "Astrologian's Planisphere", manaCost: '1U', equipCost: '2',
            text: 'Job select (When this Equipment enters, create a 1/1 colorless Hero creature token, then attach this to it.)\nEquipped creature is a Wizard in addition to its other types and has "Whenever you cast a noncreature spell and whenever you draw your third card each turn, put a +1/+1 counter on this creature."\nDiana — Equip {2}',
            modifiers: {
                astrologian_wizard: {
                    aura: true,
                    matchTarget: (state, source, target) =>
                        (findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.entity as MtgCardInstance | undefined)?.counters?.attachedTo === target.id,
                    modifySubtypes: (subs: string[]) => subs.includes('Wizard') ? subs : [...subs, 'Wizard'],
                },
            },
            triggers: {
                // Job select: mint a 1/1 Hero and attach on entry.
                job_select: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const { base: seq, bump } = mintFromSeq(state);
                        const heroId = `token_hero_token_${controller}_${seq}`;
                        return [
                            bump,
                            placeEntity({
                                entity: { id: heroId, entityId: 'hero_token', name: 'Hero', types: ['creature'], isToken: true, owner: controller },
                                toField: 'battlefield', toPlayerId: controller,
                            }),
                            ...enterBattlefield(state, { id: heroId, entityId: 'hero_token' }, controller, { placed: true }),
                            modifyEntityCounter({ entityId: self.id, counterKey: 'attachedTo', operation: 'set', value: heroId }),
                            modifyEntityCounter({ entityId: self.id, counterKey: 'attachedSeq', operation: 'set', value: seq }),
                        ];
                    },
                },
                // Granted "whenever you cast a noncreature spell": +1/+1 on the
                // equipped creature. Only while attached (attachedTo set).
                study: {
                    on: 'SPELL_CAST',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        const equipped = (self as MtgCardInstance).counters?.attachedTo as string | undefined;
                        if (!controller || !equipped || action.playerId !== controller) return [];
                        const castId = action.payload?.cardId as string | undefined;
                        const castLoc = castId ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, castId) : null;
                        if (!castLoc || getCardBehavior(getMtgDsl(), castLoc.entity as MtgCardInstance).types.includes('creature')) return [];
                        return [modifyEntityCounter({ entityId: equipped, counterKey: 'plus1', operation: 'add', value: 1 })];
                    },
                },
                // Granted "whenever you draw your third card each turn": +1/+1.
                third_draw: {
                    on: 'CARD_DRAWN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        const equipped = (self as MtgCardInstance).counters?.attachedTo as string | undefined;
                        if (!controller || !equipped) return [];
                        if (action.payload?.playerId !== controller || (action.payload?.ordinal as number | undefined) !== 3) return [];
                        return [modifyEntityCounter({ entityId: equipped, counterKey: 'plus1', operation: 'add', value: 1 })];
                    },
                },
            },
        });
