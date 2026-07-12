// Shared MTG card-building helpers extracted from cards.ts so per-card
// modules can reference them (equipment, jail/exile packages, keyword
// triggers, talismans, graveyard queries, prowess kits). Over-imports the
// full card toolkit — unused specifiers are harmless (noUnusedLocals off).

import { GameDefinition, GameState, GameAction, HydratedEntity, Effect } from '@cardinal/engine/engine/types.js';
import { createPriorityPhase, createPriorityAction, foldStatModifiers, modifierAppliesTo, sweepEffects, collectTriggerFirings, sweepGameOver, gameOverError, mintFromSeq, drawTopCard, createOrderTriggersChoice } from '@cardinal/engine/dsls/shared.js';
import {
    modifyEntityCounter, removeEntity, internalOnly,
    findEntity, getCardBehavior, getBehaviorByTemplateId, shuffle, shuffleField as shuffleFieldAction, addModifier, addTrigger, addEffect,
    removeEffect, revealEntity, concealEntity, setEntityVisibility, visibleToOwner, visibleToNone, generateRandom,
} from '@cardinal/engine/engine/index.js';
import { modifyCounter, moveEntity, placeEntity } from '../../writes.js';
import { MtgInstanceCounters, MtgCardDef, MtgAbilityDef, MtgChoiceDef, MtgEntityDef, MtgCardInstance, MtgEntityInstance, abilityTemplateId, choiceTemplateId, PERMANENT_TYPES, isPermanentType, isPermanent, primaryType, MtgCounters, MtgFields } from '../../types.js';
import { MtgDsl, getMtgDsl } from '../../dsl-ref.js';
import { fetchland, dualLand, shockland, fastland, surveilLand, vergeLand, triome, horizonLand } from './lands.js';
import { payMana, payTwoPools, impulsePlayableCard, resolveManaAbility, ParsedCost, parseCost, serializeCost, addCosts, reduceGeneric, foldCostReduction, castingCost, chosenOptions, chosenOptionTargets, chosenModes, chosenModeTargets, chosenMethod, MTG_LIVE_FIELDS, pendingChoice, pendingChoiceError, haltedError, calculatePower, calculateToughness, hasKeyword, targetingRestrictionError, expireSourceNotOnBattlefield, becameTargeted, mintAbilityOnStack, postChoice, dealsInStep, anyFirstStrikers, lethalRemaining, attackersNeedingDivision, assignCombatDamage, enterBattlefield, enterBattlefieldReset, registerPrintedAbilities, exileOnDeathEffect, manifestDread, manifestFaceDown, FACE_DOWN_CREATURE_ID, mintCreatureTokens, mintTokenCopyOf, mintAttachedToken, mintSpellCopiesOnStack, prowessKit, swiftspearProwess, monkProwess, emberheartProwess, apnapTriggerActions, emitTriggerSteps, mtgApnapPolicy, battlefieldTargetType, targetCreatureOrPlayer, targetCreatureOrPlaneswalker, damageAnyTarget, MAX_HAND_SIZE, targetCreature, registerModifier, postPayOrCounter, stampTriggerTargets, postUginColoredExile, becomeMonarch, planAndPay, devotionTo, targetStackSpell, destroyPermanent, gainLife, cardColors, amassOrcs, canForceSacrifice, forceSacrifice, postLibrarySearch, searchResolutionActions, searchAnswerHooks, booleanAnswers, manaValue, scryActions, scryChoiceDef, grantedCastActive, warpKit, impulseExile, currentTypes, currentSubtypes, isCreatureNow, cardTypeCountInGraveyards, putWithHasteAndDoom, targetCreatureCardInGraveyard, reanimateAndAttach, becomeCopyOf, gainControl, transformTo, exileAndReturnTransformed, sagaTriggers, castProhibitionError, sorcerySpeed, priorityPhase, priorityAction, emptyManaPools, manaStep } from '../../utils.js';



/** An Equipment def: artifact + Equipment subtype, a sorcery-speed equip
 *  ability targeting your own creature (re-equip just repoints attachedTo),
 *  and an aura-style modifier suite selecting the equipped creature via
 *  matchTarget (the Monster Role precedent). The host-left SBA UNATTACHES
 *  equipment instead of burying it. */
export function equipmentDef(opts: {
    id: string; name: string; manaCost: string; equipCost: string; text: string;
    power?: number; toughness?: number; grants?: string[]; grantWard?: number;
    modifiers?: MtgCardDef['modifiers'];
    abilities?: MtgCardDef['abilities'];
    triggers?: MtgCardDef['triggers'];
    extra?: Partial<MtgCardDef>;
}): MtgCardDef {
    const boost: NonNullable<MtgCardDef['modifiers']> = {
        ...(opts.power !== undefined || opts.toughness !== undefined || opts.grants || opts.grantWard !== undefined ? {
            equipped_boost: {
                aura: true,
                // matchTarget receives a SYNTHETIC source ({id, entityId} —
                // no counters); read the LIVE instance for attachedTo.
                matchTarget: (state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, source: MtgCardInstance, target: MtgCardInstance) =>
                    (findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.entity as MtgCardInstance | undefined)?.counters?.attachedTo === target.id,
                ...(opts.power !== undefined ? { calculatePower: (b: number) => b + opts.power! } : {}),
                ...(opts.toughness !== undefined ? { calculateToughness: (b: number) => b + opts.toughness! } : {}),
                ...(opts.grants ? { grantKeywords: opts.grants } : {}),
                ...(opts.grantWard !== undefined ? { grantWard: opts.grantWard } : {}),
            },
        } : {}),
        ...(opts.modifiers ?? {}),
    };
    return {
        id: opts.id, name: opts.name, types: ['artifact'], subtypes: ['Equipment'],
        manaCost: opts.manaCost, text: opts.text,
        staticAbilities: Object.keys(boost),
        modifiers: boost,
        abilities: {
            equip: {
                name: `${opts.name}: equip`, manaCost: opts.equipCost, sorceryOnly: true,
                validateTargets: targetCreature('a creature you control', { controller: 'self' }),
                resolveEffect: (state, instance, _c, targets) => {
                    const source = instance.counters!.source as string;
                    if (findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName !== 'battlefield') return [];
                    return [
                        modifyEntityCounter({ entityId: source, counterKey: 'attachedTo', operation: 'set', value: targets[0]! }),
                        // The grant's layer-6 timestamp is the ATTACH, not the
                        // equipment's entry (re-equipping an elked creature
                        // re-grants — CR 613.7).
                        modifyEntityCounter({ entityId: source, counterKey: 'attachedSeq', operation: 'set', value: state.counters.entity_seq as number }),
                    ];
                },
            },
            ...(opts.abilities ?? {}),
        },
        ...(opts.triggers ? { triggers: opts.triggers } : {}),
        ...(opts.extra ?? {}),
    };
}

/** THE JAIL PATTERN factories ("exile … until ~ leaves the battlefield"):
 *  entry poses a target choice → the jail ability exiles with a jailedBy
 *  stamp → the jailer's own LEFT_BATTLEFIELD (looksBack) returns everything
 *  it holds. Clients: Leyline Binding, Portable Hole (Palace Jailer predates
 *  the factory with its monarch-keyed release). */
export function jailerEntryTrigger(
    cardId: string,
    pickKey: string,
    legal: (state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, controller: string, t: string) => boolean
): NonNullable<MtgCardDef['triggers']>[string] {
    return {
        on: 'PERMANENT_ENTERED',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, index) => {
            if ((action.payload?.entityId as string | undefined) !== self.id) return [];
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
            const anyLegal = state.players.some(p => (state.fields.battlefield[p] || []).some(c => legal(state, controller, c.id)));
            if (!anyLegal) return [];
            return [
                ...mintAbilityOnStack(state, abilityTemplateId(cardId, 'bind'), self.id, controller, [], index, { targetsPending: true }),
                ...postChoice(state, choiceTemplateId(cardId, pickKey), controller, { jailer: self.id }, index),
            ];
        },
    };
}
export function jailAbility(cardId: string): MtgAbilityDef {
    return {
        activated: false,
        resolveEffect: (state, instance) => {
            const t = instance.counters?.targets as string | undefined;
            if (!t) return [];
            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
            if (!loc || loc.fieldName !== 'battlefield') return [];
            const perm = loc.entity as MtgCardInstance;
            const jailer = instance.counters?.source as string;
            return [
                moveEntity({ entityId: t, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! }),
                modifyEntityCounter({ entityId: t, counterKey: 'jailedBy', operation: 'set', value: jailer }),
            ];
        },
    };
}
export function jailerReleaseTrigger(cardId: string): NonNullable<MtgCardDef['triggers']>[string] {
    return {
        on: 'LEFT_BATTLEFIELD',
        looksBack: true,
        handle: (state, self, action, _index) => {
            if ((action.payload?.entityId as string | undefined) !== self.id) return [];
            const actions: GameAction[] = [];
            for (const p of state.players) {
                for (const card of state.fields.exile[p] || []) {
                    if (card.counters?.jailedBy !== self.id) continue;
                    actions.push(modifyEntityCounter({ entityId: card.id, counterKey: 'jailedBy', operation: 'set', value: '' }));
                    actions.push(...enterBattlefield(state, card, p));
                }
            }
            return actions;
        },
    };
}
export function jailPickChoice(
    cardId: string,
    what: string,
    // The SAME target filter the entry trigger uses to decide whether to post
    // the choice — re-applied here at SUBMIT time (CR: an illegal answer must be
    // rejected even when a legal target exists elsewhere). Pass the identical
    // predicate `jailerEntryTrigger` got so the two can never diverge.
    legal?: (state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, controller: string, t: string) => boolean
): MtgChoiceDef {
    return {
        name: `Exile ${what} until this leaves the battlefield`,
        targeted: true,
        validateAnswer: (state, choice, answer, chooserId) => {
            const t = (answer as { target?: unknown })?.target;
            if (typeof t !== 'string') return 'Answer must be { target }.';
            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
            if (!loc || loc.fieldName !== 'battlefield') return `'${t}' is not on the battlefield.`;
            if (legal && !legal(state, chooserId, t)) return `'${t}' is not ${what}.`;
            return true;
        },
        resolveChoice: (state, choice, answer) =>
            stampTriggerTargets(state, abilityTemplateId(cardId, 'bind'), [(answer as { target: string }).target]),
    };
}

/** Hand-exile "jail" (Tidehollow Sculler, Deep-Cavern Bat): on ETB the
 *  controller exiles a nonland card from a target opponent's hand until the
 *  source leaves. Mirrors the battlefield jail but for the hand→exile→HAND
 *  zone pair; it reuses the same `jailedBy` counter (keyed by the source
 *  instance id, so a hand-jailer's release only ever matches — and returns
 *  to hand — the cards IT exiled, never a battlefield-jailer's prisoners).
 *  Post unconditionally like Duress; totality is handled in validateAnswer
 *  (decline is legal exactly when no nonland card qualifies, or always when
 *  the effect is optional). */
export function handJailPickChoice(cardId: string, optional: boolean): MtgChoiceDef {
    void cardId;
    const nonlandExists = (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        victim: string
    ) => (state.fields.hand[victim] || []).some(c => !getCardBehavior(getMtgDsl(), c).types.includes('land'));
    return {
        name: optional
            ? 'You may exile a nonland card from their hand until this leaves'
            : 'Choose a nonland card to exile until this leaves',
        validateAnswer: (state, choice, answer, _chooserId) => {
            const t = (answer as { card?: unknown })?.card;
            const victim = choice.counters!.victim as string;
            if (t === null || t === undefined) {
                if (optional) return true;
                return nonlandExists(state, victim) ? 'A nonland card exists — you must choose one.' : true;
            }
            if (typeof t !== 'string') return 'Answer must be { card } or { card: null }.';
            const card = (state.fields.hand[victim] || []).find(c => c.id === t);
            if (!card) return `'${t}' is not in their hand.`;
            return !getCardBehavior(getMtgDsl(), card).types.includes('land') ? true : `'${card.name}' is a land.`;
        },
        resolveChoice: (state, choice, answer) => {
            const t = (answer as { card?: string | null }).card;
            const victim = choice.counters!.victim as string;
            // Retract the whole-hand reveal this choice's post granted (Deep-Cavern
            // Bat / Tidehollow Sculler): the un-taken cards stay in the victim's
            // (private) hand, so leaving them revealed is a standing leak — the
            // jailer would see that hand forever after.
            const seen = (state.fields.hand[victim] || []).map(c => c.id);
            const actions: GameAction[] = seen.length ? [concealEntity({ entityIds: seen })] : [];
            if (!t) return actions;
            const jailer = choice.counters!.jailer as string;
            const card = (state.fields.hand[victim] || []).find(c => c.id === t);
            if (!card) return actions;
            const owner = (card.owner as string | undefined) ?? victim;
            actions.push(
                moveEntity({ entityId: t, toField: 'exile', toPlayerId: owner }),
                modifyEntityCounter({ entityId: t, counterKey: 'jailedBy', operation: 'set', value: jailer }),
            );
            return actions;
        },
    };
}
/** ETB half of the hand-jail: reveal the sole opponent's hand (2-player, so
 *  the "target opponent" auto-resolves — Grief precedent) and post the pick
 *  choice. `reveal` toggles reveal-to-controller (Tidehollow "reveals") vs a
 *  private look (Deep-Cavern Bat "look at"); both surface the hand only to
 *  the controller here. */
export function handJailEntryTrigger(cardId: string, pickKey: string): NonNullable<MtgCardDef['triggers']>[string] {
    return {
        on: 'PERMANENT_ENTERED',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, index) => {
            if ((action.payload?.entityId as string | undefined) !== self.id) return [];
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller) return [];
            const opp = state.players.find(p => p !== controller);
            if (!opp) return [];
            return [
                ...(state.fields.hand[opp] || []).map(c => revealEntity({ entityIds: [c.id], toPlayers: [controller] })),
                ...postChoice(state, choiceTemplateId(cardId, pickKey), controller, { victim: opp, jailer: self.id }, index),
            ];
        },
    };
}
/** LEAVE half of the hand-jail: return every card this source jailed to its
 *  owner's HAND (vs the battlefield jail's return-to-battlefield). */
export function handJailReleaseTrigger(): NonNullable<MtgCardDef['triggers']>[string] {
    return {
        on: 'LEFT_BATTLEFIELD',
        looksBack: true,
        handle: (state, self, action, _index) => {
            if ((action.payload?.entityId as string | undefined) !== self.id) return [];
            const actions: GameAction[] = [];
            for (const p of state.players) {
                for (const card of state.fields.exile[p] || []) {
                    if (card.counters?.jailedBy !== self.id) continue;
                    actions.push(modifyEntityCounter({ entityId: card.id, counterKey: 'jailedBy', operation: 'set', value: '' }));
                    actions.push(moveEntity({ entityId: card.id, toField: 'hand', toPlayerId: (card.owner as string | undefined) ?? p }));
                }
            }
            return actions;
        },
    };
}

/** The exalted trigger (Noble/Ignoble Hierarch): a creature you control
 *  attacking ALONE gets +1/+1 until end of turn. */
export function exaltedTrigger(cardId: string): NonNullable<MtgCardDef['triggers']>[string] {
    return {
        on: 'DECLARE_ATTACKERS',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, index) => {
            const attackers = (action.payload?.attackerIds as string[] | undefined) ?? [];
            if (attackers.length !== 1) return [];
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller || action.playerId !== controller) return [];
            // uniq = firing index: two Exalted sources boosting one lone attacker
            // register `exalted_boost_<target>_<seq>` off one snapshot and would
            // collide at ADD_EFFECT without a per-firing suffix (spec §4.1a).
            return registerModifier(state, { key: 'exalted_boost', sourceTemplateId: cardId, sourceInstanceId: self.id, targetId: attackers[0]!, uniq: index });
        },
    };
}

/** Landfall ("whenever a land you control enters"): a PERMANENT_ENTERED trigger
 *  filtered to a land on the source-controller's battlefield. The handler runs
 *  with the entered land's id + the source controller. */
export function landfallTrigger(
    handler: (
        state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
        self: MtgCardInstance,
        controller: string,
        landId: string,
        index: number
    ) => GameAction[]
): NonNullable<MtgCardDef['triggers']>[string] {
    return {
        on: 'PERMANENT_ENTERED',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, index) => {
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller) return [];
            const landId = action.payload?.entityId as string | undefined;
            if (!landId) return [];
            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, landId);
            if (!loc || loc.fieldName !== 'battlefield' || loc.playerId !== controller) return [];
            if (!currentTypes(state, loc.entity as MtgCardInstance).includes('land')) return [];
            return handler(state, self, controller, landId, index);
        },
    };
}

/** dig_bin filter test: 'permanent' matches any permanent card type; anything
 *  else is a single primary/secondary card type ('land', 'creature', …). */
export function digMatches(state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, card: MtgCardInstance, filter: string): boolean {
    const types = getCardBehavior(getMtgDsl(), card).types;
    return filter === 'permanent' ? types.some(isPermanentType) : types.includes(filter);
}

/** Duress-family hand filters. */
export function duressFilterOk(filter: string, b: MtgCardDef): boolean {
    switch (filter) {
        case 'noncreature_nonland': return !b.types.includes('creature') && !b.types.includes('land');
        case 'nonland': return !b.types.includes('land');
        case 'nonland_mv3': return !b.types.includes('land') && manaValue(b) <= 3;
        case 'instant_sorcery': return b.types.includes('instant') || b.types.includes('sorcery');
        default: return false;
    }
}

/** The talisman cycle: {T}: {C}; {T}: either color at 1 damage to you. */
export function talismanDef(id: string, name: string, a: string, b: string): MtgCardDef {
    return {
        id, name, types: ['artifact'], manaCost: '2',
        text: `{T}: Add {C}. {T}: Add {${a}} or {${b}}. This artifact deals 1 damage to you.`,
        manaAbilities: {
            c: { produces: 'C' },
            [a.toLowerCase()]: { produces: a, selfDamage: 1 },
            [b.toLowerCase()]: { produces: b, selfDamage: 1 },
        },
    };
}

/** Path to Exile / Erode: removal + the victim's optional basic-land ransom. */
export function pathExileEffect(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    instance: MtgCardInstance,
    targetId: string,
    mode: 'exile' | 'destroy'
): GameAction[] {
    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targetId);
    if (!loc || loc.fieldName !== 'battlefield') return [];
    const perm = loc.entity as MtgCardInstance;
    const controller = loc.playerId!;
    const removal = mode === 'exile'
        ? [moveEntity({ entityId: perm.id, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? controller })]
        : destroyPermanent(state, targetId);
    const hasBasic = (state.fields.deck[controller] || []).length > 0;
    return [
        ...removal,
        ...(hasBasic
            ? [revealEntity({ field: 'deck', fieldPlayerId: controller, index: 0, amount: (state.fields.deck[controller] || []).length, toPlayers: [controller] }),
               ...postChoice(state, 'path_basic_search', controller, {}, instance.id)]
            : []),
    ];
}

/** Living weapon: mint a 0/0 Germ and attach on entry. */
export function livingWeaponTrigger(): NonNullable<MtgCardDef['triggers']>[string] {
    return {
        on: 'PERMANENT_ENTERED',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, _index) => {
            if ((action.payload?.entityId as string | undefined) !== self.id) return [];
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller) return [];
            const { base: seq, bump } = mintFromSeq(state);
            const germId = `token_germ_token_${controller}_${seq}`;
            return [
                bump,
                placeEntity({
                    entity: { id: germId, entityId: 'germ_token', name: 'Phyrexian Germ', types: ['creature'], isToken: true, owner: controller },
                    toField: 'battlefield', toPlayerId: controller,
                }),
                ...enterBattlefield(state, { id: germId, entityId: 'germ_token' }, controller, { placed: true }),
                modifyEntityCounter({ entityId: self.id, counterKey: 'attachedTo', operation: 'set', value: germId }),
                modifyEntityCounter({ entityId: self.id, counterKey: 'attachedSeq', operation: 'set', value: seq }),
            ];
        },
    };
}

/** "Return the top creature card of your graveyard, hasty, exiled at the
 *  next end step" (Shallow Grave / Corpse Dance): finds the topmost creature
 *  (graveyard is ordered, index 0 = newest), enters it, grants haste, and
 *  registers the exile doom onto it. */
export function shallowGraveActions(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    hostTemplateId: string,
    controllerId: string
): GameAction[] {
    // "The top creature card of your graveyard" is the MOST RECENTLY added — the
    // HIGHEST array index (later CREATURE_DIED events append to the end), not the
    // first match `.find` returns (the oldest). Scan from the top of the pile.
    const gy = state.fields.graveyard[controllerId] || [];
    let top: (typeof gy)[number] | undefined;
    for (let i = gy.length - 1; i >= 0; i--) {
        if (getCardBehavior(getMtgDsl(), gy[i]!).types.includes('creature')) { top = gy[i]; break; }
    }
    if (!top) return [];
    const { base: seq, bump } = mintFromSeq(state, 2);
    return [
        bump,
        ...enterBattlefield(state, top, controllerId),
        addModifier({ modifier: {
            instanceId: `rush_${top.id}_${seq}`,
            sourceInstanceId: top.id, sourceTemplateId: hostTemplateId,
            modifierKey: 'rush_haste', layer: 0, targetId: top.id,
        } }),
        addTrigger({ trigger: {
            instanceId: `exile_doom_${top.id}_${seq + 1}`,
            sourceInstanceId: top.id, sourceTemplateId: hostTemplateId,
            triggerKey: 'exile_doom', order: 0,
        } }),
    ];
}

/** The end-step exile doom (dynamicOnly — registered onto the returned
 *  creature by shallowGraveActions). */
export function exileDoomTrigger(): NonNullable<MtgCardDef['triggers']>[string] {
    return {
        on: 'END_STEP_BEGAN',
        dynamicOnly: true,
        handle: (state, self, _action, _index) => {
            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
            if (!loc || loc.fieldName !== 'battlefield') return [];
            return [moveEntity({ entityId: self.id, toField: 'exile', toPlayerId: ((self as MtgCardInstance).owner as string | undefined) ?? loc.playerId! })];
        },
    };
}

export const cutterMonkProwess = prowessKit('monk_prowess_token');
export const otterProwess = prowessKit('otter_token');


/** Validate a single target that must be a card in ANY player's graveyard
 *  satisfying `pred` (Deathrite Shaman's three graveyard-exile abilities;
 *  the reanimation-target shape). Count-agnostic per-card check, safe under
 *  resolution re-validation. */
export function graveyardCardTarget(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    targets: string[],
    pred: (behavior: MtgCardDef) => boolean,
    label: string,
): true | string {
    if (targets.length !== 1) return `Requires one target ${label} card in a graveyard.`;
    for (const p of state.players) {
        const card = (state.fields.graveyard[p] || []).find(c => c.id === targets[0]);
        if (card) {
            return pred(getCardBehavior(getMtgDsl(), card)) ? true : `'${card.name}' is not a ${label} card.`;
        }
    }
    return `Target ${label} card must be in a graveyard.`;
}

/** Exile a card found in ANY player's graveyard (to its owner's exile). */
export function exileGraveyardCard(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    id: string,
): GameAction[] {
    for (const p of state.players) {
        const card = (state.fields.graveyard[p] || []).find(c => c.id === id);
        if (card) return [moveEntity({ entityId: id, toField: 'exile', toPlayerId: (card.owner as string | undefined) ?? p })];
    }
    return [];
}

/** The number of artifacts the given permanent's controller controls,
 *  counting the permanent itself (Urza's Construct CDA). Reads live types so
 *  animated artifacts count. */
export function artifactsControlled(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    target: MtgCardInstance,
): number {
    const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id)?.playerId;
    if (!controller) return 0;
    return (state.fields.battlefield[controller] || []).filter(c => currentTypes(state, c).includes('artifact')).length;
}

/** Domain: the number of basic land types among the given permanent's
 *  controller's lands (Leyline Binding's count, reused for Territorial Kavu's
 *  characteristic-defining P/T). */
export function domainOf(
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    target: MtgCardInstance,
): number {
    const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id)?.playerId;
    if (!controller) return 0;
    const basics = new Set<string>();
    for (const perm of state.fields.battlefield[controller] || []) {
        if (!currentTypes(state, perm).includes('land')) continue;
        for (const t of ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest']) {
            if (currentSubtypes(state, perm).includes(t)) basics.add(t);
        }
    }
    return basics.size;
}
