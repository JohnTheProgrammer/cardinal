/** Bespoke hooks for three_steps_ahead — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { chosenOptionTargets, chosenOptions, enumerateIdCombinations, mintCreatureTokens, postChoice, targetCreature } from '../../utils.js';

export const validateOptions: NonNullable<MtgCardDef['validateOptions']> = (state, _card, casterId, options, optionTargets) => {
                if (options.includes('counter')) {
                    const t = optionTargets['counter']?.[0];
                    const target = t ? state.fields.stack.find(c => c.id === t) : undefined;
                    if (!target) return `Counter mode: '${t}' is not a spell on the stack.`;
                    if (getCardBehavior(getMtgDsl(), target).types.includes('ability')) {
                        return `Counter mode: '${target.name}' is an ability, not a spell.`;
                    }
                }
                if (options.includes('copy')) {
                    const r = targetCreature('a creature you control', { controller: 'self' })(state, optionTargets['copy'] ?? [], casterId);
                    if (r !== true) return `Copy mode: ${r}`;
                }
                return true;
            };

            // Flat targets = the union of the modes' targets; each must be a
            // stack spell OR an own battlefield creature (mode-specific
            // semantics live in validateOptions; this union check is what the
            // resolution-time fizzle rule re-runs).
export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets, casterId) => {
                for (const t of targets) {
                    const onStack = state.fields.stack.some(c => c.id === t);
                    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                    const ownCreature = loc?.fieldName === 'battlefield' && loc.playerId === casterId
                        && getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance).types.includes('creature');
                    if (!onStack && !ownCreature) return `'${t}' is not a legal target.`;
                }
                return true;
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) => {
                const opts = chosenOptions(instance);
                const optTargets = chosenOptionTargets(instance);
                const actions: GameAction[] = [];
                if (opts.includes('counter')) {
                    const t = optTargets['counter']?.[0];
                    if (t && state.fields.stack.some(c => c.id === t)) {
                        actions.push({ type: 'SPELL_COUNTERED', payload: { targetId: t } });
                    }
                }
                if (opts.includes('copy')) {
                    const t = optTargets['copy']?.[0];
                    const loc = t ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t) : null;
                    if (loc && loc.fieldName === 'battlefield') {
                        // Copiable values include a copy effect's own overrides
                        // (CR 707.2): copying an offspring 1/1 yields a 1/1,
                        // so read the INSTANCE's printed values, not the
                        // template's. (+1/+1 counters are still not copied.)
                        const inst = loc.entity as unknown as Record<string, unknown>;
                        actions.push(...mintCreatureTokens(state, (loc.entity as MtgCardInstance).entityId, controllerId, 1, {
                            overrides: {
                                ...(inst.power !== undefined ? { power: inst.power } : {}),
                                ...(inst.toughness !== undefined ? { toughness: inst.toughness } : {}),
                            },
                        }));
                    }
                }
                if (opts.includes('draw')) {
                    actions.push({ type: 'DRAW_CARD', payload: { playerId: controllerId, count: 2 } });
                    actions.push(...postChoice(state, choiceTemplateId('three_steps_ahead', 'discard'), controllerId, {}, instance.id));
                }
                return actions;
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                discard: {
                    name: 'Discard a card',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const d = (answer as { discard?: unknown })?.discard;
                        if (!Array.isArray(d) || d.length !== 1 || typeof d[0] !== 'string') {
                            return 'Answer must be { discard: [<one card id from your hand>] }.';
                        }
                        if (!(state.fields.hand[chooserId] || []).some(c => c.id === d[0])) {
                            return `'${d[0]}' is not in your hand.`;
                        }
                        return true;
                    },
                    // `{discard: [one hand id]}` — a single-element ARRAY the generic
                    // soup can't brew (it emits scalar `{discard: id}`); enumerate one
                    // answer per hand card (posted only after drawing two, so non-empty).
                    enumerateAnswers: (state, _choice, chooserId) => {
                        const hand = (state.fields.hand[chooserId] || []).map(c => c.id);
                        return enumerateIdCombinations(hand, 1).map(discard => ({ discard }));
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) => [
                        { type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: (answer as { discard: string[] }).discard[0] } },
                    ],
                },
            };
