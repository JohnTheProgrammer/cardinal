import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens, registerModifier, targetCreature } from '../../utils.js';

/** Bloodtithe Harvester — ETB Blood token (PERMANENT_ENTERED self) +
         *  sorcery-speed {T},Sac: target creature gets -X/-X, X = 2× Blood
         *  tokens you control (magnitude carried on the modifier's x counter). */
export const bloodtithe_harvester = {
            id: 'bloodtithe_harvester', name: 'Bloodtithe Harvester', types: ['creature'], manaCost: 'BR',
            text: 'When this creature enters, create a Blood token. {T}, Sacrifice this creature: Target creature gets -X/-X until end of turn, where X is twice the number of Blood tokens you control. Activate only as a sorcery.',
            subtypes: ['Vampire'], colors: ['B', 'R'], power: 3, toughness: 2,
            triggers: {
                bleed: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        return controller ? mintCreatureTokens(state, 'blood_token', controller, 1, { uniq: index }) : [];
                    },
                },
            },
            abilities: {
                exsanguinate: {
                    name: 'Bloodtithe Harvester: sacrifice, target creature gets -X/-X (X = 2× Blood)',
                    tapCost: true, sacrificeSourceCost: true,
                    activationCondition: (state, _source, controllerId) =>
                        state.turnState.activePlayerId === controllerId
                            && (state.turnState.phaseId === 'main1' || state.turnState.phaseId === 'main2')
                            && state.fields.stack.length === 0
                            ? true : 'Activate only as a sorcery.',
                    validateTargets: targetCreature('a creature'),
                    resolveEffect: (state, instance, controllerId, targets) => {
                        const blood = (state.fields.battlefield[controllerId] || [])
                            .filter(c => getCardBehavior(getMtgDsl(), c).id === 'blood_token').length;
                        const x = 2 * blood;
                        return x > 0 && findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!)
                            ? registerModifier(state, { key: 'harvester_wither', sourceTemplateId: 'bloodtithe_harvester', sourceInstanceId: instance.id, targetId: targets[0]!, counters: { x } })
                            : [];
                    },
                },
            },
            modifiers: {
                harvester_wither: {
                    calculatePower: (base: number, _s, _t, effect) => base - ((effect?.counters?.x as number | undefined) ?? 0),
                    calculateToughness: (base: number, _s, _t, effect) => base - ((effect?.counters?.x as number | undefined) ?? 0),
                    untilEndOfTurn: true,
                },
            },
        } satisfies MtgCardDef;
