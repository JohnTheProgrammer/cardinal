/** Bespoke hooks for collective_brutality — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, revealEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { chosenOptionTargets, chosenOptions, gainLife, isCreatureNow, postChoice, registerModifier } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const validateOptions: NonNullable<MtgCardDef['validateOptions']> = (state, _card, casterId, options, optionTargets) => {
                for (const mode of ['expose', 'drain'] as const) {
                    if (options.includes(mode)) {
                        const t = optionTargets[mode]?.[0];
                        if (!t || !state.players.includes(t) || t === casterId) return `${mode} mode: target must be an opponent.`;
                    }
                }
                if (options.includes('wither')) {
                    const t = optionTargets['wither']?.[0];
                    const loc = t ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t) : null;
                    if (!loc || loc.fieldName !== 'battlefield' || !isCreatureNow(state, loc.entity as MtgCardInstance)) {
                        return 'wither mode: target must be a creature on the battlefield.';
                    }
                }
                return true;
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) => {
                const opts = chosenOptions(instance);
                const optTargets = chosenOptionTargets(instance);
                const actions: GameAction[] = [];
                if (opts.includes('expose')) {
                    const t = optTargets['expose']?.[0];
                    if (t) {
                        const hand = state.fields.hand[t] || [];
                        actions.push(...hand.map(c => revealEntity({ entityIds: [c.id], toPlayers: [controllerId] })));
                        actions.push(...postChoice(state, choiceTemplateId('duress', 'pick'), controllerId, { victim: t, filter: 'instant_sorcery' }, `${instance.id}_expose`));
                    }
                }
                if (opts.includes('wither')) {
                    const t = optTargets['wither']?.[0];
                    if (t && findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t)) {
                        actions.push(...registerModifier(state, { key: 'wither', sourceTemplateId: 'collective_brutality', sourceInstanceId: instance.id, targetId: t }));
                    }
                }
                if (opts.includes('drain')) {
                    const t = optTargets['drain']?.[0];
                    if (t) {
                        actions.push(modifyCounter({ counterId: 'health', playerId: t, operation: 'add', value: -2 }));
                        actions.push(...gainLife(state, controllerId, 2));
                    }
                }
                return actions;
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                wither: { calculatePower: (base) => base - 2, calculateToughness: (base) => base - 2, untilEndOfTurn: true },
            };
