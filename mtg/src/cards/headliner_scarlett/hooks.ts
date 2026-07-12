/** Bespoke hooks for headliner_scarlett — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, impulseExile, isCreatureNow, registerModifier } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                stagefright: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        if (action.payload?.entityId !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        // "target player" — in 2p the meaningful target is the
                        // opponent (you'd never lock your own blockers). Auto-
                        // resolved like the other 2p "target opponent" ETBs (Grief,
                        // Archon). The set of affected creatures locks in now
                        // (CR 611.2c) — later arrivals can still block.
                        const target = state.players.find(p => p !== controller);
                        if (!target) return [];
                        return (state.fields.battlefield[target] || [])
                            .filter(c => isCreatureNow(state, c))
                            .flatMap(c => registerModifier(state, { key: 'no_block', sourceTemplateId: 'headliner_scarlett', sourceInstanceId: c.id, targetId: c.id }));
                    },
                },
                showtime: {
                    on: 'UPKEEP_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        const top = (state.fields.deck[controller] || [])[0];
                        return top ? impulseExile(state, top.id, controller) : [];
                    },
                },
            };
