/** Bespoke hooks for reflection_of_kiki_jiki — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addModifier, addTrigger, findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { enterBattlefield, isCreatureNow } from '../../utils.js';
import { placeEntity } from '../../writes.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                mirror: {
                    name: 'Reflection of Kiki-Jiki: copy a creature', manaCost: '1', tapCost: true,
                    validateTargets: (state, targets, casterId, self) => {
                        const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                        if (!loc || loc.fieldName !== 'battlefield' || loc.playerId !== casterId) return 'Target a nonlegendary creature you control.';
                        const inst = loc.entity as MtgCardInstance;
                        if (targets[0] === self?.sourceId) return 'Kiki copies ANOTHER creature.';
                        if (!isCreatureNow(state, inst)) return `'${inst.name}' is not a creature.`;
                        if ((getCardBehavior(getMtgDsl(), inst).supertypes ?? []).includes('Legendary')) return `'${inst.name}' is legendary.`;
                        return true;
                    },
                    resolveEffect: (state, instance, controllerId, targets) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const perm = loc.entity as MtgCardInstance;
                        const overrides: Record<string, unknown> = {};
                        for (const key of ['power', 'toughness', 'subtypes', 'name'] as const) {
                            const own = (perm as unknown as Record<string, unknown>)[key];
                            if (own !== undefined) overrides[key] = own;
                        }
                        const { base: seq, bump } = mintFromSeq(state, 3);
                        const copyId = `token_${perm.entityId}_${controllerId}_${seq}`;
                        return [
                            bump,
                            placeEntity({
                                entity: { id: copyId, entityId: perm.entityId, name: perm.name, types: getCardBehavior(getMtgDsl(), perm).types, isToken: true, owner: controllerId, ...overrides } as { id: string; entityId: string } & Record<string, unknown>,
                                toField: 'battlefield', toPlayerId: controllerId,
                            }),
                            ...enterBattlefield(state, { id: copyId, entityId: perm.entityId }, controllerId, { placed: true }),
                            addModifier({ modifier: {
                                instanceId: `rush_${copyId}_${seq + 1}`,
                                sourceInstanceId: copyId, sourceTemplateId: 'reflection_of_kiki_jiki',
                                modifierKey: 'rush_haste', layer: 0, targetId: copyId,
                            } }),
                            addTrigger({ trigger: {
                                instanceId: `doom_${copyId}_${seq + 2}`,
                                sourceInstanceId: copyId, sourceTemplateId: 'reflection_of_kiki_jiki',
                                triggerKey: 'doom', order: 0,
                            } }),
                        ];
                    },
                },
            };

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                doom: {
                    on: 'END_STEP_BEGAN',
                    dynamicOnly: true,
                    handle: (state, self, _action, _index) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [{ type: 'CREATURE_DIED', payload: { entityId: self.id, toZone: 'graveyard', controllerId: loc.playerId!, permanentType: 'creature' } }];
                    },
                },
            };
