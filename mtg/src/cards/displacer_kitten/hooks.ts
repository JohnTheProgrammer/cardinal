/** Bespoke hooks for displacer_kitten — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { enterBattlefield, expireSourceNotOnBattlefield, mintAbilityOnStack, postChoice, stampTriggerTargets } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                avoidance: {
                    on: 'SPELL_CAST',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        const castId = action.payload?.cardId as string | undefined;
                        const cast = castId ? state.fields.stack.find(c => c.id === castId) : undefined;
                        if (!cast || getCardBehavior(getMtgDsl(), cast).types.includes('creature')) return [];
                        return [
                            ...mintAbilityOnStack(state, abilityTemplateId('displacer_kitten', 'shift'), self.id, controller, [], index, { targetsPending: true }),
                            ...postChoice(state, choiceTemplateId('displacer_kitten', 'aim'), controller, {}, index),
                        ];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                aim: {
                    targeted: true,
                    name: 'Displacer Kitten: flicker up to one nonland permanent you control',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (t === null || t === undefined) return true; // up to one
                        if (typeof t !== 'string') return 'Answer must be { target } or { target: null }.';
                        const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === t);
                        if (!perm) return `'${t}' is not a permanent you control.`;
                        return !getCardBehavior(getMtgDsl(), perm).types.includes('land') ? true : `'${perm.name}' is a land.`;
                    },
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('displacer_kitten', 'shift'),
                            (answer as { target?: string | null }).target ? [(answer as { target: string }).target] : []),
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                shift: {
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const t = instance.counters?.targets as string | undefined;
                        if (!t) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const perm = loc.entity as MtgCardInstance;
                        const owner = (perm.owner as string | undefined) ?? loc.playerId!;
                        return [
                            moveEntity({ entityId: t, toField: 'exile', toPlayerId: owner }),
                            ...enterBattlefield(state, perm, owner),
                        ];
                    },
                },
            };
