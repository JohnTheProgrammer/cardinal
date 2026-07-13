import { GameDefinition, GameState, GameAction, HydratedEntity, Effect } from '@cardinal/engine/engine/types.js';
import { createPriorityPhase, createPriorityAction, foldStatModifiers, modifierAppliesTo, sweepEffects, collectTriggerFirings, TriggerFiring, sweepGameOver, gameOverError, mintFromSeq, drawTopCard, validateSingleDeck, hydrateDecks, resolveReplacements } from '@cardinal/engine/dsls/shared.js';
import {
    modifyEntityCounter, removeEntity, internalOnly, createGameState,
    findEntity, getCardBehavior, getBehaviorByTemplateId, shuffle, shuffleField, addModifier, addTrigger,
    removeEffect, revealEntity, concealEntity, visibleToOwner, visibleToNone, actionExecuted,
} from '@cardinal/engine/engine/index.js';
import { modifyCounter, moveEntity, placeEntity } from './writes.js';
import { MtgInstanceCounters, MtgCardDef, MtgAbilityDef, MtgChoiceDef, MtgEntityDef, MtgCardInstance, MtgEntityInstance, abilityTemplateId, choiceTemplateId, preparedSpellTemplateId, PERMANENT_TYPES, isPermanentType, hasCardType, primaryType, cardKind, MtgCounters, MtgFields } from './types.js';
import { stampAnswerShapes } from './answerShapes.js';
import { MtgDsl, getMtgDsl } from './dsl-ref.js';
import { payMana, payTwoPools, impulsePlayableCard, resolveManaAbility, ParsedCost, parseCost, serializeCost, addCosts, reduceGeneric, foldCostReduction, castingCost, chosenOptions, chosenOptionTargets, MTG_LIVE_FIELDS, MTG_INHERITED_FIELDS, isCreatureNow, pendingChoice, pendingChoiceError, haltedError, calculatePower, calculateToughness, FACE_DOWN_CREATURE_ID, hasKeyword, targetingRestrictionError, expireSourceNotOnBattlefield, mintAbilityOnStack, postChoice, dealsInStep, anyFirstStrikers, lethalRemaining, attackersNeedingDivision, assignCombatDamage, enterBattlefieldReset, registerPrintedAbilities, mintCreatureTokens, mintAttachedToken, mtgCrownStealRow, prowessKit, swiftspearProwess, monkProwess, emberheartProwess, apnapTriggerActions, emitTriggerSteps, battlefieldTargetType, targetCreatureOrPlayer, targetCreatureOrPlaneswalker, damageAnyTarget, MAX_HAND_SIZE, targetCreature, registerModifier, postPayOrCounter, MTG_REPLACEMENTS, madnessReplacement, sorcerySpeed, priorityPhase, priorityAction, emptyManaPools, manaStep } from './utils.js';
import { mtgPhases, mtgTurns } from './phases.js';
import { mtgGameActions } from './actions.js';
import { mtgCardTypes, mtgCards } from './cards/index.js';
import { bindMtgDsl } from './dsl-ref.js';

export * from './types.js';
export * from './utils.js';
export * from './dsl-ref.js';
export * from './phases.js';
export * from './actions.js';
export * from './cards/index.js';
export * from './decks.js';

// ─── The MTG DSL ─────────────────────────────────────────────────────────────

/** May this template appear in a decklist? Only real cards may — tokens,
 *  emblems and lifted ability/choice templates may not. Derived through
 *  cardKind, THE card-vs-entity classification chokepoint (types.ts). */
export function isDeckableMtgCard(def: MtgCardDef): boolean {
    return cardKind(def) === 'card' && def.isBackFace !== true;
}

/**
 * SHARED CAPABILITY A — the "put into a graveyard from anywhere" self-trigger
 * (Emrakul's shuffle-home; reusable by any "when ~ is put into a graveyard from
 * anywhere" card).
 *
 * `collectTriggerFirings` fires triggers off REGISTERED effect rows, and a
 * card's trigger row only lives while its source sits in a LIVE zone — so a card
 * that just arrived in the graveyard (whether by dying off the battlefield, or
 * by a mill/discard that never touched play) has no live row to fire from. This
 * companion pass supplies exactly that momentary, event-scoped liveness: for
 * each `CARD_PUT_INTO_GRAVEYARD` in the batch it looks up the JUST-BURIED card's
 * DEF and fires any of ITS OWN triggers keyed to `CARD_PUT_INTO_GRAVEYARD`,
 * handing the buried card as `self`. The trigger's own `payload.entityId ===
 * self.id` guard scopes it to its own graveyard-entry (NOT graveyard-resident
 * triggers generally). Firings are shaped identically to the normal pass so the
 * SAME `apnapTriggerActions` orders them (→ the ability lands on the stack →
 * respondable → the reanimate-in-response window is preserved). No persistent
 * effect-row registration; card authoring stays uniform (an ordinary
 * `triggers: { … on: 'CARD_PUT_INTO_GRAVEYARD' … }` on the def). Golden-neutral
 * (no golden card carries such a trigger).
 */
function collectBuriedGraveyardTriggers(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    recentActions: GameAction[]
): TriggerFiring[] {
    const firings: TriggerFiring[] = [];
    // Per-pass firing counter (the handle's `index`) — the mint disambiguator
    // WITHIN this pass. Sibling mints in ONE settle share the entity_seq
    // snapshot, so it is `index` (NOT a globally-unique seq) that keeps their
    // ids apart — the reason mintAbilityOnStack requires `uniq`. Cross-pass
    // safety (this pass vs the normal collectTriggerFirings pass) rests on the
    // two passes touching DIFFERENT abilityIds. That would be violated by a
    // `CARD_PUT_INTO_GRAVEYARD` trigger authored `looksBack: true`: looksBack
    // bypasses the graveyard-liveness gate (shared.ts), so the registered-row
    // pass ALREADY fires such a trigger on its own graveyard-entry — this pass
    // firing it too would mint the same abilityId off the same entity_seq and
    // crash on the duplicate-id backstop. Enforced below: this pass fires only
    // NON-looksBack graveyard triggers (it IS their sole liveness mechanism);
    // a looksBack one gets its single firing from the registered-row pass.
    let firingIndex = 0;
    for (const r of recentActions) {
        if (r.type !== 'CARD_PUT_INTO_GRAVEYARD' || !actionExecuted(r)) continue;
        const entityId = r.payload?.entityId as string | undefined;
        const templateId = r.payload?.templateId as string | undefined;
        const owner = r.payload?.toPlayerId as string | undefined;
        if (!entityId || !templateId) continue;
        const def = mtgDsl.cards?.[templateId];
        if (!def?.triggers) continue;
        // The buried card as `self`: still in the graveyard where it landed
        // (a sibling that reanimated it out this same batch leaves it findable
        // elsewhere — the handle's own guard then declines). Fall back to a
        // synthetic self so the guard can still run.
        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, entityId);
        const self = (loc?.entity as HydratedEntity<MtgCardDef>) ?? ({ id: entityId, entityId } as HydratedEntity<MtgCardDef>);
        for (const [key, trig] of Object.entries(def.triggers)) {
            const onList = trig.on === undefined ? undefined : (Array.isArray(trig.on) ? trig.on : [trig.on]);
            if (!onList || !onList.includes('CARD_PUT_INTO_GRAVEYARD') || !trig.handle) continue;
            // A `looksBack` graveyard trigger already fires in the registered-row
            // pass (looksBack bypasses the liveness gate), and both passes would
            // mint the same abilityId off the same entity_seq → duplicate-id
            // crash. Skip it here: the registered pass owns its single firing.
            // The buried pass exists precisely to give NON-looksBack graveyard
            // triggers (Emrakul's shuffle_home) their one posthumous firing.
            if (trig.looksBack) continue;
            // The synthetic effect row for this buried firing — passed to the
            // handle too (the player-anchored disambiguator; harmless here where
            // the row is entity-anchored and unique).
            const buriedEffect = { instanceId: `buried_${entityId}_${key}`, sourceInstanceId: entityId, sourceTemplateId: templateId, kind: 'trigger' as const, key, order: 0 };
            const actions = trig.handle(state, self, r, firingIndex, buriedEffect);
            firingIndex++;
            if (actions.length === 0) continue;
            // controllerId = the card's OWNER (its graveyard partition) so the
            // firing takes its APNAP slot under the owner, like any of their
            // triggers. A synthetic effect satisfies the shape (apnap reads
            // only controllerId + actions).
            firings.push({
                effect: buriedEffect,
                controllerId: owner ?? loc?.playerId ?? null,
                actions,
            });
        }
    }
    return firings;
}

export const mtgDsl: MtgDsl = {
    counters: [
        { id: 'health', name: 'Life Total', type: 'number', initialValue: 20, perPlayer: true },
        { id: 'poison', name: 'Poison Counters', type: 'number', initialValue: 0, perPlayer: true },
        { id: 'energy', name: 'Energy Counters', type: 'number', initialValue: 0, perPlayer: true },
        { id: 'experience', name: 'Experience Counters', type: 'number', initialValue: 0, perPlayer: true },
        { id: 'priority', name: 'Priority', type: 'player', initialValue: '', perPlayer: false },
        { id: 'floating_mana', name: 'Floating Mana', type: 'string', initialValue: '', perPlayer: true },
        { id: 'floating_mana_restricted', name: 'Floating Mana (creature spells only)', type: 'string', initialValue: '', perPlayer: true },
        { id: 'floating_mana_typed', name: 'Floating Mana (chosen-type creature spells only, uncounterable rider)', type: 'string', initialValue: '', perPlayer: true },
        { id: 'floating_mana_artifact', name: 'Floating Mana (artifact spells only)', type: 'string', initialValue: '', perPlayer: true },
        { id: 'floating_mana_legendary', name: 'Floating Mana (legendary spells only)', type: 'string', initialValue: '', perPlayer: true },
        { id: 'floating_mana_combat', name: 'Combat-Persistent Mana', type: 'string', initialValue: '', perPlayer: true },
        { id: 'floating_mana_haste', name: 'Floating Mana (haste rider)', type: 'string', initialValue: '', perPlayer: true },
        { id: 'extra_turns', name: 'Pending Extra Turns', type: 'number', initialValue: 0, perPlayer: true },
        { id: 'extra_combats', name: 'Pending Extra Combat Phases', type: 'number', initialValue: 0, perPlayer: true },
        { id: 'combat_reentry', name: 'Rerouting Into an Extra Combat', type: 'boolean', initialValue: false, perPlayer: false },
        { id: 'end_turn_requested', name: 'End the Turn (CR 728)', type: 'boolean', initialValue: false, perPlayer: false },
        { id: 'day_night', name: 'Day/Night (CR 726)', type: 'string', initialValue: '', perPlayer: false },
        { id: 'spells_cast_by_last_active', name: "Departing Active Player's Spell Count (CR 726.2 handoff)", type: 'number', initialValue: 0, perPlayer: false },
        { id: 'permanents_left_this_turn', name: 'Permanents That Left the Battlefield This Turn', type: 'number', initialValue: 0, perPlayer: true },
        { id: 'monarch', name: 'The Monarch', type: 'string', initialValue: '', perPlayer: false },
        { id: 'consecutive_passes', name: 'Consecutive Passes', type: 'number', initialValue: 0, perPlayer: false },
        { id: 'lands_played_this_turn', name: 'Lands Played This Turn', type: 'number', initialValue: 0, perPlayer: true },
        { id: 'decked', name: 'Drew From Empty Library', type: 'boolean', initialValue: false, perPlayer: true },
        { id: 'cards_drawn_this_turn', name: 'Cards Drawn This Turn', type: 'number', initialValue: 0, perPlayer: true },
        { id: 'cards_left_graveyard_this_turn', name: 'Cards Left Graveyard This Turn', type: 'number', initialValue: 0, perPlayer: true },
        { id: 'mulligans_taken', name: 'Mulligans Taken', type: 'number', initialValue: 0, perPlayer: true },
        { id: 'spells_cast_this_turn', name: 'Spells Cast This Turn', type: 'number', initialValue: 0, perPlayer: true },
        { id: 'creature_spells_cast_this_turn', name: 'Creature Spells Cast This Turn', type: 'number', initialValue: 0, perPlayer: true },
        { id: 'pending_creature_entry_counters', name: 'Next Creature Spell Bonus +1/+1 Counters', type: 'number', initialValue: 0, perPlayer: true },
        { id: 'spells_cast_this_game', name: 'Spells Cast This Game', type: 'number', initialValue: 0, perPlayer: true },
        { id: 'life_gained_this_turn', name: 'Life Gained This Turn', type: 'number', initialValue: 0, perPlayer: true },
        { id: 'life_lost_this_turn', name: 'Life Lost This Turn', type: 'number', initialValue: 0, perPlayer: true },
        { id: 'city_blessing', name: "The City's Blessing", type: 'boolean', initialValue: false, perPlayer: true },
        { id: 'creatures_attacked_this_turn', name: 'Creatures That Attacked This Turn', type: 'number', initialValue: 0, perPlayer: false },
        { id: 'creatures_attacked_this_combat', name: 'Attackers Declared This Combat', type: 'number', initialValue: 0, perPlayer: false },
        { id: 'first_strike_combat', name: 'First-Strike Step Ran', type: 'boolean', initialValue: false, perPlayer: false },
        { id: 'damage_prevention_off_turn', name: "Damage Can't Be Prevented (turn)", type: 'number', initialValue: 0, perPlayer: false },
        { id: 'cant_gain_life', name: "Can't Gain Life", type: 'boolean', initialValue: false, perPlayer: true },
        { id: 'game_over', name: 'Game Over', type: 'boolean', initialValue: false, perPlayer: false },
        { id: 'winner', name: 'Winner', type: 'string', initialValue: '', perPlayer: false },
        { id: 'entity_seq', name: 'Entity Sequence', type: 'number', initialValue: 0, perPlayer: false },
    ],
    fields: [
        // The library is hidden even from its owner — you know your decklist,
        // not your deck order. Scry/reveal effects punch through via REVEAL_ENTITY.
        { id: 'deck', name: 'Library', isOrdered: true, perPlayer: true, visibility: visibleToNone },
        { id: 'hand', name: 'Hand', isOrdered: false, perPlayer: true, visibility: visibleToOwner },
        { id: 'graveyard', name: 'Graveyard', isOrdered: true, perPlayer: true },
        { id: 'battlefield', name: 'Battlefield', isOrdered: false, perPlayer: true },
        { id: 'stack', name: 'The Stack', isOrdered: true, perPlayer: false },
        { id: 'exile', name: 'Exile', isOrdered: false, perPlayer: true },
        { id: 'command', name: 'Command Zone', isOrdered: false, perPlayer: true },
        { id: 'pending_choices', name: 'Pending Choices', isOrdered: true, perPlayer: false },
    ],
    cardTypes: mtgCardTypes,
    phases: mtgPhases,
    turns: mtgTurns,
    gameActions: mtgGameActions,
    cards: mtgCards,

    // The setup→play gate: play does not begin until the opening mulligan
    // decisions (seeded by onSetup) all resolve. Same contract as a phase's
    // shouldAdvance, applied to the game's first transition — pregame the game
    // rests at the reserved 'setup' phase, outside any turn.
    setup: {
        onSetup: (state, rawConfig) => {
            // Bind the first-actor counter now that player ids exist — the
            // engine interprets no sentinels; turn order is DSL policy.
            state = { ...state, counters: { ...state.counters, priority: state.players[0]! } };
            const setupConfig = rawConfig as Record<string, MtgPlayerSetup> | undefined;
            if (!setupConfig) return state; // no-deck construction (engine tests): no-op.

            let nonce = state.nonce;
            const nextDeck = { ...state.fields.deck };
            const nextHand = { ...state.fields.hand };

            state.players.forEach(pid => {
                const lists = setupConfig[pid]?.decks;
                if (!lists?.main) return;
                // Hydrate the raw decklist (setup input → card instances)…
                const main = hydrateDecks(getMtgDsl(), pid, lists).main!;
                const result = shuffle(state.seed, nonce, main);
                nonce = result.nonce;
                // Stamp ownership at distribution — the only moment the DSL knows
                // whose list a card came from (a deliberate DSL concern, not an
                // engine hydration field: ownership is rules-bearing and
                // game-specific).
                const owned = result.shuffled.map(c => ({ ...c, owner: pid }));
                nextHand[pid] = [...(nextHand[pid] || []), ...owned.slice(0, 7)];
                nextDeck[pid] = owned.slice(7);
            });

            // Pregame decisions ride the standard decision machinery: one pending
            // 'mulligan' choice per player, seeded in APNAP order (turn 0's active
            // player is players[0]). The choice FREEZE is the pregame freeze —
            // nobody can cast, pass, or advance a priority phase until every
            // opening decision resolves. No mulligan phase, no special actions.
            const nextChoices = [
                ...(state.fields.pending_choices || []),
                ...state.players.map(pid => ({
                    id: `mulligan_opening_${pid}`,
                    entityId: 'mulligan',
                    name: 'Keep your opening hand or take a London mulligan',
                    types: ['choice'],
                    counters: { chooser: pid },
                })),
            ];

            // Seed the standing crown-steal rule once (inert until a monarch
            // exists) — so becomeMonarch never lazily ADD_EFFECTs it under the
            // simultaneity law. Unlogged (a setup transform), so no delta.
            return { ...state, nonce,
                effects: [...(state.effects ?? []), mtgCrownStealRow(state.players[0]!)],
                fields: { ...state.fields, deck: nextDeck, hand: nextHand, pending_choices: nextChoices } };
        },
        shouldAdvance: (state) => pendingChoice(state) === null,
    },

    initialTurnId: 'standard_turn',
    resolveTurn: (state) => {
        // Extra turns (CR 500.7): the player whose turn just ended takes
        // another while their counter is positive — the engine honors the
        // override; the untap step consumes one per extra turn taken.
        const ending = state.turnState.activePlayerId;
        if (ending && (state.counters.extra_turns[ending] ?? 0) > 0) {
            return { turnId: 'standard_turn', activePlayerId: ending };
        }
        return { turnId: 'standard_turn' };
    },

    // ── onStateSettled — State-Based Actions (CR 704) + effect lifecycle ────────
    // Run to a fixpoint whenever the queue settles:
    //  - sweep expired/dangling effects and fire event-keyed triggers (shared
    //    patterns — same wiring as the Hearthstone DSL);
    //  - 704.5g: a creature with lethal marked damage (>= modifier-aware
    //    toughness) is destroyed — routed to EXILE instead of the graveyard when
    //    an "if it would die this turn, exile it" rider marked it (Obliterating
    //    Bolt). Direct moveEntity — promote to a semantic "dies" action when
    //    death triggers arrive;
    //  - 704.5a: a player at 0 or less life loses. Latched via game_over/winner
    //    so the sweep converges and guards freeze further play.
    onStateSettled: (state, recentActions) => {
        const actions: GameAction[] = [
            // Liveness zones: effects anchored to entities that only survive in
            // a graveyard/exile are dangling and get swept (a dead creature's
            // leftover prowess buffs would otherwise leak forever).
            ...sweepEffects(mtgDsl, state, { liveFields: MTG_LIVE_FIELDS, inheritedFields: MTG_INHERITED_FIELDS, alwaysLiveAnchors: state.players }),
            // Triggers fire through the APNAP policy: active player's
            // simultaneous abilities stack first (so NAP's resolve first), and
            // a player with several orders their own via a pending choice.
            // Trigger firings = the normal REGISTERED-row pass PLUS the
            // companion buried-card graveyard-entry pass (shared capability A —
            // Emrakul's shuffle-home). Both feed one apnapTriggerActions so they
            // interleave in a single APNAP ordering.
            ...apnapTriggerActions(state, [
                ...collectTriggerFirings(mtgDsl, state, recentActions, { liveFields: MTG_LIVE_FIELDS, inheritedFields: MTG_INHERITED_FIELDS, alwaysLiveAnchors: state.players }),
                ...collectBuriedGraveyardTriggers(state, recentActions),
            ]),
        ];

        // Graveyard-resident statics (Anger): add-if-missing. A card in a
        // graveyard with `graveyardStatic` keys gets each registered ONCE as an
        // aura+inherited modifier anchored to it — the liveness sweep above
        // keeps it alive while the card sits in the graveyard (inheritedFields),
        // and the modifier's matchTarget gates the full live condition, so it is
        // inert if the card is elsewhere. Existence is keyed on (source, key),
        // so a re-milled card never double-registers.
        for (const pid of state.players) {
            for (const card of state.fields.graveyard[pid] || []) {
                const keys = getCardBehavior(mtgDsl, card).graveyardStatic;
                if (!keys) continue;
                for (const key of keys) {
                    if ((state.effects ?? []).some(e => e.kind === 'modifier' && e.key === key && e.sourceInstanceId === card.id)) continue;
                    actions.push(...registerModifier(state, { key, sourceTemplateId: card.entityId, sourceInstanceId: card.id }));
                }
            }
        }

        for (const pid of state.players) {
            for (const perm of state.fields.battlefield[pid] || []) {
                const behavior = getCardBehavior(mtgDsl, perm);
                if (!isCreatureNow(state, perm)) continue;
                // As-enters shells (behavior flag, see types.ts): a permanent
                // whose enter-as-copy decision hasn't resolved is SBA-exempt —
                // in paper the choice is a REPLACEMENT (CR 614.13); killing the
                // 0/0 shell first narrates a phantom death and mis-fires death
                // triggers (dogfood batch 3). The choice resolution stamps
                // `asEntersResolved` in every arm, re-arming the SBA. A printed
                // flag (not a pending-choice lookup) so the exemption holds in
                // the SAME settle pass that posts the choice.
                if (behavior.asEntersDecision && perm.counters?.asEntersResolved !== true) continue;
                const toughness = calculateToughness(state, perm);
                const damage = (perm.counters?.damage as number | undefined) ?? 0;
                // 704.5f: toughness 0 OR LESS dies regardless of
                // indestructible (the fold is unclamped per CR 107.1b).
                // 704.5g-h: lethal damage — or ANY damage from a deathtouch
                // source — destroys, unless indestructible.
                const zeroToughness = toughness <= 0;
                const lethal = damage >= toughness || (damage > 0 && perm.counters?.deathtouched === true);
                if (zeroToughness || (lethal && !hasKeyword(state, perm, 'indestructible'))) {
                    // Plain graveyard death — replacements (exile_on_death)
                    // rewrite the destination in the replaceAction interceptor.
                    actions.push({ type: 'CREATURE_DIED', payload: { entityId: perm.id, toZone: 'graveyard', controllerId: pid, permanentType: 'creature' } });
                }
            }
        }

        // 704.5i: a planeswalker at 0 loyalty is put into the graveyard.
        // (CREATURE_DIED is the generic permanent-death event despite its name.)
        for (const pid of state.players) {
            for (const perm of state.fields.battlefield[pid] || []) {
                const permBehavior = getCardBehavior(mtgDsl, perm);
                // CR 310.9-ish: a battle with no defense is DEFEATED — exiled,
                // then its back face is cast (put onto the stack; resolves as a
                // normal permanent spell, respondable on the way).
                if (permBehavior.types.includes('battle')) {
                    if (((perm.counters?.defense as number | undefined) ?? 0) <= 0) {
                        const back = permBehavior.backFace;
                        for (const eff of state.effects ?? []) {
                            if (eff.sourceInstanceId === perm.id) actions.push(removeEffect({ instanceId: eff.instanceId }));
                        }
                        actions.push(removeEntity({ entityId: perm.id }));
                        if (back) {
                            const backBehavior = getBehaviorByTemplateId(mtgDsl, back);
                            actions.push(placeEntity({
                                entity: {
                                    id: perm.id, entityId: back, name: backBehavior.name, types: backBehavior.types,
                                    ...(perm.owner !== undefined ? { owner: perm.owner } : {}),
                                    counters: { controller: pid, targets: '' },
                                } as { id: string; entityId: string } & Record<string, unknown>,
                                toField: 'stack',
                            }));
                        }
                    }
                    continue;
                }
                if (!permBehavior.types.includes('planeswalker')) continue;
                if (((perm.counters?.loyalty as number | undefined) ?? 0) <= 0) {
                    actions.push({ type: 'CREATURE_DIED', payload: { entityId: perm.id, toZone: 'graveyard', controllerId: pid, permanentType: 'planeswalker' } });
                }
            }
        }

        // 704.5j, the legend rule: a player controlling two or more legendary
        // permanents with the same name CHOOSES which one survives (a pending
        // choice per duplicated name; the rest go to the graveyard). The SBA
        // re-runs every settle, so it must not re-post while its choice pends.
        for (const pid of state.players) {
            const byName = new Map<string, MtgCardInstance[]>();
            for (const perm of state.fields.battlefield[pid] || []) {
                // A face-down permanent has no name and is not legendary (CR
                // 708.2) — it never groups under the legend rule.
                if (perm.counters?.faceDown === true) continue;
                if (!(getCardBehavior(mtgDsl, perm).supertypes ?? []).includes('Legendary')) continue;
                byName.set(perm.name as string, [...(byName.get(perm.name as string) ?? []), perm]);
            }
            for (const [name, group] of byName) {
                if (group.length < 2) continue;
                const alreadyPosed = state.fields.pending_choices.some(c =>
                    c.entityId === 'legend_rule' && c.counters?.chooser === pid && c.counters?.name === name);
                if (alreadyPosed) continue;
                actions.push(...postChoice(state, 'legend_rule', pid, { name }, `${pid}_${name}`));
            }
        }

        // 704.5m/n: an attached permanent whose host has left the battlefield —
        // an AURA goes to its owner's graveyard (where, being a token, the
        // cease SBA then erases it); an EQUIPMENT simply unattaches and stays.
        for (const pid of state.players) {
            for (const perm of state.fields.battlefield[pid] || []) {
                const host = perm.counters?.attachedTo as string | undefined;
                if (!host) continue;
                const hostLoc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, host);
                if (!hostLoc || hostLoc.fieldName !== 'battlefield') {
                    const pb = getCardBehavior(mtgDsl, perm);
                    if (pb.bestow) {
                        // Bestow (CR 702.103h): a bestowed permanent whose host
                        // leaves does NOT die — it becomes a creature (clear
                        // attachedTo; the layer-4 strip stops firing, so it's a
                        // creature again).
                        actions.push(modifyEntityCounter({ entityId: perm.id, counterKey: 'attachedTo', operation: 'set', value: '' }));
                    } else if ((pb.subtypes ?? []).includes('Equipment')) {
                        actions.push(modifyEntityCounter({ entityId: perm.id, counterKey: 'attachedTo', operation: 'set', value: '' }));
                    } else {
                        actions.push(moveEntity({ entityId: perm.id, toField: 'graveyard', toPlayerId: pid }));
                    }
                }
            }
        }

        // Role uniqueness (CR 303.4m variant): if a player controls two or
        // more Roles attached to the same creature, all but the NEWEST (last
        // in battlefield order = latest placed) go to the graveyard.
        for (const pid of state.players) {
            const roles = (state.fields.battlefield[pid] || []).filter(perm =>
                perm.counters?.attachedTo && (getCardBehavior(mtgDsl, perm).subtypes ?? []).includes('Role'));
            const byHost = new Map<string, MtgCardInstance[]>();
            for (const role of roles) {
                const host = role.counters!.attachedTo as string;
                byHost.set(host, [...(byHost.get(host) ?? []), role]);
            }
            for (const group of byHost.values()) {
                for (const stale of group.slice(0, -1)) {
                    actions.push(moveEntity({ entityId: stale.id, toField: 'graveyard', toPlayerId: pid }));
                }
            }
        }

        // 704.5d / 111.7: a token anywhere but the battlefield ceases to exist.
        // (Checked in the zones a token can actually reach today.)
        for (const pid of state.players) {
            for (const zone of ['graveyard', 'exile', 'hand'] as const) {
                for (const e of state.fields[zone][pid] || []) {
                    if ((e as MtgCardInstance).isToken) {
                        actions.push(removeEntity({ entityId: e.id }));
                    }
                }
            }
        }

        // Ascend (CR 702.131): ten or more permanents latch the city's
        // blessing for the rest of the game (never unlatched).
        for (const pid of state.players) {
            if (!state.counters.city_blessing[pid]
                && (state.fields.battlefield[pid] || []).length >= 10
                && (state.fields.battlefield[pid] || []).some(c => getCardBehavior(mtgDsl, c).ascend === true)) {
                actions.push(modifyCounter({ counterId: 'city_blessing', playerId: pid, operation: 'set', value: true }));
            }
        }

        // 704.5a: 0-or-less life loses; 704.5c: drawing from an empty library
        // loses. One survivors fold covers every loss condition; the shared
        // latch sets game_over/winner exactly once.
        actions.push(...sweepGameOver(state, state.players.filter(p =>
            (state.counters.health[p] ?? 0) > 0
            && !state.counters.decked[p]
            // Ten or more poison counters is a loss (CR 704.5c) — dormant
            // until an infect/poison source exists, but no longer a silently
            // missing rule.
            && (state.counters.poison[p] ?? 0) < 10)));

        // (Game-over-voids-pending-choices now lives INSIDE sweepGameOver —
        // promoted to shared.ts so HS/GA get it too; retrospective G4.)

        return actions;
    },

    // ── replaceAction — Replacement Effects (CR 614) ────────────────────────────
    // Generic dispatch over `kind: 'replacement'` effects: each one's behavior
    // (MTG_REPLACEMENTS, utils.ts) decides whether it rewrites the pending
    // action. The Hearthstone Divine Shield architecture — a new replacement
    // effect is one registry entry, never a conditional in an executor or SBA.
    // First client: exile_on_death (Obliterating Bolt's rider).
    replaceAction: (state, action) => {
        // Zone-leave provenance: ANY move off the battlefield is rewritten
        // ONCE (marker `zc`) into [marked original, LEFT_BATTLEFIELD] — the
        // single chokepoint for "left the battlefield" observers (revolt's
        // counter, Titania's trigger). Deaths route through CREATURE_DIED's
        // internal MOVE_ENTITY, so this catches them too, exactly once.
        if (action.type === 'MOVE_ENTITY' && action.payload?.zc !== true) {
            const p = action.payload as { entityId?: string; toField?: string };
            if (p?.entityId && p.toField !== 'battlefield') {
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, p.entityId);
                if (loc?.fieldName === 'battlefield') {
                    const inst = loc.entity as MtgCardInstance;
                    // Reanimation-aura downside (Animate Dead / Necromancy): when
                    // the Aura leaves, its host's controller sacrifices it. Def
                    // data consulted at the chokepoint (the shuffleBackToLibrary
                    // pattern). Guarded on the host still being on the
                    // battlefield, so a host that died FIRST (dragging the Aura
                    // off via the 704.5m SBA) is not double-sacrificed.
                    const host = inst.counters?.attachedTo as string | undefined;
                    const hostLoc = getCardBehavior(mtgDsl, inst).sacrificeHostOnLeave && host
                        ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, host)
                        : undefined;
                    return { actions: [
                        { ...action, payload: { ...action.payload, zc: true } },
                        { type: 'LEFT_BATTLEFIELD', payload: {
                            entityId: p.entityId,
                            fromPlayerId: loc.playerId,
                            toField: p.toField,
                            templateId: inst.entityId,
                        } },
                        ...(hostLoc && hostLoc.fieldName === 'battlefield'
                            ? [{ type: 'CREATURE_DIED', payload: { entityId: host!, toZone: 'graveyard', controllerId: hostLoc.playerId!, permanentType: 'creature' } } as GameAction]
                            : []),
                    ] };
                }
            }
        }
        // Graveyard arrival stamps (Night Nurse's "put there from anywhere
        // this turn"): every graveyard-bound move is marked once (`gt`) and
        // the card stamped with the turn it arrived. The SAME chokepoint emits
        // the semantic CARD_PUT_INTO_GRAVEYARD event (Moonshadow's "whenever a
        // card is put into your graveyard from anywhere") — templateId +
        // fromField are read from the PRE-move location; the event trails the
        // move so observers see the card already in the graveyard.
        if (action.type === 'MOVE_ENTITY' && action.payload?.gt !== true) {
            const p = action.payload as { entityId?: string; toField?: string; toPlayerId?: string };
            if (p?.entityId && p.toField === 'graveyard') {
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, p.entityId);
                return { actions: [
                    { ...action, payload: { ...action.payload, gt: true } },
                    modifyEntityCounter({ entityId: p.entityId, counterKey: 'diedOnTurn', operation: 'set', value: state.turnState.turnNumber }),
                    // Discard provenance (Mayhem's "if you discarded it this turn"):
                    // a hand→graveyard move IS a discard (CR 701.8a); stamp the turn
                    // so a graveyardCasting method can gate on it. General tracker.
                    ...(loc?.fieldName === 'hand'
                        ? [modifyEntityCounter({ entityId: p.entityId, counterKey: 'discardedOnTurn', operation: 'set', value: state.turnState.turnNumber })]
                        : []),
                    { type: 'CARD_PUT_INTO_GRAVEYARD', payload: {
                        entityId: p.entityId,
                        toPlayerId: p.toPlayerId ?? loc?.playerId,
                        templateId: (loc?.entity as MtgCardInstance | undefined)?.entityId,
                        ...(loc?.fieldName ? { fromField: loc.fieldName } : {}),
                    } },
                ] };
            }
        }
        // Library-arrival event ("one or more cards put into a library from
        // anywhere" — Wan Shi Tong, All-Knowing): the library twin of
        // CARD_PUT_INTO_GRAVEYARD. Emitted once per library-BOUND move (`li`
        // marker) whose PRE-move zone is NOT the library (a reorder within the
        // library is not "put into it from anywhere"). Deck moves off the
        // battlefield still get their LEFT_BATTLEFIELD event first (the `zc`
        // recurse), then this. The two-Spirit trigger coalesces the batch, so a
        // multi-card put fires it exactly once (CR 603.2a).
        if (action.type === 'MOVE_ENTITY' && action.payload?.li !== true) {
            const p = action.payload as { entityId?: string; toField?: string; toPlayerId?: string };
            if (p?.entityId && p.toField === 'deck') {
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, p.entityId);
                if (loc && loc.fieldName !== 'deck') {
                    return { actions: [
                        { ...action, payload: { ...action.payload, li: true } },
                        { type: 'CARD_PUT_INTO_LIBRARY', payload: {
                            entityId: p.entityId,
                            toPlayerId: p.toPlayerId ?? loc.playerId,
                            templateId: (loc.entity as MtgCardInstance | undefined)?.entityId,
                            ...(loc.fieldName ? { fromField: loc.fieldName } : {}),
                        } },
                    ] };
                }
            }
        }
        // Exile-arrival event ("one or more cards are put into exile from your
        // library and/or graveyard" — Laelia): the exile twin of the graveyard/
        // library markers, emitted once per exile-BOUND move (`xe` marker)
        // whose PRE-move zone differs. fromPlayerId rides along so "YOUR
        // library/graveyard" triggers can filter by the source zone's owner.
        // (Retrospective G3 — Laelia previously countered only her own
        // attack-exile, not the oracle's any-exile condition.)
        if (action.type === 'MOVE_ENTITY' && action.payload?.xe !== true) {
            const p = action.payload as { entityId?: string; toField?: string; toPlayerId?: string };
            if (p?.entityId && p.toField === 'exile') {
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, p.entityId);
                if (loc && loc.fieldName !== 'exile') {
                    return { actions: [
                        { ...action, payload: { ...action.payload, xe: true } },
                        { type: 'CARD_PUT_INTO_EXILE', payload: {
                            entityId: p.entityId,
                            toPlayerId: p.toPlayerId ?? loc.playerId,
                            templateId: (loc.entity as MtgCardInstance | undefined)?.entityId,
                            ...(loc.fieldName ? { fromField: loc.fieldName } : {}),
                            ...(loc.playerId ? { fromPlayerId: loc.playerId } : {}),
                        } },
                    ] };
                }
            }
        }
        // Counter-placement event ("whenever one or more +1/+1 counters are put
        // on this creature" — Emperor of Bones): every positive plus1 ADD trails
        // a COUNTERS_PLACED marker (`cp`). Michelangelo's plus-one replacement
        // rewrites the SAME action's value; whichever order the fixpoint takes,
        // the marker's amount is the value actually applied. (Retrospective G3.)
        if (action.type === 'MODIFY_ENTITY_COUNTER' && action.payload?.cp !== true) {
            const p = action.payload as { entityId?: string; counterKey?: string; operation?: string; value?: unknown };
            if (p?.entityId && p.counterKey === 'plus1' && p.operation === 'add'
                && typeof p.value === 'number' && p.value > 0) {
                return { actions: [
                    { ...action, payload: { ...action.payload, cp: true } },
                    { type: 'COUNTERS_PLACED', payload: { entityId: p.entityId, counterKey: 'plus1', amount: p.value } },
                ] };
            }
        }
        // Graveyard-LEAVE tracking (Gau's "a card left your graveyard this
        // turn"): a MOVE_ENTITY whose source is a graveyard and destination is
        // elsewhere bumps that graveyard owner's counter once (`gl` marker).
        // Symmetric to the graveyard-arrival stamp; ungated like
        // permanents_left_this_turn (a general per-turn tracker).
        if (action.type === 'MOVE_ENTITY' && action.payload?.gl !== true) {
            const p = action.payload as { entityId?: string; toField?: string };
            if (p?.entityId && p.toField !== 'graveyard') {
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, p.entityId);
                if (loc?.fieldName === 'graveyard') {
                    return { actions: [
                        { ...action, payload: { ...action.payload, gl: true } },
                        modifyCounter({ counterId: 'cards_left_graveyard_this_turn', playerId: loc.playerId!, operation: 'add', value: 1 }),
                    ] };
                }
            }
        }
        // "Becomes tapped" transition (Magda's "whenever a Dwarf you control
        // becomes tapped"): a MODIFY_ENTITY_COUNTER setting tapped→true on a
        // currently-UNTAPPED battlefield permanent, rewritten ONCE (marker `bt`)
        // into [marked tap, BECAME_TAPPED]. The single chokepoint for every tap
        // source — attacking, crew/saddle, tap-for-mana, tapPermanent — mirroring
        // the LEFT_BATTLEFIELD / graveyard-arrival syntheses. Emitted like any
        // semantic event whether or not a listener exists (BECAME_TAPPED's
        // execute is inert), so it lands on every tap in the golden games.
        if (action.type === 'MODIFY_ENTITY_COUNTER' && action.payload?.bt !== true) {
            const p = action.payload as { entityId?: string; counterKey?: string; operation?: string; value?: unknown };
            if (p.counterKey === 'tapped' && p.operation === 'set' && p.value === true && p.entityId) {
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, p.entityId);
                if (loc?.fieldName === 'battlefield' && (loc.entity as MtgCardInstance).counters?.tapped !== true) {
                    return { actions: [
                        { ...action, payload: { ...action.payload, bt: true } },
                        { type: 'BECAME_TAPPED', payload: { entityId: p.entityId, controllerId: loc.playerId } },
                    ] };
                }
            }
        }
        // Life-loss tracking (Kaito's "each opponent who lost life this turn"):
        // any MODIFY_COUNTER that subtracts from a player's health is life loss
        // (damage IS life loss, CR 118.2/119.3), bumped ONCE (marker `ll`) into
        // that player's per-turn counter. The single chokepoint for every loss
        // source — combat/burn damage, life payments, "loses N life" — mirroring
        // the tap/graveyard syntheses; reset at untap. Landing on every golden
        // life loss, like BECAME_TAPPED.
        if (action.type === 'MODIFY_COUNTER' && action.payload?.ll !== true) {
            const p = action.payload as { counterId?: string; playerId?: string; operation?: string; value?: unknown };
            const pid = p.playerId ?? action.playerId;
            if (p.counterId === 'health' && p.operation === 'add' && typeof p.value === 'number' && p.value < 0 && pid) {
                return { actions: [
                    { ...action, payload: { ...action.payload, ll: true } },
                    modifyCounter({ counterId: 'life_lost_this_turn', playerId: pid, operation: 'add', value: -p.value }),
                ] };
            }
        }
        // Stun counters (CR 122.1c, Baloth Prime): a permanent with a stun
        // counter that WOULD become untapped instead removes one stun counter
        // and stays tapped. A general untap replacement — covers the untap step
        // AND any untap effect, since both set tapped→false.
        if (action.type === 'MODIFY_ENTITY_COUNTER') {
            const p = action.payload as { entityId?: string; counterKey?: string; operation?: string; value?: unknown };
            if (p.counterKey === 'tapped' && p.operation === 'set' && (p.value === false || p.value === 0) && p.entityId) {
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, p.entityId);
                const stun = ((loc?.entity as MtgCardInstance | undefined)?.counters?.stun as number | undefined) ?? 0;
                if (stun > 0) {
                    return { actions: [modifyEntityCounter({ entityId: p.entityId, counterKey: 'stun', operation: 'add', value: -1 })] };
                }
            }
        }
        const viaRegistry = resolveReplacements(MTG_REPLACEMENTS, state, action);
        if (viaRegistry) return viaRegistry;
        // Printed self-only replacements consult DEF DATA at the interception
        // point (the B4 rule): madness rewrites a discard into exile + window.
        const viaMadness = madnessReplacement(state, action);
        if (viaMadness) return viaMadness;
        // Blightsteel Colossus: graveyard-bound FROM ANYWHERE → revealed and
        // shuffled into its owner's library instead (printed self-only; the
        // rewritten move targets 'deck', so it cannot re-match).
        if (action.type === 'MOVE_ENTITY') {
            const p = action.payload as { entityId?: string; toField?: string; toPlayerId?: string };
            if (p?.entityId && p.toField === 'graveyard') {
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, p.entityId);
                const inst = loc?.entity as MtgCardInstance | undefined;
                if (inst && getCardBehavior(mtgDsl, inst).shuffleBackToLibrary) {
                    const owner = (inst.owner as string | undefined) ?? p.toPlayerId ?? loc!.playerId!;
                    return { actions: [
                        revealEntity({ entityIds: [p.entityId], toPlayers: 'all' }),
                        { ...action, payload: { ...action.payload, toField: 'deck', toPlayerId: owner } },
                        shuffleField({ field: 'deck', playerId: owner }),
                        concealEntity({ entityIds: [p.entityId] }),
                    ] };
                }
            }
        }
        return null;
    },

    // ── presentationLayers — capability C: face-down permanents ─────────────────
    // A face-down permanent (manifest dread) is a PUBLIC 2/2 shell whose real
    // identity is RECOVERABLE by its controller only. We keep the gameplay truth
    // (the faceDown short-circuits in the characteristic fns compute the 2/2) and
    // ship the VIEW two resolved layers: the active shell to everyone, and a base
    // layer carrying the real card to the controller alone. The real identity
    // lives in `entityId` (redacted here for non-owners) — never in counters, so
    // nothing leaks through the unredacted counter bag.
    presentationLayers: (state, entity) => {
        const inst = entity as MtgCardInstance;
        if (inst.counters?.faceDown !== true) return undefined; // ordinary → project as today
        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, inst.id)?.playerId
            ?? (inst.owner as string | undefined);
        const real = getCardBehavior(mtgDsl, inst);
        return [
            {
                tag: 'active',
                // No `visibility` → shipped to EVERY viewer identically (the
                // resolved gameplay outcome is viewer-independent). Live P/T so a
                // pumped face-down shows 3/3, not 2/2.
                snapshot: {
                    entityId: FACE_DOWN_CREATURE_ID,
                    name: '',
                    types: ['creature'],
                    subtypes: [],
                    colors: [],
                    power: calculatePower(state, inst),
                    toughness: calculateToughness(state, inst),
                    faceDown: true,
                    ...(inst.owner !== undefined ? { owner: inst.owner } : {}),
                    ...(inst.isToken !== undefined ? { isToken: inst.isToken } : {}),
                },
            },
            {
                tag: 'base',
                // The real card — visible to the controller only (they saw it
                // when manifesting). Its entityId/name/types identify the card,
                // so this layer is withheld from every other viewer.
                visibility: controller ? [controller] : [],
                snapshot: {
                    entityId: inst.entityId,
                    name: real.name,
                    types: real.types,
                    ...(real.subtypes !== undefined ? { subtypes: real.subtypes } : {}),
                    ...(real.manaCost !== undefined ? { manaCost: real.manaCost } : {}),
                    ...(real.power !== undefined ? { power: real.power } : {}),
                    ...(real.toughness !== undefined ? { toughness: real.toughness } : {}),
                },
            },
        ];
    },

    // ── onSetup — shuffle libraries, draw opening hands ────────────────────────
};

bindMtgDsl(mtgDsl);

/** Per-player MTG setup input — createGameState's opaque setupConfig
 *  argument, handed straight to `onSetup` (it never rides the state). */
export interface MtgPlayerSetup {
    /** Raw decklists (deck name → template ids); onSetup hydrates and shuffles. */
    decks?: Record<string, string[]>;
}

/**
 * Deck-construction legality for one player's deck config — a plain module
 * export, not an engine hook (the engine has no deck concept; decks reach
 * onSetup as opaque setup input). One 'main' deck, no minimum size, at most 4
 * copies, basic lands unlimited, only deckable templates. Hosts that accept
 * player-supplied decks call this at their boundary
 * (`buildMtgState({validateDecks:true})`); synthetic test decks skip it.
 */
export function validateMtgDeck(decks: Record<string, string[]>): true | string {
    return validateSingleDeck(getMtgDsl(), decks.main, {
        minSize: 0,
        maxCopies: 4,
        unlimitedCopies: (def) => (def.supertypes ?? []).includes('Basic'),
        includable: isDeckableMtgCard,
    });
}

/**
 * The RAW (pre-settle) starting state for an MTG match — what a match HOST
 * (src/session) feeds to its own `settleState` so it holds the true pre/post
 * pair for scrubbing per-seat setup journals. Mirrors `buildHearthstoneState`.
 */
export function buildMtgState(opts: {
    seed: string;
    decks: Record<string, string[]>;
    /** Enforce validateMtgDeck at this host boundary (throw on illegal) —
     *  hosts accepting player-supplied decks turn this on; tests use
     *  synthetic decks freely. */
    validateDecks?: boolean;
}): GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef> {
    const setupConfig: Record<string, MtgPlayerSetup> = {};
    for (const [playerId, list] of Object.entries(opts.decks)) {
        if (opts.validateDecks) {
            const verdict = validateMtgDeck({ main: list });
            if (verdict !== true) throw new Error(`Illegal deck for ${playerId}: ${verdict}`);
        }
        setupConfig[playerId] = { decks: { main: list } };
    }
    return createGameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(
        mtgDsl, opts.seed, Object.keys(opts.decks).length, setupConfig,
    );
}

// ─── Inline-ability lift ─────────────────────────────────────────────────────
// Compiles every card's inline `abilities` map into standalone `types: ['ability']`
// card templates (id `<cardId>_<key>`), so the stack machinery — minting,
// getCardBehavior at RESOLVE_TOP_OF_STACK, the ability cardType's terminal
// steps — sees ordinary templates. Authoring stays inline on the card (the same
// ergonomics as `triggers`/`modifiers`); this build step is the runtime
// representation. Runs once at module init, before any state is created.
function liftInlineAbilities(dsl: GameDefinition<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>): void {
    const cards = dsl.cards!;
    for (const card of Object.values({ ...cards })) {
        if (!card.abilities) continue;
        for (const [key, ability] of Object.entries(card.abilities)) {
            const id = abilityTemplateId(card.id, key);
            if (cards[id]) {
                throw new Error(`Ability template '${id}' collides with an existing template (or the lift ran twice).`);
            }
            cards[id] = {
                id,
                name: ability.name ?? `${card.name}: ${key}`,
                types: ['ability'],
                ...(ability.text !== undefined ? { text: ability.text } : {}),
                ...(ability.manaCost !== undefined ? { manaCost: ability.manaCost } : {}),
                ...(ability.tapCost !== undefined ? { tapCost: ability.tapCost } : {}),
                ...(ability.costComponents !== undefined ? { costComponents: ability.costComponents } : {}),
                ...(ability.sacrificeSourceCost !== undefined ? { sacrificeSourceCost: ability.sacrificeSourceCost } : {}),
                ...(ability.returnSourceToHandCost !== undefined ? { returnSourceToHandCost: ability.returnSourceToHandCost } : {}),
                ...(ability.activateFromGraveyard !== undefined ? { activateFromGraveyard: ability.activateFromGraveyard } : {}),
                ...(ability.exileSourceFromGraveyard !== undefined ? { exileSourceFromGraveyard: ability.exileSourceFromGraveyard } : {}),
                ...(ability.exhaust !== undefined ? { exhaust: ability.exhaust } : {}),
                ...(ability.tapHelp !== undefined ? { tapHelp: ability.tapHelp } : {}),
                ...(ability.activationCondition !== undefined ? { activationCondition: ability.activationCondition } : {}),
                ...(ability.oncePerTurn !== undefined ? { oncePerTurn: ability.oncePerTurn } : {}),
                ...(ability.xTargets !== undefined ? { xTargets: ability.xTargets } : {}),
                ...(ability.sorceryOnly !== undefined ? { sorceryOnly: ability.sorceryOnly } : {}),
                ...(ability.loyaltyCost !== undefined ? { loyaltyCost: ability.loyaltyCost } : {}),
                ...(ability.validateTargets !== undefined ? { validateTargets: ability.validateTargets } : {}),
                ...(ability.resolveEffect !== undefined ? { resolveEffect: ability.resolveEffect } : {}),
            };
        }
    }
}
liftInlineAbilities(mtgDsl);

// Channel lifts like an inline ability: each `channel` def becomes a
// `<cardId>_channel` ability template, minted onto the stack by CHANNEL_CARD.
function liftChannelAbilities(dsl: GameDefinition<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>): void {
    const cards = dsl.cards!;
    for (const card of Object.values({ ...cards })) {
        if (!card.channel) continue;
        const id = abilityTemplateId(card.id, 'channel');
        if (cards[id]) throw new Error(`Channel template '${id}' collides with an existing template.`);
        cards[id] = {
            id,
            name: card.channel.name ?? `${card.name}: channel`,
            types: ['ability'],
            ...(card.channel.validateTargets !== undefined ? { validateTargets: card.channel.validateTargets } : {}),
            ...(card.channel.resolveEffect !== undefined ? { resolveEffect: card.channel.resolveEffect } : {}),
        };
    }
}
liftChannelAbilities(mtgDsl);

// Same lift for inline `choices`: each becomes a standalone `types: ['choice']`
// template (id `<cardId>_<key>`) whose hooks SUBMIT_CHOICE finds by the pending
// entity's template key — the continuation lives in the registry, never as a
// closure in state.
function liftInlineChoices(dsl: GameDefinition<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>): void {
    const cards = dsl.cards!;
    for (const card of Object.values({ ...cards })) {
        if (!card.choices) continue;
        for (const [key, choice] of Object.entries(card.choices)) {
            const id = choiceTemplateId(card.id, key);
            if (cards[id]) {
                throw new Error(`Choice template '${id}' collides with an existing template (abilities share the namespace).`);
            }
            // `targeted: true` (the stamp-family aim pattern) layers the
            // universal CR 115 restrictions over the card's own validateAnswer
            // at THIS one chokepoint — shroud/hexproof/protection reject the
            // answer up front (clients probe validateAnswer to grey targets)
            // instead of the ability fizzling silently at resolution.
            const validateAnswer = choice.targeted
                ? ((state, choiceEnt, answer, chooserId) => {
                    const base = choice.validateAnswer?.(state, choiceEnt, answer, chooserId) ?? true;
                    if (base !== true) return base;
                    const a = answer as { target?: unknown; targets?: unknown } | null;
                    const ids = [
                        ...(typeof a?.target === 'string' ? [a.target] : []),
                        ...(Array.isArray(a?.targets) ? (a.targets as unknown[]).filter((t): t is string => typeof t === 'string') : []),
                    ];
                    if (ids.length === 0) return true;
                    const controller = (choiceEnt.counters?.chooser as string | undefined) ?? chooserId;
                    return targetingRestrictionError(state, ids, controller) ?? true;
                }) satisfies MtgCardDef['validateAnswer']
                : choice.validateAnswer;
            cards[id] = {
                id,
                name: choice.name ?? `${card.name}: ${key}`,
                types: ['choice'],
                ...(choice.text !== undefined ? { text: choice.text } : {}),
                ...(validateAnswer !== undefined ? { validateAnswer } : {}),
                ...(choice.enumerateAnswers !== undefined ? { enumerateAnswers: choice.enumerateAnswers } : {}),
                ...(choice.answerShape !== undefined ? { answerShape: choice.answerShape } : {}),
                resolveChoice: choice.resolveChoice,
            };
        }
    }
}
liftInlineChoices(mtgDsl);

// Prepare (MH3): a card's `spellFace` becomes a standalone spell template
// `<cardId>_spell` — an ordinary instant/sorcery def whose cardType supplies
// validateCast/resolveSpell. CAST_PREPARED_SPELL mints a token copy of it onto
// the stack; the copy resolves and (being a token off the battlefield) ceases
// to exist. Shares the ability/choice namespace — throws on a collision.
function liftSpellFaces(dsl: GameDefinition<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>): void {
    const cards = dsl.cards!;
    for (const card of Object.values({ ...cards })) {
        if (!card.spellFace) continue;
        const id = preparedSpellTemplateId(card.id);
        if (cards[id]) {
            throw new Error(`Prepared-spell template '${id}' collides with an existing template (abilities/choices share the namespace).`);
        }
        cards[id] = { ...card.spellFace, id } as MtgCardDef;
    }
}
liftSpellFaces(mtgDsl);

/** GENERIC choice-answer candidates (the GA candidate-soup pattern, ported
 *  2026-07-04 for the cube client): any `types: ['choice']` template WITHOUT
 *  an authored enumerateAnswers gets this fallback. The shared SUBMIT_CHOICE
 *  enumerate runs every candidate through the guard (validateAnswer), so only
 *  LEGAL answers surface as offers — the soup may over-produce freely:
 *    · {}                              — empty/decline arms
 *    · {<idKey>: <id>} / {<idKey>: null} — the single-id answer families over
 *      every card in play or in the chooser-relevant zones
 *    · {player|target: <player id>}    — player picks
 *    · {<boolKey>: true|false}         — yes/no arms
 *    · {color: W..G}, {sacrifice: 1|2}, {spend: 0..energy}
 *    · identity arrangements when counters.n is present (Totality-Law-safe
 *      bot answers; the client renders these via its family table instead)
 *    · {targets: [<id>]}, {cancel: true} — the targeted-trigger pattern
 *  Wasteful but bounded (soup only brews while this chooser owes a decision);
 *  a template wanting smarter offers authors its own enumerateAnswers, which
 *  wins — searches (searchAnswerHooks) and shockland_entry already do. */
function genericChoiceAnswers(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    choice: MtgCardInstance,
    chooserId: string
): unknown[] {
    const out: unknown[] = [{}];
    const ids = new Set<string>();
    for (const zone of [state.fields.hand, state.fields.graveyard, state.fields.exile, state.fields.deck, state.fields.battlefield]) {
        for (const pid of state.players) for (const c of zone[pid] ?? []) ids.add(c.id);
    }
    for (const c of state.fields.stack) ids.add(c.id);
    const ID_KEYS = ['target', 'card', 'keep', 'toHand', 'play', 'sacrifice', 'land', 'discard', 'top'];
    for (const key of ID_KEYS) for (const id of ids) out.push({ [key]: id });
    for (const key of ID_KEYS) out.push({ [key]: null });
    for (const pid of state.players) out.push({ player: pid }, { target: pid });
    for (const key of ['pay', 'toBottom', 'toGraveyard', 'payLife', 'mill', 'attach', 'draw', 'transform', 'create']) {
        out.push({ [key]: true }, { [key]: false });
    }
    for (const color of ['W', 'U', 'B', 'R', 'G']) out.push({ color });
    out.push({ sacrifice: 1 }, { sacrifice: 2 });
    for (let n = 0; n <= Math.min(state.counters.energy?.[chooserId] ?? 0, 20); n++) out.push({ spend: n });
    const topN = choice.counters?.n;
    if (typeof topN === 'number') {
        const top = (state.fields.deck[chooserId] ?? []).slice(0, topN).map(c => c.id);
        out.push({ order: top }, { toTop: top, toBottom: [] });
    }
    for (const id of ids) out.push({ targets: [id] });
    // keep-arm BEFORE mulligan-arm: a naive first-offer consumer (bot,
    // smoke driver) should default to keeping, not to mulling forever
    out.push({ cancel: true }, { keep: true, bottom: [] }, { mulligan: true });

    // MASQUERADE FILTER (dogfood batch 3 — the cycling/Phantasmal/Tishana
    // class, 63 templates linted): a "missing key ⇒ decline" validator accepts
    // soup candidates whose keys it never reads, so every id-bearing pseudo-
    // answer becomes a fake clickable pick that silently DECLINES. Chokepoint
    // fix: drop any candidate that (a) names a real entity id, (b) validates,
    // and (c) resolves IDENTICALLY to the accepted no-op {} baseline —
    // resolveChoice is pure (returns actions), so the comparison is exact.
    // Templates whose {} is rejected (strict validators) have no baseline and
    // filter nothing; authored enumerateAnswers never reach this code.
    const def = mtgDsl.cards![choice.entityId];
    if (def?.validateAnswer && def.resolveChoice) {
        let baseline: string | null = null;
        try {
            baseline = def.validateAnswer(state, choice, {}, chooserId) === true
                ? JSON.stringify(def.resolveChoice(state, choice, {}, chooserId) ?? [])
                : null;
        } catch { baseline = null; }
        if (baseline !== null) {
            const filtered = out.filter(a => {
                const rec = a as Record<string, unknown>;
                // Explicit declines (all-null values, incl. {}) and boolean arms
                // ({pay:false} — the real "don't" half of a pair) are legitimate
                // baseline-equal answers. Everything else that LOOKS meaningful
                // (entity/player ids, colors, numbers) but resolves as the
                // baseline is a masquerade — the client would render it as a
                // real pick whose click silently declines.
                const looksMeaningful = Object.values(rec).some(v => v !== null && v !== undefined && typeof v !== 'boolean');
                if (!looksMeaningful) return true;
                try {
                    if (def.validateAnswer!(state, choice, a, chooserId) !== true) return true; // downstream validation drops it
                    return JSON.stringify(def.resolveChoice!(state, choice, a, chooserId) ?? []) !== baseline;
                } catch { return true; }
            });
            // JUNK-ARM SUPPRESSION (dogfood batch 4 C — Stoneforge's "don't to
            // bottom / to bottom / mill / decline ×9" row): when the template
            // has REAL picks (id-bearing answers that escape the baseline), the
            // remaining baseline-equal boolean/null arms are soup noise for
            // THIS template — its decision is "pick a card or decline". Keep
            // the escapers + exactly ONE canonical decline. Pure-boolean
            // templates (no real picks) keep their arms untouched.
            const escapes = (a: unknown): boolean => {
                try {
                    if (def.validateAnswer!(state, choice, a as Record<string, unknown>, chooserId) !== true) return false;
                    return JSON.stringify(def.resolveChoice!(state, choice, a, chooserId) ?? []) !== baseline;
                } catch { return false; }
            };
            const hasRealPick = filtered.some(a => {
                const rec = a as Record<string, unknown>;
                return Object.values(rec).some(v => typeof v === 'string'
                    && (state.players.includes(v) || findEntity(state, v) !== null)) && escapes(a);
            });
            // Boolean PAIRS where BOTH arms resolve as the baseline are junk
            // for THIS template (a real pair's true-arm escapes); and multiple
            // all-null decline arms collapse to ONE regardless of real picks
            // (boolean templates still rendered Decline ×N — batch 5 B).
            let declineKept = false;
            const tidy = filtered.filter(a => {
                const rec = a as Record<string, unknown>;
                const vals = Object.values(rec);
                const isNullish = vals.length === 0 || vals.every(v => v === null || v === undefined);
                if (isNullish) {
                    if (declineKept) return false;
                    declineKept = true;
                    return true;
                }
                if (vals.some(v => typeof v === 'boolean') && !escapes(a)) {
                    // keep a baseline-equal boolean arm only if its PAIR twin
                    // escapes (a genuine do/don't pair)
                    const key = Object.keys(rec)[0]!;
                    const twin = { ...rec, [key]: !(rec[key] as boolean) };
                    return escapes(twin);
                }
                return true;
            });
            if (hasRealPick) {
                let dk = false;
                return tidy.filter(a => {
                    if (escapes(a)) return true;
                    if (dk) return false;
                    dk = true; // the one canonical decline arm
                    return true;
                });
            }
            return tidy;
        }
    }
    return out;
}
// Tagged so guards can tell soup-fallback templates from authored ones (the
// decline-masquerade lint keys off this — see tests/choice-decline-masquerade-lint).
(genericChoiceAnswers as { soup?: boolean }).soup = true;
for (const def of Object.values(mtgDsl.cards!)) {
    if (def.types.includes('choice') && !def.enumerateAnswers) def.enumerateAnswers = genericChoiceAnswers;
}

// Declare each choice template's interaction shape from the closed protocol
// vocabulary (inert engine data — clients render one widget per shape,
// conformance proves totality + honesty). Curated composable shapes first, then
// the enumerable default. See answerShapes.ts.
stampAnswerShapes(mtgDsl);

