/** Bespoke hooks for palace_jailer — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addEffect, findEntity, removeEffect } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { becomeMonarch, enterBattlefield, expireSourceNotOnBattlefield, isCreatureNow, mintAbilityOnStack, postChoice, stampTriggerTargets } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                coronation: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        return becomeMonarch(state, controller);
                    },
                },
                jail: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const victims = state.players.filter(p => p !== controller)
                            .some(p => (state.fields.battlefield[p] || []).some(c => isCreatureNow(state, c)));
                        if (!victims) return [];
                        return [
                            ...mintAbilityOnStack(state, abilityTemplateId('palace_jailer', 'jail'), self.id, controller, [], index, { targetsPending: true }),
                            ...postChoice(state, choiceTemplateId('palace_jailer', 'pick_prisoner'), controller, {}, index),
                        ];
                    },
                },
                // The standing crown-steal rule (CR 720.5), seeded once per game
                // as a player-anchored row (mtgCrownStealRow): combat damage to
                // the MONARCH hands the crown to the dealer's controller. Gating
                // on `targetId === monarch` (not "any player") is both the real
                // rule AND what keeps the pre-seeded row inert until someone is
                // crowned — so games with no monarch source behave identically.
                crown_steal: {
                    on: 'DAMAGE_DEALT',
                    dynamicOnly: true,
                    handle: (state, _self, action, _index) => {
                        const p = action.payload as { targetId?: string; sourceId?: string; combat?: boolean };
                        if (p.combat !== true || !p.sourceId) return [];
                        if (!state.counters.monarch || p.targetId !== state.counters.monarch) return [];
                        const dealer = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, p.sourceId)?.playerId;
                        return dealer ? becomeMonarch(state, dealer) : [];
                    },
                },
                // Anchored to the JAILED card in exile (inherited zone): an
                // opponent of the jailer taking the crown releases it.
                jail_release: {
                    on: 'MONARCH_CHANGED',
                    dynamicOnly: true,
                    inherited: true,
                    handle: (state, self, action, _index) => {
                        const jailer = ((state.effects ?? []).find(e => e.key === 'jail_release' && e.sourceInstanceId === self.id)?.counters?.jailer) as string | undefined;
                        const crowned = action.payload?.playerId as string | undefined;
                        if (!jailer || !crowned || crowned === jailer) return [];
                        const owner = ((self as MtgCardInstance).owner as string | undefined)
                            ?? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId ?? crowned;
                        return [
                            removeEffect({ instanceId: `jail_release_${self.id}` }),
                            ...enterBattlefield(state, self as MtgCardInstance, owner),
                        ];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                jail: {
                    activated: false,
                    resolveEffect: (state, instance, chooserId) => {
                        const t = instance.counters?.targets as string | undefined;
                        if (!t) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const perm = loc.entity as MtgCardInstance;
                        const jailer = (instance.counters?.controller as string | undefined) ?? chooserId;
                        return [
                            moveEntity({ entityId: t, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! }),
                            addEffect({ effect: {
                                instanceId: `jail_release_${t}`,
                                sourceInstanceId: t,
                                sourceTemplateId: 'palace_jailer',
                                kind: 'trigger', key: 'jail_release', order: 0,
                                counters: { jailer },
                            } }),
                        ];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                pick_prisoner: {
                    targeted: true,
                    name: "Palace Jailer: exile target creature an opponent controls",
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <opponent creature id> }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield' && loc.playerId !== chooserId
                            && isCreatureNow(state, loc.entity as MtgCardInstance)
                            ? true : `'${t}' is not a creature an opponent controls.`;
                    },
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('palace_jailer', 'jail'), [(answer as { target: string }).target]),
                },
            };
