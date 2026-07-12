/** Bespoke hooks for flame_of_anor — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { chosenOptionTargets, chosenOptions, currentSubtypes, currentTypes, destroyPermanent, isCreatureNow } from '../../utils.js';

export const validateOptions: NonNullable<MtgCardDef['validateOptions']> = (state, _card, casterId, options, optionTargets) => {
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
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _c, _targets) => {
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
            };
