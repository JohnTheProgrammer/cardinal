/** Bespoke hooks for woodfall_primus — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { currentTypes, destroyPermanent, enterBattlefield, mintAbilityOnStack, postChoice, stampTriggerTargets } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                smash: {
                    on: 'PERMANENT_ENTERED',
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const hasTarget = state.players.some(p => (state.fields.battlefield[p] || [])
                            .some(c => !currentTypes(state, c).includes('creature')));
                        if (!hasTarget) return []; // no legal target → no destroy
                        return [
                            ...mintAbilityOnStack(state, abilityTemplateId('woodfall_primus', 'smash'), self.id, controller, [], index, { targetsPending: true }),
                            ...postChoice(state, choiceTemplateId('woodfall_primus', 'smash_target'), controller, {}, self.id),
                        ];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                smash: {
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const t = instance.counters?.targets as string | undefined;
                        return t ? destroyPermanent(state, t) : [];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                smash_target: {
                    name: 'Woodfall Primus: destroy target noncreature permanent',
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <noncreature permanent id> }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield' && !currentTypes(state, loc.entity as MtgCardInstance).includes('creature')
                            ? true : `'${t}' is not a noncreature permanent on the battlefield.`;
                    },
                    enumerateAnswers: (state) => state.players.flatMap(p => (state.fields.battlefield[p] || [])
                        .filter(c => !currentTypes(state, c).includes('creature'))
                        .map(c => ({ target: c.id }))),
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('woodfall_primus', 'smash'), [(answer as { target: string }).target]),
                },
            };

export const handleDeath: NonNullable<MtgCardDef['handleDeath']> = (state, instance) => {
                if (((instance.counters?.plus1 as number | undefined) ?? 0) < 0) return []; // had a −1/−1 → no persist
                const owner = (instance.owner as string | undefined)
                    ?? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, instance.id)?.playerId;
                if (!owner) return [];
                return [
                    ...enterBattlefield(state, instance, owner),
                    modifyEntityCounter({ entityId: instance.id, counterKey: 'plus1', operation: 'add', value: -1 }),
                ];
            };
