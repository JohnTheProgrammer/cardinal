import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, gainControl } from '../../utils.js';

export const coveted_jewel = {
            id: 'coveted_jewel', name: 'Coveted Jewel', types: ['artifact'], manaCost: '6',
            text: 'When Coveted Jewel enters, draw three cards.\n{T}: Add three mana of any one color.\nWhenever one or more creatures an opponent controls attack you and aren\'t blocked, that player draws three cards and gains control of Coveted Jewel. Untap it.',
            manaAbilities: {
                w: { produces: 'WWW' }, u: { produces: 'UUU' }, b: { produces: 'BBB' },
                r: { produces: 'RRR' }, g: { produces: 'GGG' },
            },
            triggers: {
                draw3: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        if (action.payload?.entityId !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        return controller ? [{ type: 'DRAW_CARD', payload: { playerId: controller, count: 3 } }] : [];
                    },
                },
                steal: {
                    on: 'DAMAGE_DEALT',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const p = action.payload as { targetId: string; sourceId?: string; combat?: boolean };
                        if (p.combat !== true || !state.players.includes(p.targetId)) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        // "attack YOU": the Jewel's controller is the damaged player.
                        if (!controller || p.targetId !== controller) return [];
                        const active = state.turnState.activePlayerId!;
                        if (active === controller) return [];
                        // Batch-safe: several unblocked attackers connecting fire this
                        // trigger once EACH in one settle. Compute the active player's
                        // full set of unblocked attackers aimed at us (attackTarget ''
                        // = the defending player) and act only for the lowest-id one,
                        // so "one or more … draws three / gains control" fires once.
                        const unblocked = (state.fields.battlefield[active] || [])
                            .filter(c => c.counters?.attacking && !c.counters?.blocked
                                && ((c.counters?.attackTarget as string | undefined) || '') === '')
                            .map(c => c.id).sort();
                        if (unblocked.length === 0 || p.sourceId !== unblocked[0]) return [];
                        return [
                            { type: 'DRAW_CARD', payload: { playerId: active, count: 3 } },
                            ...gainControl(state, self.id, active),
                            modifyEntityCounter({ entityId: self.id, counterKey: 'tapped', operation: 'set', value: false }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
