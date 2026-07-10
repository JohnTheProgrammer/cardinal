import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { chosenOptionTargets, chosenOptions, currentTypes, destroyPermanent, isCreatureNow, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Kolaghan's Command — "choose two" modal (Abrade's zero-cost
         *  optionalCosts, min 2 / max 2). Discard mode reuses Liliana's toss
         *  choice; graveyard-return reads the caster's graveyard. */
export const kolaghans_command = {
            id: 'kolaghans_command', name: "Kolaghan's Command", types: ['instant'], manaCost: '1BR',
            text: 'Choose two — • Return target creature card from your graveyard to your hand. • Target player discards a card. • Destroy target artifact. • Kolaghan\'s Command deals 2 damage to any target.',
            colors: ['B', 'R'],
            optionalCosts: {
                min: 2, max: 2,
                options: {
                    reclaim: { cost: '0', name: 'Return target creature card from your graveyard to your hand', targets: { min: 1, max: 1 } },
                    disrupt: { cost: '0', name: 'Target player discards a card', targets: { min: 1, max: 1 } },
                    smash: { cost: '0', name: 'Destroy target artifact', targets: { min: 1, max: 1 } },
                    bolt: { cost: '0', name: "Kolaghan's Command deals 2 damage to any target", targets: { min: 1, max: 1 } },
                },
            },
            validateOptions: (state, _card, casterId, options, optionTargets) => {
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
            },
            resolveEffect: (state, instance, controllerId, _targets) => {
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
            },
        } satisfies MtgCardDef;
