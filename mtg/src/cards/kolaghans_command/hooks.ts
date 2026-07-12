/** Bespoke hooks for kolaghans_command — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { chosenOptionTargets, chosenOptions, currentTypes, destroyPermanent, isCreatureNow, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const validateOptions: NonNullable<MtgCardDef['validateOptions']> = (state, _card, casterId, options, optionTargets) => {
                if (options.includes('reclaim')) {
                    const t = optionTargets['reclaim']?.[0];
                    const card = t ? (state.fields.graveyard[casterId] || []).find(c => c.id === t) : undefined;
                    if (!card || !getCardBehavior(getMtgDsl(), card).types.includes('creature')) {
                        return 'Reclaim mode: target must be a creature card in your graveyard.';
                    }
                }
                if (options.includes('disrupt')) {
                    const t = optionTargets['disrupt']?.[0];
                    if (!t || !state.players.includes(t)) return 'Discard mode: target must be a player.';
                }
                if (options.includes('smash')) {
                    const t = optionTargets['smash']?.[0];
                    const loc = t ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t) : null;
                    if (!loc || loc.fieldName !== 'battlefield'
                        || !currentTypes(state, loc.entity as MtgCardInstance).includes('artifact')) {
                        return 'Destroy mode: target must be an artifact on the battlefield.';
                    }
                }
                if (options.includes('bolt')) {
                    const t = optionTargets['bolt']?.[0];
                    const loc = t && !state.players.includes(t) ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t) : null;
                    const okPerm = !!loc && loc.fieldName === 'battlefield'
                        && (isCreatureNow(state, loc.entity as MtgCardInstance)
                            || currentTypes(state, loc.entity as MtgCardInstance).includes('planeswalker'));
                    if (!t || (!state.players.includes(t) && !okPerm)) return 'Damage mode: target must be any target (a creature, planeswalker, or player).';
                }
                return true;
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) => {
                const opts = chosenOptions(instance);
                const optTargets = chosenOptionTargets(instance);
                const actions: GameAction[] = [];
                if (opts.includes('reclaim')) {
                    const t = optTargets['reclaim']?.[0];
                    if (t && (state.fields.graveyard[controllerId] || []).some(c => c.id === t)) {
                        actions.push(moveEntity({ entityId: t, toField: 'hand', toPlayerId: controllerId }));
                    }
                }
                if (opts.includes('disrupt')) {
                    const t = optTargets['disrupt']?.[0];
                    if (t && (state.fields.hand[t] || []).length > 0) {
                        actions.push(...postChoice(state, choiceTemplateId('liliana_of_the_veil', 'toss'), t, {}, `${instance.id}_disrupt`));
                    }
                }
                if (opts.includes('smash')) {
                    const t = optTargets['smash']?.[0];
                    if (t && findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t)) {
                        actions.push(...destroyPermanent(state, t));
                    }
                }
                if (opts.includes('bolt')) {
                    const t = optTargets['bolt']?.[0];
                    if (t) actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: t, amount: 2, sourceId: instance.id } });
                }
                return actions;
            };
