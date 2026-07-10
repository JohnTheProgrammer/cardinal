import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { chosenOptionTargets, chosenOptions, destroyPermanent } from '../../utils.js';

/** Abrade — "Choose one —" modal via zero-cost optional costs (the
         *  Spree machinery with {0} modes, min 1 max 1). */
export const abrade = {
            id: 'abrade', name: 'Abrade', types: ['instant'], manaCost: '1R',
            text: 'Choose one — • Abrade deals 3 damage to target creature. • Destroy target artifact.',
            optionalCosts: {
                min: 1, max: 1,
                options: {
                    damage: { cost: '0', name: 'Deal 3 damage to target creature', targets: { min: 1, max: 1 } },
                    smash: { cost: '0', name: 'Destroy target artifact', targets: { min: 1, max: 1 } },
                },
            },
            validateOptions: (state, _card, _casterId, options, optionTargets) => {
                if (options.includes('damage')) {
                    const t = optionTargets['damage']?.[0];
                    const loc = t ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t) : null;
                    if (!loc || loc.fieldName !== 'battlefield'
                        || !getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance).types.includes('creature')) {
                        return 'Damage mode: target must be a creature on the battlefield.';
                    }
                }
                if (options.includes('smash')) {
                    const t = optionTargets['smash']?.[0];
                    const loc = t ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t) : null;
                    if (!loc || loc.fieldName !== 'battlefield'
                        || !getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance).types.includes('artifact')) {
                        return 'Destroy mode: target must be an artifact on the battlefield.';
                    }
                }
                return true;
            },
            validateTargets: (state, targets) => {
                for (const t of targets) {
                    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                    if (!loc || loc.fieldName !== 'battlefield') return `'${t}' is not on the battlefield.`;
                }
                return true;
            },
            resolveEffect: (state, instance, _c, _targets) => {
                const opts = chosenOptions(instance);
                const optTargets = chosenOptionTargets(instance);
                const actions: GameAction[] = [];
                if (opts.includes('damage')) {
                    const t = optTargets['damage']?.[0];
                    if (t) actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: t, amount: 3, sourceId: instance.id } });
                }
                if (opts.includes('smash')) {
                    const t = optTargets['smash']?.[0];
                    if (t) actions.push(...destroyPermanent(state, t));
                }
                return actions;
            },
        } satisfies MtgCardDef;
