import { findEntity, getCardBehavior, modifyEntityCounter, revealEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow, mintAbilityOnStack, mintCreatureTokens, postChoice, stampTriggerTargets } from '../../utils.js';

/** Twilight Diviner — surveil 2 + a once-each-turn (turn-stamp latch)
         *  copy of a creature that ENTERED FROM A GRAVEYARD (the new
         *  PERMANENT_ENTERED fromField provenance, or a graveyard cast\'s
         *  fromZone stamp). */
export const twilight_diviner = {
            id: 'twilight_diviner', name: 'Twilight Diviner', types: ['creature'], manaCost: '2B',
            text: "When this creature enters, surveil 2.\nWhenever one or more other creatures you control enter, if they entered or were cast from a graveyard, create a token that's a copy of one of them. This ability triggers only once each turn.",
            subtypes: ['Elf', 'Cleric'], power: 3, toughness: 3,
            triggers: {
                study: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const n = Math.min(2, (state.fields.deck[controller] || []).length);
                        if (n === 0) return [];
                        return [
                            revealEntity({ field: 'deck', fieldPlayerId: controller, index: 0, amount: n, toPlayers: [controller] }),
                            ...postChoice(state, 'surveil_bin', controller, { n }, index),
                        ];
                    },
                },
                // "Whenever one or more OTHER creatures you control enter…" —
                // coalesced ONCE per batch (CR 603.2a): simultaneous
                // graveyard-origin entrants are gathered into a SINGLE firing
                // that offers a choice of which to copy (not one copy of the
                // first). Once each turn via a turn-stamped latch.
                echo: {
                    on: 'PERMANENT_ENTERED',
                    coalesceBatch: true,
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const batch = (action.payload?.coalescedActions as GameAction[] | undefined) ?? [action];
                        // Gather every other creature you control that entered
                        // from a graveyard in this batch — reanimation (fromField)
                        // or a graveyard cast (the stack instance's fromZone stamp).
                        const candidates: string[] = [];
                        for (const a of batch) {
                            const enteredId = a.payload?.entityId as string | undefined;
                            if (!enteredId || enteredId === self.id || candidates.includes(enteredId)) continue;
                            const entered = (state.fields.battlefield[controller] || []).find(c => c.id === enteredId);
                            if (!entered || !isCreatureNow(state, entered)) continue;
                            const fromGy = a.payload?.fromField === 'graveyard' || entered.counters?.fromZone === 'graveyard';
                            if (fromGy) candidates.push(enteredId);
                        }
                        if (candidates.length === 0) return [];
                        // Once each turn: a turn-stamped latch on the Diviner.
                        if (((self as MtgCardInstance).counters?.echo_turn as number | undefined) === state.turnState.turnNumber) return [];
                        return [
                            modifyEntityCounter({ entityId: self.id, counterKey: 'echo_turn', operation: 'set', value: state.turnState.turnNumber }),
                            // Targeted-trigger idiom: mint the copy ability
                            // targetsPending, post the "which to copy" choice; the
                            // choice stamps the chosen entrant as the ability's target.
                            ...mintAbilityOnStack(state, abilityTemplateId('twilight_diviner', 'echo'), self.id, controller, [], index, { targetsPending: true }),
                            ...postChoice(state, choiceTemplateId('twilight_diviner', 'pick'), controller, { candidates: candidates.join(',') }, index),
                        ];
                    },
                },
            },
            abilities: {
                echo: {
                    activated: false,
                    validateTargets: (state, targets, controllerId) => {
                        if (targets.length !== 1) return 'Requires one creature to copy.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        if (!loc || loc.fieldName !== 'battlefield' || loc.playerId !== controllerId) return `'${targets[0]}' is not a creature you control.`;
                        return isCreatureNow(state, loc.entity as MtgCardInstance) ? true : `'${targets[0]}' is not a creature.`;
                    },
                    resolveEffect: (state, instance, controllerId, targets) => {
                        const t = targets[0];
                        const controller = (instance.counters?.controller as string | undefined) ?? controllerId;
                        if (!t) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const perm = loc.entity as MtgCardInstance;
                        const b = getCardBehavior(getMtgDsl(), perm);
                        // Printed-value copy token (the Esika/Fractured idiom).
                        return mintCreatureTokens(state, perm.entityId, controller, 1, {
                            overrides: {
                                name: perm.name,
                                ...(b.power !== undefined ? { power: b.power } : {}),
                                ...(b.toughness !== undefined ? { toughness: b.toughness } : {}),
                            },
                        });
                    },
                },
            },
            choices: {
                pick: {
                    name: "Twilight Diviner: choose which entered creature to copy",
                    // Authored enumeration (batch-5 pool sweep, task #6): the
                    // answer key is not soup-brewable — the choice was latent-
                    // unanswerable at the seat until enumerated here.
                    enumerateAnswers: (_state, choice) =>
                        (((choice.counters?.candidates as string | undefined) ?? '').split(',').filter(Boolean))
                            .map(id => ({ copy: id })),
                    validateAnswer: (_state, choice, answer) => {
                        const t = (answer as { copy?: unknown })?.copy;
                        if (typeof t !== 'string') return 'Answer must be { copy: <entered creature id> }.';
                        const candidates = ((choice.counters!.candidates as string | undefined) ?? '').split(',').filter(Boolean);
                        return candidates.includes(t) ? true : `'${t}' is not one of the creatures that entered this batch.`;
                    },
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('twilight_diviner', 'echo'), [(answer as { copy: string }).copy]),
                },
            },
        } satisfies MtgCardDef;
