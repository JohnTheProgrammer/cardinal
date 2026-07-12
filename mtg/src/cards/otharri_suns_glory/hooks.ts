/** Bespoke hooks for otharri_suns_glory — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { enterBattlefield, expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                sunrise: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        // "for each experience counter you have" — AFTER the +1.
                        const newExp = (state.counters.experience[controller] ?? 0) + 1;
                        return [
                            modifyCounter({ counterId: 'experience', playerId: controller, operation: 'add', value: 1 }),
                            ...mintCreatureTokens(state, 'rebel_token', controller, newExp, { uniq: index,
                                enterCounters: { tapped: true, attacking: true, attackTarget: '' },
                            }),
                        ];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                rekindle: {
                    name: "Otharri: return from graveyard tapped",
                    manaCost: '2RW', activateFromGraveyard: true,
                    costComponents: { tapPermanents: { subtype: 'Rebel', count: 1 } },
                    resolveEffect: (state, instance, controllerId, _t) => {
                        const src = instance.counters!.source as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, src);
                        if (!loc || loc.fieldName !== 'graveyard') return [];
                        const card = loc.entity as MtgCardInstance;
                        return [
                            ...enterBattlefield(state, card, controllerId),
                            modifyEntityCounter({ entityId: src, counterKey: 'tapped', operation: 'set', value: true }),
                        ];
                    },
                },
            };
