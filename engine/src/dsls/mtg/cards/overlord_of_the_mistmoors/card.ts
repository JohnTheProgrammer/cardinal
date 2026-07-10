import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { GameState } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { chosenMethod, expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

export const overlord_of_the_mistmoors = {
            id: 'overlord_of_the_mistmoors', name: 'Overlord of the Mistmoors', types: ['enchantment', 'creature'], manaCost: '5WW',
            text: 'Impending 4 — {2}{W}{W}. Whenever this permanent enters or attacks, create two 2/1 white Insect creature tokens with flying.',
            subtypes: ['Avatar', 'Horror'], power: 6, toughness: 6,
            staticAbilities: ['impending_shell'],
            alternateCosts: {
                impending: { name: 'Impending 4 — {2}{W}{W}', cost: { mana: '2WW' } },
            },
            triggers: {
                swarm: {
                    on: ['PERMANENT_ENTERED', 'DECLARE_ATTACKERS'],
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        if (action.type === 'PERMANENT_ENTERED' && (action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (action.type === 'DECLARE_ATTACKERS' && !((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        return mintCreatureTokens(state, 'insect_flying_token', controller, 2, { uniq: index });
                    },
                },
                impend: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (chosenMethod(self as MtgCardInstance) !== 'impending') return [];
                        return [modifyEntityCounter({ entityId: self.id, counterKey: 'time', operation: 'set', value: 4 })];
                    },
                },
                tick: {
                    on: 'END_STEP_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        const t = (self.counters?.time as number | undefined) ?? 0;
                        return t > 0 ? [modifyEntityCounter({ entityId: self.id, counterKey: 'time', operation: 'add', value: -1 })] : [];
                    },
                },
            },
            modifiers: {
                impending_shell: {
                    modifyTypes: (types: string[], _s: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, target: MtgCardInstance) =>
                        ((target.counters?.time as number | undefined) ?? 0) > 0 ? types.filter(t => t !== 'creature') : types,
                },
            },
        } satisfies MtgCardDef;
