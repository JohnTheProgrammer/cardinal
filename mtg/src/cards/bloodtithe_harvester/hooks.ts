/** Bespoke hooks for bloodtithe_harvester — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens, registerModifier, targetCreature } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                bleed: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        return controller ? mintCreatureTokens(state, 'blood_token', controller, 1, { uniq: index }) : [];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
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
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                harvester_wither: {
                    calculatePower: (base: number, _s, _t, effect) => base - ((effect?.counters?.x as number | undefined) ?? 0),
                    calculateToughness: (base: number, _s, _t, effect) => base - ((effect?.counters?.x as number | undefined) ?? 0),
                    untilEndOfTurn: true,
                },
            };
