/** Bespoke hooks for faebloom_trick — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { isCreatureNow, mintAbilityOnStack, mintCreatureTokens, postChoice, stampTriggerTargets } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) => {
                const actions = mintCreatureTokens(state, 'faerie_token', controllerId, 2);
                const hasVictim = state.players.some(p => p !== controllerId
                    && (state.fields.battlefield[p] || []).some(c => isCreatureNow(state, c)));
                if (hasVictim) {
                    actions.push(...mintAbilityOnStack(state, abilityTemplateId('faebloom_trick', 'snap'), instance.id, controllerId, [], instance.id, { targetsPending: true }));
                    actions.push(...postChoice(state, choiceTemplateId('faebloom_trick', 'snare'), controllerId, {}, instance.id));
                }
                return actions;
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                snap: {
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const t = instance.counters?.targets as string | undefined;
                        if (!t) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield'
                            ? [modifyEntityCounter({ entityId: t, counterKey: 'tapped', operation: 'set', value: true })]
                            : [];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                snare: {
                    targeted: true,
                    name: 'Faebloom Trick: tap target creature an opponent controls',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <opponent creature id> }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield' && loc.playerId !== chooserId
                            && isCreatureNow(state, loc.entity as MtgCardInstance)
                            ? true : `'${t}' is not a creature an opponent controls.`;
                    },
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('faebloom_trick', 'snap'), [(answer as { target: string }).target]),
                },
            };
