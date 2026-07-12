/** Bespoke hooks for vivi_ornitier — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { calculatePower, expireSourceNotOnBattlefield } from '../../utils.js';

export const manaAbilities: NonNullable<MtgCardDef['manaAbilities']> = {
                surge: {
                    produces: '', noTap: true, oncePerTurn: true,
                    availableIf: (state, perm) =>
                        state.turnState.activePlayerId === findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, perm.id)?.playerId,
                    producesDynamic: (state, controllerId, payload) => {
                        const vivi = (state.fields.battlefield[controllerId] || []).find(c => c.entityId === 'vivi_ornitier');
                        if (!vivi) return '';
                        const x = calculatePower(state, vivi);
                        if (x <= 0) return '';
                        const u = Math.max(0, Math.min(x, Number((payload as { uCount?: unknown } | undefined)?.uCount ?? x)));
                        return 'U'.repeat(u) + 'R'.repeat(x - u);
                    },
                },
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                spark: {
                    on: 'SPELL_CAST',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        const castId = action.payload?.cardId as string | undefined;
                        const cast = castId ? state.fields.stack.find(c => c.id === castId) : undefined;
                        if (!cast || getCardBehavior(getMtgDsl(), cast).types.includes('creature')) return [];
                        return [
                            modifyEntityCounter({ entityId: self.id, counterKey: 'plus1', operation: 'add', value: 1 }),
                            ...state.players.filter(p => p !== controller).map(p =>
                                ({ type: 'DAMAGE_TARGET', payload: { targetId: p, amount: 1, sourceId: self.id } } as GameAction)),
                        ];
                    },
                },
            };
