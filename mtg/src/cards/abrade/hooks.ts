/** Bespoke hooks for abrade — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { chosenOptionTargets, chosenOptions, destroyPermanent } from '../../utils.js';

export const validateOptions: NonNullable<MtgCardDef['validateOptions']> = (state, _card, _casterId, options, optionTargets) => {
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
            };

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) => {
                for (const t of targets) {
                    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                    if (!loc || loc.fieldName !== 'battlefield') return `'${t}' is not on the battlefield.`;
                }
                return true;
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _c, _targets) => {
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
            };
