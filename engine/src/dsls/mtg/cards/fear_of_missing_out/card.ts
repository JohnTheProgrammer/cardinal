import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { cardTypeCountInGraveyards, expireSourceNotOnBattlefield, isCreatureNow, mintAbilityOnStack, postChoice, postChoiceIfSatisfiable, stampTriggerTargets } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

/**
         * Fear of Missing Out — {1}{R} Enchantment Creature 2/3:
         *   "When this enters, discard a card, then draw a card.
         *    Delirium — Whenever this attacks for the first time each turn, if
         *    there are four or more card types among cards in your graveyard,
         *    untap target creature. After this phase, there is an additional
         *    combat phase."
         *
         * Three seams:
         *  - ETB loot: a discard-a-card choice whose resolution DISCARDs then
         *    DRAWs (order matters — you draw the replacement after discarding).
         *    Skipped straight to the draw when the hand is empty (nothing to
         *    discard), keeping the choice satisfiable (THE TOTALITY LAW).
         *  - "attacks for the first time each turn" — the `activations_fomo`
         *    latch (Heartfire Hero's valiant pattern; swept at cleanup, reset on
         *    re-entry). The latch is spent on the first attack REGARDLESS of
         *    delirium, so an un-delirious first attack still uses it up.
         *  - The additional combat phase rides the `extra_combats` counter
         *    (combat_end reroutes to combat_start while positive). The untap and
         *    the extra combat live in ONE stack ability so the single-target
         *    fizzle rule applies (if the target is gone on resolution, neither
         *    the untap nor the extra combat happens — CR 608.2b).
         */
export const fear_of_missing_out = {
            id: 'fear_of_missing_out', name: 'Fear of Missing Out',
            types: ['enchantment', 'creature'], manaCost: '1R',
            text: 'When Fear of Missing Out enters, discard a card, then draw a card.\nDelirium — Whenever Fear of Missing Out attacks for the first time each turn, if there are four or more card types among cards in your graveyard, untap target creature. After this phase, there is an additional combat phase.',
            subtypes: ['Nightmare'], power: 2, toughness: 3,
            triggers: {
                fomo_loot: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        // Nothing to discard → skip the (unsatisfiable) discard
                        // choice and go straight to the draw.
                        return postChoiceIfSatisfiable(state, choiceTemplateId('fear_of_missing_out', 'loot'), controller, {}, index,
                            (state.fields.hand[controller] || []).length > 0,
                            [{ type: 'DRAW_CARD', payload: { playerId: controller } }]);
                    },
                },
                fomo_attack: {
                    on: 'DECLARE_ATTACKERS',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
                        // First time each turn: the latch is spent on the first
                        // attack even if delirium isn't met.
                        if (((self.counters?.['activations_fomo'] as number | undefined) ?? 0) >= 1) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const actions: GameAction[] = [
                            modifyEntityCounter({ entityId: self.id, counterKey: 'activations_fomo', operation: 'add', value: 1 }),
                        ];
                        // Intervening if: four or more card types in YOUR graveyard.
                        if (cardTypeCountInGraveyards(state, [controller]) < 4) return actions;
                        actions.push(...mintAbilityOnStack(state, abilityTemplateId('fear_of_missing_out', 'untap'), self.id, controller, [], index, { targetsPending: true }));
                        actions.push(...postChoice(state, choiceTemplateId('fear_of_missing_out', 'pick'), controller, {}, index));
                        return actions;
                    },
                },
            },
            abilities: {
                untap: {
                    activated: false,
                    resolveEffect: (state, instance, controllerId) => {
                        const t = instance.counters?.targets as string | undefined;
                        if (!t) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        // Single-target fizzle: a gone/non-creature target counters
                        // the whole ability, so the extra combat is lost too.
                        if (!loc || loc.fieldName !== 'battlefield' || !isCreatureNow(state, loc.entity as MtgCardInstance)) return [];
                        return [
                            modifyEntityCounter({ entityId: t, counterKey: 'tapped', operation: 'set', value: false }),
                            modifyCounter({ counterId: 'extra_combats', playerId: controllerId, operation: 'add', value: 1 }),
                        ];
                    },
                },
            },
            choices: {
                loot: {
                    name: 'Fear of Missing Out: discard a card (then draw a card)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const d = (answer as { discard?: unknown })?.discard;
                        if (typeof d !== 'string') return 'Answer must be { discard: <one card id from your hand> }.';
                        if (!(state.fields.hand[chooserId] || []).some(c => c.id === d)) {
                            return `'${d}' is not in your hand.`;
                        }
                        return true;
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) => [
                        { type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: (answer as { discard: string }).discard } },
                        { type: 'DRAW_CARD', payload: { playerId: chooserId } },
                    ],
                },
                pick: {
                    targeted: true,
                    name: 'Fear of Missing Out: untap target creature',
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <creature id> }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield' && isCreatureNow(state, loc.entity as MtgCardInstance)
                            ? true : `'${t}' is not a creature.`;
                    },
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('fear_of_missing_out', 'untap'), [(answer as { target: string }).target]),
                },
            },
        } satisfies MtgCardDef;
