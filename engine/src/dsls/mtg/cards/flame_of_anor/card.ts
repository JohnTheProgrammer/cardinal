import { findEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { chosenOptionTargets, chosenOptions, currentSubtypes, currentTypes, destroyPermanent, isCreatureNow } from '../../utils.js';

/** Flame of Anor — "choose one; if you control a Wizard as you cast,
         *  choose two instead" — Abrade's zero-cost optionalCosts with max 2,
         *  and validateOptions gating the second mode on a Wizard. */
export const flame_of_anor = {
            id: 'flame_of_anor', name: 'Flame of Anor', types: ['instant'], manaCost: '1UR',
            text: 'Choose one. If you control a Wizard as you cast this spell, you may choose two instead. • Target player draws two cards. • Destroy target artifact. • Flame of Anor deals 5 damage to target creature.',
            colors: ['U', 'R'],
            optionalCosts: {
                min: 1, max: 2,
                options: {
                    draw: { cost: '0', name: 'Target player draws two cards', targets: { min: 1, max: 1 } },
                    smash: { cost: '0', name: 'Destroy target artifact', targets: { min: 1, max: 1 } },
                    burn: { cost: '0', name: 'Deal 5 damage to target creature', targets: { min: 1, max: 1 } },
                },
            },
            validateOptions: (state, _card, casterId, options, optionTargets) => {
                if (options.length === 2 && !(state.fields.battlefield[casterId] || []).some(c =>
                    currentSubtypes(state, c).includes('Wizard'))) {
                    return 'You may choose two modes only if you control a Wizard.';
                }
                if (options.includes('draw')) {
                    const t = optionTargets['draw']?.[0];
                    if (!t || !state.players.includes(t)) return 'Draw mode: target must be a player.';
                }
                if (options.includes('smash')) {
                    const t = optionTargets['smash']?.[0];
                    const loc = t ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t) : null;
                    if (!loc || loc.fieldName !== 'battlefield'
                        || !currentTypes(state, loc.entity as MtgCardInstance).includes('artifact')) {
                        return 'Destroy mode: target must be an artifact on the battlefield.';
                    }
                }
                if (options.includes('burn')) {
                    const t = optionTargets['burn']?.[0];
                    const loc = t ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t) : null;
                    if (!loc || loc.fieldName !== 'battlefield' || !isCreatureNow(state, loc.entity as MtgCardInstance)) {
                        return 'Damage mode: target must be a creature on the battlefield.';
                    }
                }
                return true;
            },
            resolveEffect: (state, instance, _c, _targets) => {
                const opts = chosenOptions(instance);
                const optTargets = chosenOptionTargets(instance);
                const actions: GameAction[] = [];
                if (opts.includes('draw')) {
                    const t = optTargets['draw']?.[0];
                    if (t) actions.push({ type: 'DRAW_CARD', payload: { playerId: t, count: 2 } });
                }
                if (opts.includes('smash')) {
                    const t = optTargets['smash']?.[0];
                    if (t && findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t)) actions.push(...destroyPermanent(state, t));
                }
                if (opts.includes('burn')) {
                    const t = optTargets['burn']?.[0];
                    if (t) actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: t, amount: 5, sourceId: instance.id } });
                }
                return actions;
            },
        } satisfies MtgCardDef;
