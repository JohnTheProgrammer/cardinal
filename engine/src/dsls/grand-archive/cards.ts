import { GameState, GameAction } from '../../engine/types.js';
import { getCardBehavior, findEntity, modifyEntityCounter, addModifier, addTrigger, removeEffect, generateRandom } from '../../engine/index.js';
import { moveEntity } from './writes.js';
import { postChoice } from '../shared.js';
import { GACounters, GAFields, GACardDef, GAEntityDef, GACardInstance } from './types.js';
import { getGrandArchiveDsl } from './dsl-ref.js';
import { championOf, controllerOf, championClassMatches, championLevel, enterTrigger, targetUnit, targetAlly, opponentControlsElementChampion, entityHasClass, cruxKnightAttackBonus, stormSeerLevelBonus, isWeapon, isAttacking, payReserve, choiceTemplateId } from './utils.js';
import { materializeCardActions } from './materialize.js';
import { glimpse } from './glimpse.js';
import { grantPreventPoints, grantPreventInstance } from './prevention.js';

type GAState = GameState<GACounters, GAFields, GACardDef, GAEntityDef>;

// ─── Grand Archive card pool ───────────────────────────────────────────────────
//
// DATA-ONLY card definitions for the two starter decks (Lorraine & Rai). Stats,
// costs, and types are transcribed from docs/ga-oracle-texts.md (the verified
// source of truth); the two decklists live in docs/grand-archive-decks.txt.
//
// No behavior hooks yet — resolveEffect/triggers/etc. arrive in later waves. The
// two level-0 SPIRIT champions retain their scaffold form (their "On Enter: draw
// seven" IS the opening hand, dealt directly in onSetup, see index.ts). Material
// deck = champions + regalia (memoryCost); main deck = allies/actions/attacks
// (reserveCost). The cardType prototypes below give generic bodies until waves 1-4.

export const grandArchiveCardTypes: Record<string, Partial<GACardDef>> = {
    // Prototypes are intentionally minimal for the scaffold — resolvePlay for
    // ally summon, attack resolution, and action speed gating arrive with the
    // stack/combat/payment tasks. getCardBehavior merges these under each card.
    champion: {},
    ally: {},
    action: {},
    attack: {},
    regalia: {},
    choice: {},
    ability: {},
};

export const grandArchiveCards: Record<string, GACardDef> = {
    // ══ Lorraine — Material Deck (champions + regalia) ═════════════════════════

    // ── Level-0 SPIRIT champions (start on the field) ──────────────────────────
    spirit_of_wind: {
        id: 'spirit_of_wind',
        name: 'Spirit of Wind',
        type: 'champion',
        element: 'WIND',
        classes: ['SPIRIT'],
        lineage: 'spirit',
        life: 15,
        level: 0,
        memoryCost: 0,
        // "On Enter: Draw seven cards." — modeled as the opening-hand deal in onSetup.
    },
    lorraine_wandering_warrior: {
        id: 'lorraine_wandering_warrior',
        name: 'Lorraine, Wandering Warrior',
        type: 'champion',
        element: 'NORM',
        classes: ['WARRIOR'],
        subtypes: ['HUMAN'],
        lineage: 'lorraine',
        life: 20,
        level: 1,
        memoryCost: 1,
        // "On Enter: Materialize a weapon card with memory cost 0 from your material
        // deck." A FREE tutor-materialize (bypasses the 1/turn latch and memory cost):
        // the ability offers the mem-0 weapons in your material deck and places the
        // chosen one via the shared materialize placement.
        triggers: {
            on_enter: enterTrigger((state, self) => {
                const owner = controllerOf(state, self);
                return owner ? [{ type: 'MATERIALIZE_FREE_WEAPON', playerId: owner, payload: { sourceId: self.id } }] : [];
            }),
        },
        choices: {
            /** Choose which mem-0 weapon to tutor from your material deck. Only posted
             *  when ≥1 candidate exists; the chosen weapon is placed via the shared
             *  materialize (registers its effects, seeds durability, fires On-Enter). */
            tutor: {
                name: 'Materialize a weapon (memory cost 0) from your material deck',
                validateAnswer: (state, choice, answer, chooserId) => {
                    const candidates = JSON.parse(choice.counters!.candidates as string) as string[];
                    const weaponId = (answer as { weaponId?: unknown } | undefined)?.weaponId;
                    if (typeof weaponId !== 'string' || !candidates.includes(weaponId)) return 'Choose one of the offered weapons.';
                    if (!(state.fields.material_deck[chooserId] ?? []).some(c => c.id === weaponId)) return 'That weapon is no longer in your material deck.';
                    return true;
                },
                resolveChoice: (state, _choice, answer, chooserId) => {
                    const weaponId = (answer as { weaponId: string }).weaponId;
                    if (!(state.fields.material_deck[chooserId] ?? []).some(c => c.id === weaponId)) return []; // raced away
                    return materializeCardActions(state, chooserId, weaponId);
                },
            },
        },
    },
    lorraine_blademaster: {
        id: 'lorraine_blademaster',
        name: 'Lorraine, Blademaster',
        type: 'champion',
        element: 'NORM',
        classes: ['WARRIOR'],
        subtypes: ['HUMAN'],
        lineage: 'lorraine',
        life: 24,
        level: 2,
        memoryCost: 2,
        // "On Enter: Until end of turn, Lorraine's attacks get +2 POWER and gain
        // 'On Kill: Draw a card.'" Grants two until-EOT effects anchored to the
        // champion, whose LOGIC lives on the blademaster_boon holder template (never
        // field-placed, so registerEntityEffects won't make them permanent): a +2
        // calculatePower modifier and an On-Kill trigger (fires when THIS champion
        // dealt the lethal blow — killerId on ALLY_DIED). Both swept in the End phase.
        triggers: {
            on_enter: enterTrigger((_state, self) => [
                addModifier({ modifier: { instanceId: `bm_boon_${self.id}`, sourceInstanceId: self.id, sourceTemplateId: 'blademaster_boon', modifierKey: 'power2', targetId: self.id, layer: 0 } }),
                addTrigger({ trigger: { instanceId: `bm_onkill_${self.id}`, sourceInstanceId: self.id, sourceTemplateId: 'blademaster_boon', triggerKey: 'on_kill_draw' } }),
            ]),
        },
    },
    /** Disembodied holder for Lorraine, Blademaster's until-EOT grant — never in a
     *  deck or on the field, so its effects are applied ONLY by the On-Enter (with
     *  untilEndOfTurn flags), not auto-registered as permanent by registerEntityEffects. */
    blademaster_boon: {
        id: 'blademaster_boon',
        name: "Blademaster's Boon",
        type: 'ability',
        modifiers: {
            power2: { calculatePower: (base: number) => base + 2, untilEndOfTurn: true },
        },
        triggers: {
            on_kill_draw: {
                on: 'ALLY_DIED',
                untilEndOfTurn: true,
                // `self` is the anchor champion (sourceInstanceId). Draw when the
                // champion dealt the lethal blow to the dying unit.
                handle: (state, self, action) => {
                    if (action.payload?.killerId !== self.id) return [];
                    const owner = controllerOf(state, self);
                    return owner ? [{ type: 'DRAW_CARD', payload: { playerId: owner } }] : [];
                },
            },
        },
    },
    lorraine_crux_knight: {
        id: 'lorraine_crux_knight',
        name: 'Lorraine, Crux Knight',
        type: 'champion',
        element: 'CRUX',
        classes: ['WARRIOR'],
        subtypes: ['HUMAN'],
        lineage: 'lorraine',
        life: 28,
        level: 3,
        memoryCost: 3,
        // "Lorraine's attacks get +1 POWER for each regalia weapon card in your
        // banishment." — a self-aura folded into the champion's attack power.
        modifiers: {
            weapon_power: {
                matchTarget: (state, source, target) => source.id === target.id, // buffs herself (the champion)
                calculatePower: (base: number, state: GAState, champ: GACardInstance) => base + cruxKnightAttackBonus(state, champ),
            },
        },
    },
    bauble_of_abundance: {
        id: 'bauble_of_abundance',
        name: 'Bauble of Abundance',
        type: 'regalia',
        element: 'NORM',
        classes: ['CLERIC'],
        subtypes: ['BAUBLE'],
        memoryCost: 0,
        // "Banish Bauble of Abundance: Each player draws a card."
        activated: {
            banishSelf: true,
            effect: (state) => state.players.map(pid => ({ type: 'DRAW_CARD', payload: { playerId: pid } })),
        },
    },
    clarent_sword_of_peace: {
        id: 'clarent_sword_of_peace',
        name: 'Clarent, Sword of Peace',
        type: 'regalia',
        element: 'NORM',
        classes: ['WARRIOR'],
        subtypes: ['SWORD'],
        power: 1,
        durability: 2,
        memoryCost: 1,
        // "[Class Bonus] Remove a durability counter from Clarent: Prevent the next 1
        // non-combat damage that would be dealt to each unit you control this turn."
        // Stamps a 1-point non-combat shield on each unit you currently control (a
        // unit summoned later this turn doesn't get one — a minor simplification).
        prevention: { filter: 'noncombat', untilEndOfTurn: true },
        activated: {
            durabilityCost: 1,
            condition: (state, self, actor) =>
                championClassMatches(state, actor, getCardBehavior(getGrandArchiveDsl(), self))
                    ? true : 'Clarent needs a matching (WARRIOR) champion to activate.',
            effect: (state, _self, actor) => (state.fields.field[actor] ?? [])
                .flatMap(u => grantPreventPoints(u.id, 1, 'clarent_sword_of_peace', String(state.counters.entity_seq))),
        },
    },
    fire_resonance_bauble: {
        id: 'fire_resonance_bauble',
        name: 'Fire Resonance Bauble',
        type: 'regalia',
        element: 'NORM',
        classes: ['MAGE'],
        subtypes: ['BAUBLE'],
        memoryCost: 0,
        // "Banish Fire Resonance Bauble: Draw a card. Activate only if an opponent
        // controls a fire element champion."
        activated: {
            banishSelf: true,
            condition: (state, _self, actor) =>
                opponentControlsElementChampion(state, actor, 'FIRE') ? true : 'Activate only if an opponent controls a fire element champion.',
            effect: (_state, _self, actor) => [{ type: 'DRAW_CARD', payload: { playerId: actor } }],
        },
    },
    life_essence_amulet: {
        id: 'life_essence_amulet',
        name: 'Life Essence Amulet',
        type: 'regalia',
        element: 'NORM',
        classes: ['MAGE'],
        subtypes: ['BAUBLE'],
        memoryCost: 0,
        // Shared: appears in BOTH the Lorraine and Rai material decks.
        // "Whenever an ally you control dies while it's not your turn, you may banish
        // Life Essence Amulet. If you do, draw a card." — an optional-banish trigger.
        triggers: {
            ally_died_offturn: {
                on: 'ALLY_DIED',
                handle: (state, self, action) => {
                    const owner = controllerOf(state, self);
                    if (!owner) return [];
                    if (action.payload?.playerId !== owner) return []; // must be an ally YOU control
                    if (state.turnState.activePlayerId === owner) return []; // only while it's NOT your turn
                    return [{ type: 'OPTIONAL_BANISH_DRAW', playerId: owner, payload: { regaliaId: self.id } }];
                },
            },
        },
    },
    surveillance_stone: {
        id: 'surveillance_stone',
        name: 'Surveillance Stone',
        type: 'regalia',
        element: 'NORM',
        classes: ['MAGE'],
        subtypes: ['CRYSTAL'],
        memoryCost: 0,
        // "Whenever an opponent declares an attack with a unit for the third time
        // each turn, you may banish Surveillance Stone. If you do, draw a card." —
        // an ordinal threshold read off the ATTACK_DECLARED event's stamped ordinal.
        triggers: {
            opponent_third_attack: {
                on: 'ATTACK_DECLARED',
                handle: (state, self, action) => {
                    const owner = controllerOf(state, self);
                    if (!owner) return [];
                    if (action.payload?.playerId === owner) return []; // must be an OPPONENT's attack
                    if (action.payload?.ordinal !== 3) return [];       // exactly the third this turn
                    return [{ type: 'OPTIONAL_BANISH_DRAW', playerId: owner, payload: { regaliaId: self.id } }];
                },
            },
        },
    },
    ornamental_greatsword: {
        id: 'ornamental_greatsword',
        name: 'Ornamental Greatsword',
        type: 'regalia',
        element: 'NORM',
        classes: ['GUARDIAN', 'WARRIOR'],
        subtypes: ['SWORD'],
        power: 1,
        durability: 1,
        memoryCost: 0,
        // "[Class Bonus] On Enter: Target ally you control gets +1 POWER until end of
        // turn." A triggered-ability target (chosen at resolution, not a cast-time
        // payload — see ON_ENTER_BUFF_ALLY): the ability mints on the stack, checks
        // the [Class Bonus] gate, and posts the target-ally choice if you have one.
        triggers: {
            on_enter: enterTrigger((state, self) => {
                const owner = controllerOf(state, self);
                return owner ? [{ type: 'ON_ENTER_BUFF_ALLY', playerId: owner, payload: { sourceId: self.id } }] : [];
            }),
        },
        choices: {
            /** Choose an ally you control to receive +1 POWER until end of turn. The
             *  floating modifier's LOGIC lives HERE on the choice template (never
             *  field-placed, so registerEntityEffects won't auto-register it as an inert
             *  aura — mirrors how Arcane Sight hangs `temp_level` on its action card).
             *  Only posted when a legal ally exists, so there is always a valid answer. */
            buff: {
                name: 'Choose an ally to give +1 POWER until end of turn',
                modifiers: {
                    temp_power: { calculatePower: (base: number) => base + 1, untilEndOfTurn: true },
                },
                validateAnswer: (state, _choice, answer, chooserId) => {
                    const allyId = (answer as { allyId?: unknown } | undefined)?.allyId;
                    const ally = targetAlly(state, allyId);
                    if (!ally || findEntity(state, allyId as string)?.playerId !== chooserId) return 'Choose an ally you control.';
                    return true;
                },
                resolveChoice: (state, choice, answer, _chooserId) => {
                    const allyId = (answer as { allyId: string }).allyId;
                    const sourceId = choice.counters!.sourceId as string;
                    if (!targetAlly(state, allyId)) return []; // ally left play since the offer — fizzle
                    return [addModifier({ modifier: {
                        instanceId: `obuff_${sourceId}_${allyId}`,
                        sourceInstanceId: sourceId,
                        sourceTemplateId: choice.entityId, // temp_power lives on this lifted choice template
                        modifierKey: 'temp_power',
                        targetId: allyId,
                        layer: 0,
                    } })];
                },
            },
        },
    },
    sword_of_seeking: {
        id: 'sword_of_seeking',
        name: 'Sword of Seeking',
        type: 'regalia',
        element: 'NORM',
        classes: ['WARRIOR'],
        subtypes: ['SWORD'],
        power: 1,
        durability: 2,
        memoryCost: 0,
    },
    warriors_longsword: {
        id: 'warriors_longsword',
        name: "Warrior's Longsword",
        type: 'regalia',
        element: 'NORM',
        classes: ['WARRIOR'],
        subtypes: ['SWORD'],
        power: 1,
        durability: 2,
        memoryCost: 1,
        // "[Class Bonus] Warrior's Longsword gets +1 POWER." — folded into the
        // weapon's effective power when a WARRIOR champion attacks with it.
        powerBonus: (state, controllerId, self) => championClassMatches(state, controllerId, self) ? 1 : 0,
    },
    prismatic_edge: {
        id: 'prismatic_edge',
        name: 'Prismatic Edge',
        type: 'regalia',
        element: 'CRUX',
        classes: ['WARRIOR'],
        subtypes: ['SWORD'],
        power: 3,
        durability: 1,
        memoryCost: 2,
        // "[Class Bonus] On Enter: Each player reveals all cards in their memory. If a
        // fire element card was revealed, choose a unit and deal 3 damage to it. If a
        // water element card was revealed, draw a card. If a wind element card was
        // revealed, each opponent banishes a card at random from their memory."
        // Composite On-Enter — see PRISMATIC_EDGE_ENTER (all existing primitives).
        triggers: {
            on_enter: enterTrigger((state, self) => {
                const owner = controllerOf(state, self);
                return owner ? [{ type: 'PRISMATIC_EDGE_ENTER', playerId: owner, payload: { sourceId: self.id } }] : [];
            }),
        },
        choices: {
            /** The FIRE branch: choose any unit on the field and deal it 3 damage. A unit
             *  always exists (champions), so the choice never deadlocks. */
            fire: {
                name: 'Choose a unit to deal 3 damage to',
                // Key the answer on `target` (the GA house key for "choose a unit on
                // the field" choices — see the fire-discard `damage` choice below).
                // The generic choice-answer soup enumerates `{target: <fieldUnitId>}`
                // but never `{targetId: …}`, so keying on `targetId` surfaced ZERO
                // legal SUBMIT_CHOICE answers and a seat-only client hard-stalled on
                // the FIRE branch.
                validateAnswer: (state, _choice, answer) => {
                    const target = (answer as { target?: unknown } | undefined)?.target;
                    return targetUnit(state, target) ? true : 'Choose a unit on the field.';
                },
                resolveChoice: (state, choice, answer) => {
                    const target = (answer as { target: string }).target;
                    if (!targetUnit(state, target)) return []; // target left play
                    return [{ type: 'DAMAGE_TARGET', payload: { targetId: target, amount: 3, sourceId: choice.counters!.sourceId as string } }];
                },
            },
        },
    },

    // ══ Lorraine — Main Deck (allies / actions / attacks) ══════════════════════
    banner_knight: {
        id: 'banner_knight',
        name: 'Banner Knight',
        type: 'ally',
        element: 'NORM',
        classes: ['WARRIOR'],
        subtypes: ['HUMAN'],
        reserveCost: 2,
        power: 1,
        life: 3,
        // "[Class Bonus] [Level 2+] Other allies and weapons you control get +1
        // POWER." An aura folded into each matching unit's calculatePower (allies via
        // calculatePower, weapons via effectiveWeaponPower — both fold now).
        modifiers: {
            banner: {
                matchTarget: (state, source, target) => {
                    if (source.id === target.id) return false; // "OTHER" units
                    const pid = findEntity(state, source.id)?.playerId;
                    if (!pid || findEntity(state, target.id)?.playerId !== pid) return false; // you control
                    const tb = getCardBehavior(getGrandArchiveDsl(), target);
                    if (tb.type !== 'ally' && !isWeapon(tb)) return false;
                    // [Class Bonus] (WARRIOR champion) + [Level 2+].
                    return championClassMatches(state, pid, getCardBehavior(getGrandArchiveDsl(), source))
                        && championLevel(state, pid) >= 2;
                },
                calculatePower: (base: number) => base + 1,
            },
        },
    },
    crusader_of_aesa: {
        id: 'crusader_of_aesa',
        name: 'Crusader of Aesa',
        type: 'ally',
        element: 'NORM',
        classes: ['WARRIOR'],
        subtypes: ['HUMAN'],
        reserveCost: 3,
        power: 2,
        life: 4,
        // "Crusader of Aesa enters the field rested." + "[Class Bonus] Intercept."
        entersRested: true,
        classBonus: { intercept: true },
    },
    deflecting_edge: {
        id: 'deflecting_edge',
        name: 'Deflecting Edge',
        type: 'action',
        element: 'NORM',
        classes: ['WARRIOR'],
        subtypes: ['SWORD', 'REACTION'],
        reserveCost: 1,
        speed: 'fast',
        // "Prevent the next 3 combat damage that would be dealt to target unit this
        // turn." (The Sword-weapon cost reduction is a Wave 4 cost fold.)
        prevention: { filter: 'combat', untilEndOfTurn: true },
        validateTargets: (state, target) => targetUnit(state, target) ? true : 'Deflecting Edge must target a unit.',
        resolveEffect: (state, self, _controllerId, target) => {
            if (!targetUnit(state, target)) return []; // fizzle: target left play since activation
            return grantPreventPoints(target as string, 3, 'deflecting_edge', self.id);
        },
    },
    esteemed_knight: {
        id: 'esteemed_knight',
        name: 'Esteemed Knight',
        type: 'ally',
        element: 'NORM',
        classes: ['WARRIOR'],
        subtypes: ['HUMAN'],
        reserveCost: 3,
        power: 2,
        life: 3,
        // "[Class Bonus] Intercept."
        classBonus: { intercept: true },
    },
    honorable_vanguard: {
        id: 'honorable_vanguard',
        name: 'Honorable Vanguard',
        type: 'ally',
        element: 'NORM',
        classes: ['WARRIOR'],
        subtypes: ['HUMAN'],
        reserveCost: 2,
        power: 1,
        life: 2,
        floatingMemory: true,
    },
    inspiring_call: {
        id: 'inspiring_call',
        name: 'Inspiring Call',
        type: 'action',
        element: 'NORM',
        classes: ['WARRIOR'],
        subtypes: ['SKILL'],
        reserveCost: 3,
        speed: 'fast',
        // "Costs 2 less if your champion has attacked this turn. Allies you control get
        // +1 POWER until end of turn. Draw a card into your memory." Team +1 POWER = one
        // temp_power modifier per ally (like Favorable Winds' life buff); the memory
        // draw moves the top of your deck into memory instead of hand.
        conditionalCostReduction: (state, actor) => (state.counters.champion_attacked_this_turn[actor] ? 2 : 0),
        modifiers: {
            temp_power: { calculatePower: (base: number) => base + 1, untilEndOfTurn: true },
        },
        resolveEffect: (state, self, controllerId) => {
            const actions: GameAction[] = (state.fields.field[controllerId] ?? [])
                .filter(u => getCardBehavior(getGrandArchiveDsl(), u).type === 'ally')
                .map(ally => addModifier({ modifier: {
                    instanceId: `icall_${self.id}_${ally.id}`,
                    sourceInstanceId: self.id,
                    sourceTemplateId: 'inspiring_call',
                    modifierKey: 'temp_power',
                    targetId: ally.id,
                    layer: 0,
                } }));
            // "Draw a card into your memory" — route through DRAW_CARD (toField memory)
            // like scry_the_skies/glimpse, so drawing from an empty deck sets the decked
            // loss latch rather than silently no-opping (a raw moveEntity would).
            actions.push({ type: 'DRAW_CARD', payload: { playerId: controllerId, toField: 'memory' } });
            return actions;
        },
    },
    opening_cut: {
        id: 'opening_cut',
        name: 'Opening Cut',
        type: 'attack',
        element: 'NORM',
        classes: ['WARRIOR'],
        subtypes: ['SWORD'],
        reserveCost: 1,
        power: 1,
        // [Class Bonus] +2 POWER while you have EXACTLY one card in memory.
        powerBonus: (state, controllerId, self) =>
            championClassMatches(state, controllerId, self) && (state.fields.memory[controllerId]?.length ?? 0) === 1 ? 2 : 0,
    },
    savage_slash: {
        id: 'savage_slash',
        name: 'Savage Slash',
        type: 'attack',
        element: 'NORM',
        classes: ['WARRIOR'],
        subtypes: ['SWORD'],
        reserveCost: 2,
        power: 2,
        // [Class Bonus] Floating Memory (class-gated; see hasFloatingMemory).
        classBonus: { floatingMemory: true },
    },
    sudden_steel: {
        id: 'sudden_steel',
        name: 'Sudden Steel',
        type: 'attack',
        element: 'NORM',
        classes: ['WARRIOR'],
        subtypes: ['SWORD'],
        reserveCost: 6,
        power: 5,
        // [Class Bonus] Efficiency — costs LV less to activate while champion is WARRIOR.
        classBonus: { efficiency: true },
    },
    training_session: {
        id: 'training_session',
        name: 'Training Session',
        type: 'action',
        element: 'NORM',
        classes: ['TAMER', 'WARRIOR'],
        subtypes: ['SKILL'],
        reserveCost: 2,
        speed: 'slow',
        // "Put a buff counter on target ally you control." (+1 power / +1 life each.)
        validateTargets: (state, target, _self, controllerId) => {
            const ally = targetAlly(state, target);
            if (!ally) return 'Training Session must target an ally.';
            if (controllerOf(state, ally) !== controllerId) return 'Training Session must target an ally you control.';
            return true;
        },
        resolveEffect: (state, _self, controllerId, target) => {
            const ally = targetAlly(state, target);
            if (!ally || controllerOf(state, ally) !== controllerId) return []; // fizzle: ally left your control
            return [modifyEntityCounter({ entityId: ally.id, counterKey: 'buff', operation: 'add', value: 1 })];
        },
    },
    veteran_soldier: {
        id: 'veteran_soldier',
        name: 'Veteran Soldier',
        type: 'ally',
        element: 'NORM',
        classes: ['WARRIOR'],
        subtypes: ['HUMAN'],
        reserveCost: 5,
        power: 2,
        life: 3,
        floatingMemory: true,
    },
    weaponsmith: {
        id: 'weaponsmith',
        name: 'Weaponsmith',
        type: 'ally',
        element: 'NORM',
        classes: ['WARRIOR'],
        subtypes: ['HUMAN'],
        reserveCost: 2,
        power: 1,
        life: 3,
        // "[Class Bonus] At the beginning of your recollection phase, put a durability
        // counter on target weapon you control." Fires on PHASE_ENTERED(recollection,
        // yours); the minted WEAPONSMITH_DURABILITY re-checks the [Class Bonus] gate
        // and posts the targeted `add_durability` choice (fizzles if you control no
        // weapon — a "target weapon you control" with no legal target).
        triggers: {
            at_recollection: {
                on: 'PHASE_ENTERED',
                handle: (state, self, action) => {
                    const owner = controllerOf(state, self);
                    if (!owner) return [];
                    if (action.payload?.phase !== 'recollection') return [];
                    if (action.payload?.player !== owner) return []; // "your" recollection phase
                    return [{ type: 'WEAPONSMITH_DURABILITY', playerId: owner, payload: { sourceId: self.id } }];
                },
            },
        },
        choices: {
            /** Choose a weapon you control to receive a durability counter. Only posted
             *  when you control ≥1 weapon, so there is always a legal answer. */
            durability: {
                name: 'Choose a weapon you control to put a durability counter on',
                validateAnswer: (state, _choice, answer, chooserId) => {
                    const weaponId = (answer as { weaponId?: unknown } | undefined)?.weaponId;
                    if (typeof weaponId !== 'string') return 'Choose a weapon you control.';
                    const loc = findEntity(state, weaponId);
                    if (!loc || loc.fieldName !== 'field' || loc.playerId !== chooserId || !isWeapon(getCardBehavior(getGrandArchiveDsl(), loc.entity as GACardInstance)))
                        return 'Choose a weapon you control.';
                    return true;
                },
                resolveChoice: (state, _choice, answer, chooserId) => {
                    const weaponId = (answer as { weaponId: string }).weaponId;
                    const loc = findEntity(state, weaponId);
                    if (!loc || loc.playerId !== chooserId || !isWeapon(getCardBehavior(getGrandArchiveDsl(), loc.entity as GACardInstance))) return []; // raced away
                    return [modifyEntityCounter({ entityId: weaponId, counterKey: 'durability', operation: 'add', value: 1 })];
                },
            },
        },
    },
    favorable_winds: {
        id: 'favorable_winds',
        name: 'Favorable Winds',
        type: 'action',
        element: 'WIND',
        classes: ['MAGE'],
        subtypes: ['SPELL'],
        reserveCost: 1,
        speed: 'fast',
        floatingMemory: true,
        // "Allies you control get +1 LIFE until end of turn." An ACTION, so this
        // modifier is never auto-registered as an aura (registerEntityEffects only
        // fires on field entry); on resolution it hangs a temp_life modifier on each
        // ally you currently control, anchored to that ally (so it survives this card
        // going to the graveyard) and swept in the End phase. Ally life folds this via
        // effectiveAllyLife — the life analogue of the power fold.
        modifiers: {
            temp_life: { calculateAllyLife: (base: number) => base + 1, untilEndOfTurn: true },
        },
        resolveEffect: (state, self, controllerId) =>
            (state.fields.field[controllerId] ?? [])
                .filter(u => getCardBehavior(getGrandArchiveDsl(), u).type === 'ally')
                .map(ally => addModifier({ modifier: {
                    instanceId: `fwinds_${self.id}_${ally.id}`,
                    sourceInstanceId: self.id,
                    sourceTemplateId: 'favorable_winds',
                    modifierKey: 'temp_life',
                    targetId: ally.id,
                    layer: 0,
                } })),
    },
    hurricane_sweep: {
        id: 'hurricane_sweep',
        name: 'Hurricane Sweep',
        type: 'attack',
        element: 'WIND',
        classes: ['WARRIOR'],
        subtypes: ['SWORD'],
        reserveCost: 5,
        power: 1,
        // Cleave: the attack hits every unit the chosen opponent controls and can't
        // be intercepted. The flag is read at declaration off the champion's intent;
        // combat.ts fans the damage batch across the defender's field and skips the
        // intercept window. [Class Bonus] Efficiency is a cost reduction (not modeled
        // on the resolved intent — costs are paid at activation).
        cleave: true,
    },
    phalanx_captain: {
        id: 'phalanx_captain',
        name: 'Phalanx Captain',
        type: 'ally',
        element: 'WIND',
        classes: ['WARRIOR'],
        subtypes: ['HUMAN'],
        reserveCost: 5,
        power: 1,
        life: 4,
        // "Other Human allies you control get +1 POWER as long as they're attacking."
        // (No [Class Bonus] on this clause — unconditional aura, but only while the
        // target is the declared attacker.) The cost-reduction clause is Wave 4.
        modifiers: {
            rally: {
                matchTarget: (state, source, target) => {
                    if (source.id === target.id) return false; // "OTHER"
                    const pid = findEntity(state, source.id)?.playerId;
                    if (!pid || findEntity(state, target.id)?.playerId !== pid) return false;
                    const tb = getCardBehavior(getGrandArchiveDsl(), target);
                    if (tb.type !== 'ally' || !(tb.subtypes ?? []).includes('HUMAN')) return false;
                    return isAttacking(state, target.id); // "as long as they're attacking"
                },
                calculatePower: (base: number) => base + 1,
            },
        },
    },
    reclaim: {
        id: 'reclaim',
        name: 'Reclaim',
        type: 'action',
        element: 'WIND',
        classes: ['MAGE'],
        subtypes: ['SPELL'],
        reserveCost: 2,
        speed: 'fast',
        floatingMemory: true,
        // "Return target ally you control to its owner's hand."
        validateTargets: (state, target, _self, controllerId) => {
            const ally = targetAlly(state, target);
            if (!ally || findEntity(state, target as string)?.playerId !== controllerId) return 'Reclaim must target an ally you control.';
            return true;
        },
        resolveEffect: (state, _self, controllerId, target) => {
            const ally = targetAlly(state, target);
            if (!ally || findEntity(state, target as string)?.playerId !== controllerId) return []; // fizzle: left play / stolen since activation
            return [moveEntity({ entityId: target as string, toField: 'hand', toPlayerId: ally.owner ?? controllerId })];
        },
    },
    swift_recruit: {
        id: 'swift_recruit',
        name: 'Swift Recruit',
        type: 'ally',
        element: 'WIND',
        classes: ['WARRIOR'],
        subtypes: ['HUMAN'],
        reserveCost: 2,
        power: 1,
        life: 2,
        // Swift Recruit prints unconditional Intercept + Floating Memory (verified).
        intercept: true,
        floatingMemory: true,
    },
    wind_cutter: {
        id: 'wind_cutter',
        name: 'Wind Cutter',
        type: 'attack',
        element: 'WIND',
        classes: ['RANGER', 'WARRIOR'],
        subtypes: ['SWORD'],
        reserveCost: 2,
        power: 1,
        // [Class Bonus] +1 POWER.
        powerBonus: (state, controllerId, self) => championClassMatches(state, controllerId, self) ? 1 : 0,
        // On Hit: reveal a random card from your memory; if it's WIND, return Wind
        // Cutter (spent to the graveyard) to memory. The champion's only damage source
        // is its attack, which spends its intent in the same batch — so the trigger
        // keys on the DAMAGE_DEALT whose source is the owner's champion and looks back
        // on it as the card lands in the graveyard (fires once, that spend batch). It
        // is minted onto the Effects Stack; the random reveal is a GENERATE_RANDOM
        // continuation resolved by WIND_CUTTER_ON_HIT.
        triggers: {
            on_hit: {
                on: 'DAMAGE_DEALT',
                looksBack: true,
                handle: (state, self, action) => {
                    const owner = controllerOf(state, self);
                    if (!owner) return [];
                    const champ = championOf(state, owner);
                    if (!champ || action.payload?.sourceId !== champ.id) return []; // not our champion's hit
                    const memorySize = (state.fields.memory[owner] ?? []).length;
                    if (memorySize === 0) return []; // no card to reveal
                    return [generateRandom({
                        spec: { mode: 'int', min: 0, max: memorySize - 1 },
                        then: { type: 'WIND_CUTTER_ON_HIT', playerId: owner, payload: { cardId: self.id } },
                    })];
                },
            },
        },
    },
    crux_sight: {
        id: 'crux_sight',
        name: 'Crux Sight',
        type: 'action',
        element: 'CRUX',
        classes: ['MAGE'],
        subtypes: ['SPELL'],
        reserveCost: 0,
        speed: 'fast',
        // "As an additional cost, you MAY pay an extra reserve of 2. If you do, banish
        // this card as it resolves and it gains 'Return a crux element card from your
        // graveyard to your hand.' Draw a card." The optional cost + its 2 reserve
        // cards ride payload.cost = { pay: true, cards: [id, id] }; paying stamps
        // crux_upgraded (which drives both the self-banish and the graveyard return).
        additionalCost: (state, self, actor, cost) => {
            const c = cost as { pay?: boolean; cards?: string[] } | undefined;
            if (!c?.pay) return { pay: [] }; // optional — declined
            const cards = c.cards ?? [];
            if (cards.length !== 2 || new Set(cards).size !== 2) return { error: "Crux Sight's optional cost is an extra reserve of 2." };
            for (const id of cards) {
                const loc = findEntity(state, id);
                if (id === self.id || !loc || loc.fieldName !== 'hand' || loc.playerId !== actor)
                    return { error: 'Choose 2 other cards in your hand to pay the extra reserve.' };
            }
            return { pay: [...payReserve(actor, cards), modifyEntityCounter({ entityId: self.id, counterKey: 'crux_upgraded', operation: 'set', value: true })] };
        },
        resolveZone: (_state, self) => (self.counters?.crux_upgraded ? 'banish' : 'graveyard'),
        resolveEffect: (state, self, controllerId) => {
            const actions: GameAction[] = [{ type: 'DRAW_CARD', payload: { playerId: controllerId } }];
            if (self.counters?.crux_upgraded) {
                // "gains: return a crux element card from your graveyard to your hand."
                // (This card banishes itself, so it can't return itself.)
                const crux = (state.fields.graveyard[controllerId] ?? []).filter(c => getCardBehavior(getGrandArchiveDsl(), c).element === 'CRUX');
                if (crux.length > 0) actions.push(...postChoice(getGrandArchiveDsl(), state, choiceTemplateId('crux_sight', 'return'), controllerId, { candidates: JSON.stringify(crux.map(c => c.id)) }, self.id));
            }
            return actions;
        },
        choices: {
            /** Crux Sight (upgraded) — return a Crux-element card from your graveyard to
             *  your hand. Only posted when ≥1 such card exists, so there is always a
             *  legal answer. */
            return: {
                name: 'Return a Crux card from your graveyard to your hand',
                validateAnswer: (state, choice, answer, chooserId) => {
                    const candidates = JSON.parse(choice.counters!.candidates as string) as string[];
                    const cardId = (answer as { cardId?: unknown } | undefined)?.cardId;
                    if (typeof cardId !== 'string' || !candidates.includes(cardId)) return 'Choose one of your Crux cards in the graveyard.';
                    if (!(state.fields.graveyard[chooserId] ?? []).some(c => c.id === cardId)) return 'That card is no longer in your graveyard.';
                    return true;
                },
                resolveChoice: (state, _choice, answer, chooserId) => {
                    const cardId = (answer as { cardId: string }).cardId;
                    if (!(state.fields.graveyard[chooserId] ?? []).some(c => c.id === cardId)) return []; // raced away
                    return [moveEntity({ entityId: cardId, toField: 'hand', toPlayerId: chooserId })];
                },
            },
        },
    },
    spirit_blade_ascension: {
        id: 'spirit_blade_ascension',
        name: 'Spirit Blade: Ascension',
        type: 'action',
        element: 'CRUX',
        classes: ['WARRIOR'],
        subtypes: ['SPELL'],
        reserveCost: 1,
        speed: 'fast',
        // "As an additional cost, return a Sword regalia you own to your material deck.
        // Choose a Sword regalia from your material deck or banishment and put it onto
        // the field." A Sword regalia = a regalia with the SWORD subtype.
        additionalCost: (state, _self, actor, cost) => {
            const regId = (cost as { returnSword?: string } | undefined)?.returnSword;
            const loc = regId ? findEntity(state, regId) : undefined;
            const beh = loc ? getCardBehavior(getGrandArchiveDsl(), loc.entity as GACardInstance) : undefined;
            if (!regId || !loc || loc.fieldName !== 'field' || loc.playerId !== actor || !(beh?.type === 'regalia' && (beh.subtypes ?? []).includes('SWORD')))
                return { error: 'Ascension requires returning a Sword regalia you own to your material deck.' };
            return { pay: [moveEntity({ entityId: regId, toField: 'material_deck', toPlayerId: (loc.entity as GACardInstance).owner ?? actor })] };
        },
        resolveEffect: (state, self, controllerId) => {
            const isSword = (c: GACardInstance) => { const b = getCardBehavior(getGrandArchiveDsl(), c); return b.type === 'regalia' && (b.subtypes ?? []).includes('SWORD'); };
            const candidates = [...(state.fields.material_deck[controllerId] ?? []), ...(state.fields.banish[controllerId] ?? [])].filter(isSword);
            if (candidates.length === 0) return []; // "put it onto the field" with no candidate → nothing happens
            return postChoice(getGrandArchiveDsl(), state, choiceTemplateId('spirit_blade_ascension', 'tutor'), controllerId, { candidates: JSON.stringify(candidates.map(c => c.id)) }, self.id);
        },
        choices: {
            /** Spirit Blade: Ascension — choose a Sword regalia from your material deck or
             *  banishment to put onto the field. Only posted when ≥1 candidate exists; the
             *  chosen card is placed via the shared materialize (registers effects, seeds
             *  durability, fires On-Enter — zone-agnostic across material deck / banish). */
            tutor: {
                name: 'Put a Sword regalia from your material deck or banishment onto the field',
                validateAnswer: (state, choice, answer, chooserId) => {
                    const candidates = JSON.parse(choice.counters!.candidates as string) as string[];
                    const regId = (answer as { regaliaId?: unknown } | undefined)?.regaliaId;
                    if (typeof regId !== 'string' || !candidates.includes(regId)) return 'Choose one of the offered Sword regalia.';
                    const inZone = (state.fields.material_deck[chooserId] ?? []).some(c => c.id === regId)
                        || (state.fields.banish[chooserId] ?? []).some(c => c.id === regId);
                    if (!inZone) return 'That regalia is no longer available.';
                    return true;
                },
                resolveChoice: (state, _choice, answer, chooserId) => {
                    const regId = (answer as { regaliaId: string }).regaliaId;
                    return materializeCardActions(state, chooserId, regId);
                },
            },
        },
    },
    spirit_blade_dispersion: {
        id: 'spirit_blade_dispersion',
        name: 'Spirit Blade: Dispersion',
        type: 'action',
        element: 'CRUX',
        classes: ['WARRIOR'],
        subtypes: ['SPELL'],
        reserveCost: 0,
        speed: 'fast',
        // "Remove all durability from any number of Sword weapons you control, banish
        // them. Choose any number of units and deal damage equal to the durability
        // removed, split among them." The weapon selection + damage distribution are a
        // single resolution-time choice (`dispersion`) — no persistent state, so no
        // effect params; the empty selection is the decline arm (Totality Law).
        resolveEffect: (state, self, controllerId) => {
            const isSword = (c: GACardInstance) => { const b = getCardBehavior(getGrandArchiveDsl(), c); return b.type === 'regalia' && (b.subtypes ?? []).includes('SWORD'); };
            if (!(state.fields.field[controllerId] ?? []).some(isSword)) return []; // no Sword weapons → nothing to disperse
            return postChoice(getGrandArchiveDsl(), state, choiceTemplateId('spirit_blade_dispersion', 'resolve'), controllerId, { sourceId: self.id }, self.id);
        },
        choices: {
            /** Banish any number of your Sword weapons and split the total durability
             *  removed as damage among any number of units. One choice captures both
             *  selections; the empty answer (no weapons, no split) is the legal decline
             *  arm. Validation ties the split total to the banished durability. */
            resolve: {
                name: 'Banish Sword weapons and split their durability as damage among units',
                validateAnswer: (state, _choice, answer, chooserId) => {
                    const a = (answer ?? {}) as { weapons?: string[]; split?: { target: string; amount: number }[] };
                    const weapons = a.weapons ?? [];
                    const split = a.split ?? [];
                    if (new Set(weapons).size !== weapons.length) return 'A weapon can only be chosen once.';
                    let total = 0;
                    for (const w of weapons) {
                        const loc = findEntity(state, w);
                        const b = loc ? getCardBehavior(getGrandArchiveDsl(), loc.entity as GACardInstance) : undefined;
                        if (!loc || loc.fieldName !== 'field' || loc.playerId !== chooserId || !(b?.type === 'regalia' && (b.subtypes ?? []).includes('SWORD')))
                            return 'Choose Sword weapons you control.';
                        total += ((loc.entity as GACardInstance).counters?.durability as number | undefined) ?? 0;
                    }
                    let sum = 0;
                    for (const sd of split) {
                        if (!Number.isInteger(sd.amount) || sd.amount <= 0) return 'Each damage assignment must be a positive integer.';
                        if (!targetUnit(state, sd.target)) return 'Split damage only among units on the field.';
                        sum += sd.amount;
                    }
                    if (sum !== total) return `The damage split must total ${total} (the durability removed).`;
                    return true;
                },
                resolveChoice: (state, choice, answer, chooserId) => {
                    const a = (answer ?? {}) as { weapons?: string[]; split?: { target: string; amount: number }[] };
                    const actions: GameAction[] = [];
                    for (const w of a.weapons ?? []) actions.push(moveEntity({ entityId: w, toField: 'banish', toPlayerId: chooserId }));
                    for (const sd of a.split ?? []) actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: sd.target, amount: sd.amount, sourceId: choice.counters!.sourceId as string } });
                    return actions;
                },
                // ENUMERATE (2026-07-04): decline + the SINGLE-sword shapes — each
                // sword's full durability onto each single unit. Multi-sword /
                // multi-way splits are composed by the client (validateAnswer
                // stays the authority); these singles keep the bot and the
                // button UI able to act.
                enumerateAnswers: (state, _choice, chooserId) => {
                    const out: unknown[] = [{}];
                    const swords = (state.fields.field[chooserId] ?? []).filter(c => {
                        const b = getCardBehavior(getGrandArchiveDsl(), c);
                        return b.type === 'regalia' && (b.subtypes ?? []).includes('SWORD');
                    });
                    const units = state.players.flatMap(pid => state.fields.field[pid] ?? [])
                        .filter(u => targetUnit(state, u.id));
                    for (const sword of swords) {
                        const dur = (sword.counters?.durability as number | undefined) ?? 0;
                        if (dur <= 0) continue;
                        for (const unit of units) {
                            out.push({ weapons: [sword.id], split: [{ target: unit.id, amount: dur }] });
                        }
                    }
                    return out;
                },
            },
        },
    },
    spirit_blade_ghost_strike: {
        id: 'spirit_blade_ghost_strike',
        name: 'Spirit Blade: Ghost Strike',
        type: 'attack',
        element: 'CRUX',
        classes: ['WARRIOR'],
        subtypes: ['SWORD'],
        reserveCost: 0,
        power: 1,
        // "On Attack: You may banish a card from your material deck. If you do, your
        // champion's attacks get +1 POWER until end of turn." Fires when the champion
        // attacks with Ghost Strike in its intent; mints the optional boon (a choice).
        triggers: {
            on_attack: {
                on: 'ATTACK_DECLARED',
                handle: (state, self, action) => {
                    const owner = state.players.find(p => (state.fields.intent[p] ?? []).some(c => c.id === self.id));
                    if (!owner) return [];
                    const champ = championOf(state, owner);
                    if (!champ || action.payload?.attacker !== champ.id) return []; // only when the champion attacks with it
                    return [{ type: 'GHOST_STRIKE_BOON', playerId: owner, payload: { sourceId: self.id } }];
                },
            },
        },
        choices: {
            /** Optional boon: banish a card from your material deck (or decline) for +1
             *  champion attack power until end of turn (hosted on the ghost_strike_focus
             *  holder). Declining is always legal (the "may"). */
            boon: {
                name: 'Banish a card from your material deck for +1 champion attack power?',
                validateAnswer: (state, _choice, answer, chooserId) => {
                    const banishId = (answer as { banish?: unknown } | undefined)?.banish;
                    if (banishId === undefined || banishId === null) return true; // decline (the "may")
                    if (typeof banishId !== 'string' || !(state.fields.material_deck[chooserId] ?? []).some(c => c.id === banishId))
                        return 'Choose a card from your material deck to banish.';
                    return true;
                },
                resolveChoice: (state, choice, answer, chooserId) => {
                    const banishId = (answer as { banish?: string } | undefined)?.banish;
                    if (!banishId) return []; // declined — no boon
                    const champ = championOf(state, chooserId);
                    const actions: GameAction[] = [moveEntity({ entityId: banishId, toField: 'banish', toPlayerId: chooserId })];
                    if (champ) actions.push(addModifier({ modifier: {
                        instanceId: `ghost_${choice.counters!.sourceId as string}_${champ.id}`,
                        sourceInstanceId: champ.id,
                        sourceTemplateId: 'ghost_strike_focus',
                        modifierKey: 'temp_power',
                        targetId: champ.id,
                        layer: 0,
                    } }));
                    return actions;
                },
            },
        },
    },
    /** Holder for Ghost Strike's granted "champion's attacks get +1 POWER until end of
     *  turn" — folded into the champion's attack power (calculatePower). Never
     *  field-placed (the blademaster_boon pattern). */
    ghost_strike_focus: {
        id: 'ghost_strike_focus',
        name: 'Ghost Strike Focus',
        type: 'ability',
        modifiers: {
            temp_power: { calculatePower: (base: number) => base + 1, untilEndOfTurn: true },
        },
    },
    spirit_blade_infusion: {
        id: 'spirit_blade_infusion',
        name: 'Spirit Blade: Infusion',
        type: 'action',
        element: 'CRUX',
        classes: ['WARRIOR'],
        subtypes: ['SPELL'],
        reserveCost: 2,
        speed: 'fast',
        // "This card costs 2 less if your champion has dealt combat damage this turn.
        // Until end of turn, target Sword weapon gets +3 POWER and 'On Champion Hit:
        // Draw a card.'" The buff + granted trigger live on the infusion_boon holder,
        // anchored to the weapon (swept at EOT); the granted trigger reuses the
        // On-Champion-Hit pattern (DAMAGE_DEALT whose source is your champion).
        conditionalCostReduction: (state, actor) => state.counters.champion_dealt_combat_damage_this_turn[actor] ? 2 : 0,
        validateTargets: (state, target, _self, controllerId) => {
            const loc = findEntity(state, target as string);
            const b = loc ? getCardBehavior(getGrandArchiveDsl(), loc.entity as GACardInstance) : undefined;
            if (!loc || loc.fieldName !== 'field' || loc.playerId !== controllerId || !(b?.type === 'regalia' && (b.subtypes ?? []).includes('SWORD')))
                return 'Infusion must target a Sword weapon you control.';
            return true;
        },
        resolveEffect: (state, _self, controllerId, target) => {
            const weaponId = target as string;
            const loc = findEntity(state, weaponId);
            const b = loc ? getCardBehavior(getGrandArchiveDsl(), loc.entity as GACardInstance) : undefined;
            if (!loc || loc.fieldName !== 'field' || !(b?.type === 'regalia' && (b.subtypes ?? []).includes('SWORD'))) return []; // fizzle
            return [
                addModifier({ modifier: { instanceId: `infusion_pow_${weaponId}`, sourceInstanceId: weaponId, sourceTemplateId: 'infusion_boon', modifierKey: 'temp_power_3', targetId: weaponId, layer: 0 } }),
                addTrigger({ trigger: { instanceId: `infusion_hit_${weaponId}`, sourceInstanceId: weaponId, sourceTemplateId: 'infusion_boon', triggerKey: 'on_champion_hit' } }),
            ];
        },
    },
    /** Holder for Spirit Blade: Infusion's until-EOT grant on a Sword weapon: +3 POWER
     *  (folded via effectiveWeaponPower's calculatePower fold) and "On Champion Hit:
     *  Draw a card." Never field-placed (the blademaster_boon pattern). */
    infusion_boon: {
        id: 'infusion_boon',
        name: 'Infusion Boon',
        type: 'ability',
        modifiers: {
            temp_power_3: { calculatePower: (base: number) => base + 3, untilEndOfTurn: true },
        },
        triggers: {
            on_champion_hit: {
                on: 'DAMAGE_DEALT',
                untilEndOfTurn: true,
                // `self` is the weapon (the anchor). Draw when the controller's champion
                // is the source of the combat damage.
                handle: (state, self, action) => {
                    const owner = controllerOf(state, self);
                    if (!owner) return [];
                    const champ = championOf(state, owner);
                    if (!champ || action.payload?.sourceId !== champ.id) return [];
                    return [{ type: 'DRAW_CARD', payload: { playerId: owner } }];
                },
            },
        },
    },
    spirits_blessing: {
        id: 'spirits_blessing',
        name: "Spirit's Blessing",
        type: 'action',
        element: 'CRUX',
        classes: ['MAGE'],
        subtypes: ['SPELL'],
        reserveCost: 1,
        speed: 'fast',
        // "As an additional cost, return a regalia you control to its owner's material
        // deck. Wake up your champion. Draw a card."
        additionalCost: (state, _self, actor, cost) => {
            const regId = (cost as { returnRegalia?: string } | undefined)?.returnRegalia;
            const loc = regId ? findEntity(state, regId) : undefined;
            if (!regId || !loc || loc.fieldName !== 'field' || loc.playerId !== actor || getCardBehavior(getGrandArchiveDsl(), loc.entity as GACardInstance).type !== 'regalia')
                return { error: "Spirit's Blessing requires returning a regalia you control to your material deck." };
            return { pay: [moveEntity({ entityId: regId, toField: 'material_deck', toPlayerId: (loc.entity as GACardInstance).owner ?? actor })] };
        },
        resolveEffect: (state, _self, controllerId) => {
            const actions: GameAction[] = [];
            const champ = championOf(state, controllerId);
            if (champ?.counters?.rested) actions.push(modifyEntityCounter({ entityId: champ.id, counterKey: 'rested', operation: 'set', value: false }));
            actions.push({ type: 'DRAW_CARD', payload: { playerId: controllerId } });
            return actions;
        },
    },

    // ══ Rai — Material Deck (champions + regalia) ══════════════════════════════
    spirit_of_fire: {
        id: 'spirit_of_fire',
        name: 'Spirit of Fire',
        type: 'champion',
        element: 'FIRE',
        classes: ['SPIRIT'],
        lineage: 'spirit',
        life: 15,
        level: 0,
        memoryCost: 0,
    },
    rai_spellcrafter: {
        id: 'rai_spellcrafter',
        name: 'Rai, Spellcrafter',
        type: 'champion',
        element: 'NORM',
        classes: ['MAGE'],
        subtypes: ['HUMAN'],
        lineage: 'rai',
        life: 19,
        level: 1,
        memoryCost: 1,
        // "On Enter: Put two enlighten counters on Rai." A triggered ability keyed on
        // Rai entering the field (its materialize move); resolves on the Effects Stack.
        triggers: {
            on_enter: enterTrigger((_state, self) =>
                [modifyEntityCounter({ entityId: self.id, counterKey: 'enlighten', operation: 'add', value: 2 })]),
        },
    },
    rai_archmage: {
        id: 'rai_archmage',
        name: 'Rai, Archmage',
        type: 'champion',
        element: 'NORM',
        classes: ['MAGE'],
        subtypes: ['HUMAN'],
        lineage: 'rai',
        life: 22,
        level: 2,
        memoryCost: 2,
        // "Inherited Effect: Whenever you activate your first Mage action card each
        // turn, put an enlighten counter on your champion. (Your champion has this
        // ability as long as this card is part of its lineage.)" The `inherited` flag
        // keeps this trigger live while Archmage sits in the lineage zone (leveled
        // past) — see GA_INHERITED_FIELDS. Fires on the ordinal-1 Mage action.
        triggers: {
            inherited_mage: {
                on: 'MAGE_ACTION_ACTIVATED',
                inherited: true,
                handle: (state, self, action) => {
                    const owner = controllerOf(state, self);
                    if (!owner) return [];
                    if (action.payload?.player !== owner) return [];
                    if (action.payload?.ordinal !== 1) return []; // only the FIRST each turn
                    const champ = championOf(state, owner);
                    return champ ? [modifyEntityCounter({ entityId: champ.id, counterKey: 'enlighten', operation: 'add', value: 1 })] : [];
                },
            },
        },
    },
    rai_storm_seer: {
        id: 'rai_storm_seer',
        name: 'Rai, Storm Seer',
        type: 'champion',
        element: 'ARCANE',
        classes: ['MAGE'],
        subtypes: ['HUMAN'],
        lineage: 'rai',
        life: 25,
        level: 3,
        memoryCost: 3,
        // "Rai gets +1 level for each arcane element Mage Spell card in your
        // banishment." — a self-aura folded into the champion's level.
        modifiers: {
            banishment_level: {
                matchTarget: (state, source, target) => source.id === target.id, // buffs himself (the champion)
                calculateLevel: (base: number, state: GAState, champ: GACardInstance) => base + stormSeerLevelBonus(state, champ),
            },
        },
    },
    crystal_of_empowerment: {
        id: 'crystal_of_empowerment',
        name: 'Crystal of Empowerment',
        type: 'regalia',
        element: 'NORM',
        classes: ['MAGE'],
        subtypes: ['CRYSTAL'],
        memoryCost: 0,
        // "Banish Crystal of Empowerment: Your champion gets +2 level until end of
        // turn." — a temp level modifier anchored to the champion (survives the
        // crystal's banish; swept in the End phase), mirroring Arcane Sight.
        modifiers: {
            temp_level: {
                calculateLevel: (base: number) => base + 2,
                untilEndOfTurn: true,
            },
        },
        activated: {
            banishSelf: true,
            effect: (state, self, actor) => {
                const champ = championOf(state, actor);
                if (!champ) return [];
                return [addModifier({ modifier: {
                    instanceId: `temp_level_${self.id}`,
                    sourceInstanceId: self.id,
                    sourceTemplateId: 'crystal_of_empowerment',
                    modifierKey: 'temp_level',
                    layer: 0,
                    targetId: champ.id,
                } })];
            },
        },
    },
    endura_scepter_of_ignition: {
        id: 'endura_scepter_of_ignition',
        name: 'Endura, Scepter of Ignition',
        type: 'regalia',
        element: 'NORM',
        classes: ['MAGE'],
        subtypes: ['SCEPTER'],
        memoryCost: 0,
        // "REST, Remove an enlighten counter from your champion: Deal 1 damage to
        // target unit. Activate only at slow speed."
        activated: {
            speed: 'slow',
            rest: true,
            enlightenCost: 1,
            targets: (state, target) => targetUnit(state, target) ? true : 'Endura must target a unit.',
            effect: (state, self, _actor, target) =>
                targetUnit(state, target) ? [{ type: 'DAMAGE_TARGET', payload: { targetId: target as string, amount: 1, sourceId: self.id } }] : [],
        },
    },
    mana_limiter: {
        id: 'mana_limiter',
        name: 'Mana Limiter',
        type: 'regalia',
        element: 'NORM',
        classes: ['MAGE'],
        subtypes: ['BAUBLE'],
        memoryCost: 0,
        // "You can't remove enlighten counters from your champion to pay for costs."
        // A static restriction on its controller (see controlsEnlightenBlocker), gating
        // the enlighten-cost ability paths.
        blocksEnlightenPayment: true,
        // "Banish Mana Limiter: Draw a card. Activate this ability only if your
        // champion has six or more enlighten counters on them." (A banish-cost draw —
        // paying its OWN cost is a banish, not an enlighten removal, so it's legal.)
        activated: {
            banishSelf: true,
            condition: (state, _self, actor) => {
                const enl = (championOf(state, actor)?.counters?.enlighten as number | undefined) ?? 0;
                return enl >= 6 ? true : 'Your champion needs six or more enlighten counters.';
            },
            effect: (_state, _self, actor) => [{ type: 'DRAW_CARD', payload: { playerId: actor } }],
        },
    },
    tome_of_knowledge: {
        id: 'tome_of_knowledge',
        name: 'Tome of Knowledge',
        type: 'regalia',
        element: 'NORM',
        classes: ['MAGE'],
        subtypes: ['BOOK'],
        memoryCost: 1,
        // "[Class Bonus] Your champion gets +1 level." — a static aura on the
        // controller's champion, applied only while that champion is a MAGE.
        modifiers: {
            champion_level: {
                matchTarget: (state, source, target) => {
                    const pid = findEntity(state, source.id)?.playerId;
                    if (!pid) return false;
                    const champ = championOf(state, pid);
                    return champ !== undefined && champ.id === target.id;
                },
                calculateLevel: (base: number, _state: unknown, champ: { entityId: string }) =>
                    entityHasClass(champ, 'MAGE') ? base + 1 : base,
            },
        },
        // "Banish Tome of Knowledge: Draw a card."
        activated: {
            banishSelf: true,
            effect: (_state, _self, actor) => [{ type: 'DRAW_CARD', payload: { playerId: actor } }],
        },
    },
    water_resonance_bauble: {
        id: 'water_resonance_bauble',
        name: 'Water Resonance Bauble',
        type: 'regalia',
        element: 'NORM',
        classes: ['MAGE'],
        subtypes: ['BAUBLE'],
        memoryCost: 0,
        // "Banish Water Resonance Bauble: Draw a card. Activate only if an opponent
        // controls a water element champion."
        activated: {
            banishSelf: true,
            condition: (state, _self, actor) =>
                opponentControlsElementChampion(state, actor, 'WATER') ? true : 'Activate only if an opponent controls a water element champion.',
            effect: (_state, _self, actor) => [{ type: 'DRAW_CARD', payload: { playerId: actor } }],
        },
    },
    arcanists_prism: {
        id: 'arcanists_prism',
        name: "Arcanist's Prism",
        type: 'regalia',
        element: 'ARCANE',
        classes: ['MAGE'],
        subtypes: ['ARTIFACT'],
        memoryCost: 1,
        // "At the beginning of your recollection phase, put all cards from your
        // memory on the bottom of your deck in any order, then draw that many cards."
        // Fires on PHASE_ENTERED(recollection) and resolves BEFORE the mandatory
        // return-memory-to-hand (deferred in onStateSettled), so it recycles the
        // memory zone into fresh draws — leaving nothing for recollection to return.
        triggers: {
            at_recollection: {
                on: 'PHASE_ENTERED',
                handle: (state, self, action) => {
                    const owner = controllerOf(state, self);
                    if (!owner) return [];
                    if (action.payload?.phase !== 'recollection') return [];
                    if (action.payload?.player !== owner) return []; // "your" recollection phase
                    return [{ type: 'PRISM_RECYCLE', playerId: owner, payload: { regaliaId: self.id } }];
                },
            },
        },
        choices: {
            /** Arrange the memory cards top-to-bottom on the bottom of your deck, then
             *  draw that many. `order` must be a permutation of the memory cards named at
             *  post time — identity is always legal (Totality Law). Cards banished from
             *  memory since the post are dropped (append is a no-op for a missing id, and
             *  the draw count still matches the cards actually recycled). */
            order: {
                name: "Arcanist's Prism — order your memory cards on the bottom of your deck",
                // ENUMERATE (2026-07-04): every permutation while small (n ≤ 4,
                // ≤ 24 answers); identity only beyond that (always legal —
                // Totality Law) with the client's drag-arrange UI composing
                // the rest.
                enumerateAnswers: (_state, choice) => {
                    const cards = JSON.parse(choice.counters!.cards as string) as string[];
                    if (cards.length > 4) return [{ order: cards }];
                    const perms: string[][] = [];
                    const walk = (rest: string[], acc: string[]): void => {
                        if (rest.length === 0) { perms.push(acc); return; }
                        rest.forEach((id, i) => walk([...rest.slice(0, i), ...rest.slice(i + 1)], [...acc, id]));
                    };
                    walk(cards, []);
                    return perms.map(order => ({ order }));
                },
                validateAnswer: (_state, choice, answer) => {
                    const cards = JSON.parse(choice.counters!.cards as string) as string[];
                    const order = (answer as { order?: unknown } | undefined)?.order;
                    if (!Array.isArray(order)) return 'Answer must be { order: string[] }.';
                    if (order.length !== cards.length || new Set(order).size !== order.length) {
                        return `Order must be a permutation of all ${cards.length} memory card(s).`;
                    }
                    const inMemory = new Set(cards);
                    for (const id of order) if (!inMemory.has(id)) return `'${id}' was not among your memory cards.`;
                    return true;
                },
                resolveChoice: (state, _choice, answer, chooserId) => {
                    const order = (answer as { order: string[] }).order;
                    const actions: GameAction[] = [];
                    // Bottom-deck in the chosen order (append = bottom, top-to-bottom)…
                    let recycled = 0;
                    for (const id of order) {
                        if (!findEntity(state, id)) continue; // banished from memory since the post
                        actions.push(moveEntity({ entityId: id, toField: 'main_deck', toPlayerId: chooserId }));
                        recycled++;
                    }
                    // …then draw that many (a continuation chain — see DRAW_CARD).
                    if (recycled > 0) actions.push({ type: 'DRAW_CARD', payload: { playerId: chooserId, count: recycled } });
                    return actions;
                },
            },
        },
    },

    // ══ Rai — Main Deck (allies / actions) ═════════════════════════════════════
    barrier_servant: {
        id: 'barrier_servant',
        name: 'Barrier Servant',
        type: 'ally',
        element: 'NORM',
        classes: ['CLERIC', 'MAGE'],
        subtypes: ['HUMAN'],
        reserveCost: 3,
        power: 2,
        life: 2,
        // "Intercept." + "Remove two enlighten counters from your champion: The next
        // time damage would be dealt to Barrier Servant this turn, prevent it." An
        // ally-activated ability (reuses ACTIVATE_REGALIA — it gates on a field card
        // with an `activated`, not the regalia type). entity_seq makes repeat
        // activations mint distinct shields.
        intercept: true,
        prevention: { filter: 'any', untilEndOfTurn: true },
        activated: {
            enlightenCost: 2,
            effect: (state, self) => grantPreventInstance(self.id, 'barrier_servant', `${self.id}_${state.counters.entity_seq}`),
        },
    },
    careful_study: {
        id: 'careful_study',
        name: 'Careful Study',
        type: 'action',
        element: 'NORM',
        classes: ['MAGE'],
        subtypes: ['SKILL'],
        reserveCost: 8,
        speed: 'slow',
        // "Put five enlighten counters on your champion." (Efficiency cost reduction
        // folds in Wave 4.)
        resolveEffect: (state, _instance, controllerId) => {
            const champ = championOf(state, controllerId);
            return champ ? [modifyEntityCounter({ entityId: champ.id, counterKey: 'enlighten', operation: 'add', value: 5 })] : [];
        },
    },
    idle_thoughts: {
        id: 'idle_thoughts',
        name: 'Idle Thoughts',
        type: 'action',
        element: 'NORM',
        classes: ['MAGE'],
        subtypes: ['SKILL'],
        reserveCost: 1,
        speed: 'slow',
        // "Look at the top four and put them back in any order." — glimpse-style
        // reorder (Wave 1d). Floating Memory is unconditional here (verified).
        floatingMemory: true,
        resolveEffect: (state, self, controllerId) =>
            glimpse(state, controllerId, 4, { allowBottom: false, uniq: self.id }),
    },
    library_witch: {
        id: 'library_witch',
        name: 'Library Witch',
        type: 'ally',
        element: 'NORM',
        classes: ['MAGE'],
        subtypes: ['HUMAN'],
        reserveCost: 2,
        power: 0,
        life: 1,
        intercept: true,
        // On Death: Draw a card. (Unconditional — fires look-back from the graveyard.)
        triggers: {
            on_death: {
                on: 'ALLY_DIED',
                looksBack: true,
                handle: (state, self, action) => {
                    if (action.payload?.entityId !== self.id) return [];
                    const controller = controllerOf(state, self);
                    return controller ? [{ type: 'DRAW_CARD', payload: { playerId: controller } }] : [];
                },
            },
        },
    },
    magus_disciple: {
        id: 'magus_disciple',
        name: 'Magus Disciple',
        type: 'ally',
        element: 'NORM',
        classes: ['CLERIC', 'MAGE'],
        subtypes: ['HUMAN'],
        reserveCost: 2,
        power: 1,
        life: 1,
        // "Your champion gets +1 level." — a continuous aura folded by calculateLevel,
        // targeting the controller's champion (tracks leveling; ends when this dies).
        modifiers: {
            champion_level: {
                matchTarget: (state, source, target) => {
                    const pid = findEntity(state, source.id)?.playerId;
                    if (!pid) return false;
                    const champ = championOf(state, pid);
                    return champ !== undefined && champ.id === target.id;
                },
                calculateLevel: (base: number) => base + 1,
            },
        },
        // [Class Bonus] On Death: Draw a card — only if the champion shares a class.
        triggers: {
            on_death: {
                on: 'ALLY_DIED',
                looksBack: true,
                handle: (state, self, action) => {
                    if (action.payload?.entityId !== self.id) return [];
                    const controller = controllerOf(state, self);
                    if (!controller) return [];
                    const card = getCardBehavior(getGrandArchiveDsl(), self);
                    if (!championClassMatches(state, controller, card)) return [];
                    return [{ type: 'DRAW_CARD', payload: { playerId: controller } }];
                },
            },
        },
    },
    peer_into_mana: {
        id: 'peer_into_mana',
        name: 'Peer into Mana',
        type: 'action',
        element: 'NORM',
        classes: ['MAGE'],
        subtypes: ['SKILL'],
        reserveCost: 4,
        speed: 'slow',
        // "Put 2+LV enlighten counters on your champion." (LV = your champion's level.)
        resolveEffect: (state, _instance, controllerId) => {
            const champ = championOf(state, controllerId);
            if (!champ) return [];
            const amount = 2 + championLevel(state, controllerId);
            return [modifyEntityCounter({ entityId: champ.id, counterKey: 'enlighten', operation: 'add', value: amount })];
        },
    },
    scry_the_skies: {
        id: 'scry_the_skies',
        name: 'Scry the Skies',
        type: 'action',
        element: 'NORM',
        classes: ['MAGE'],
        subtypes: ['SKILL'],
        reserveCost: 1,
        speed: 'slow',
        // "Glimpse LV. Draw a card into your memory." — look at LV cards (top or
        // bottom, any order), then the draw goes to memory, not hand.
        resolveEffect: (state, self, controllerId) =>
            glimpse(state, controllerId, championLevel(state, controllerId), { allowBottom: true, drawToMemory: true, uniq: self.id }),
    },
    blitz_mage: {
        id: 'blitz_mage',
        name: 'Blitz Mage',
        type: 'ally',
        element: 'FIRE',
        classes: ['MAGE'],
        subtypes: ['HUMAN'],
        reserveCost: 3,
        power: 3,
        life: 1,
    },
    creative_shock: {
        id: 'creative_shock',
        name: 'Creative Shock',
        type: 'action',
        element: 'FIRE',
        classes: ['MAGE'],
        subtypes: ['SPELL'],
        reserveCost: 3,
        speed: 'fast',
        // "Draw two cards, then discard a card. [Class Bonus] If a fire element card was
        // discarded, you may choose a unit and deal 2 damage to it." Draw first, then a
        // CREATIVE_SHOCK_DISCARD step posts the discard choice (so it sees the draws);
        // the fire-discard damage is a follow-on optional choice gated on the bonus.
        resolveEffect: (state, self, controllerId) => {
            const classBonus = championClassMatches(state, controllerId, getCardBehavior(getGrandArchiveDsl(), self));
            return [
                { type: 'DRAW_CARD', payload: { playerId: controllerId, count: 2 } },
                { type: 'CREATIVE_SHOCK_DISCARD', playerId: controllerId, payload: { sourceId: self.id, classBonus } },
            ];
        },
        choices: {
            /** Discard a card from hand. If the [Class Bonus] applies and the discarded
             *  card was fire element, chains into the optional damage choice. */
            discard: {
                name: 'Discard a card',
                validateAnswer: (state, _choice, answer, chooserId) => {
                    const cardId = (answer as { cardId?: unknown } | undefined)?.cardId;
                    if (typeof cardId !== 'string' || !(state.fields.hand[chooserId] ?? []).some(c => c.id === cardId)) return 'Choose a card in your hand to discard.';
                    return true;
                },
                resolveChoice: (state, choice, answer, chooserId) => {
                    const cardId = (answer as { cardId: string }).cardId;
                    const discarded = (state.fields.hand[chooserId] ?? []).find(c => c.id === cardId);
                    if (!discarded) return [];
                    const actions: GameAction[] = [moveEntity({ entityId: cardId, toField: 'graveyard', toPlayerId: chooserId })];
                    const isFire = getCardBehavior(getGrandArchiveDsl(), discarded).element === 'FIRE';
                    if (choice.counters!.classBonus === true && isFire)
                        actions.push(...postChoice(getGrandArchiveDsl(), state, choiceTemplateId('creative_shock', 'damage'), chooserId, { sourceId: choice.counters!.sourceId as string }, choice.counters!.sourceId as string));
                    return actions;
                },
            },
            /** The [Class Bonus] fire-discard payoff: you MAY deal 2 to a unit. */
            damage: {
                name: 'Deal 2 damage to a unit?',
                validateAnswer: (state, _choice, answer) => {
                    const t = (answer as { target?: unknown } | undefined)?.target;
                    if (t === undefined || t === null) return true; // "may" — decline
                    return targetUnit(state, t) ? true : 'Choose a unit on the field.';
                },
                resolveChoice: (state, choice, answer) => {
                    const t = (answer as { target?: string } | undefined)?.target;
                    if (!t || !targetUnit(state, t)) return [];
                    return [{ type: 'DAMAGE_TARGET', payload: { targetId: t, amount: 2, sourceId: choice.counters!.sourceId as string } }];
                },
            },
        },
    },
    cremation_ritual: {
        id: 'cremation_ritual',
        name: 'Cremation Ritual',
        type: 'action',
        element: 'FIRE',
        classes: ['MAGE'],
        subtypes: ['SPELL'],
        reserveCost: 3,
        speed: 'slow',
        // "As an additional cost to activate this card, sacrifice an ally. Draw two
        // cards." Sacrifice = the ally dies (ALLY_DIED fires its On-Death + graveyard);
        // the chosen ally rides payload.cost.sacrifice, gating legality at activation.
        additionalCost: (state, _self, actor, cost) => {
            const allyId = (cost as { sacrifice?: string } | undefined)?.sacrifice;
            const loc = allyId ? findEntity(state, allyId) : undefined;
            if (!allyId || !loc || loc.fieldName !== 'field' || loc.playerId !== actor || getCardBehavior(getGrandArchiveDsl(), loc.entity as GACardInstance).type !== 'ally')
                return { error: 'Cremation Ritual requires sacrificing an ally you control.' };
            return { pay: [{ type: 'ALLY_DIED', payload: { entityId: allyId, playerId: actor } }] };
        },
        resolveEffect: (_state, _self, controllerId) => [{ type: 'DRAW_CARD', payload: { playerId: controllerId, count: 2 } }],
    },
    disintegrate: {
        id: 'disintegrate',
        name: 'Disintegrate',
        type: 'action',
        element: 'FIRE',
        classes: ['MAGE'],
        subtypes: ['SPELL'],
        reserveCost: 8,
        speed: 'slow',
        classBonus: { efficiency: true },
        // "Destroy target ally or regalia." A destroy is damage-independent: an ally
        // is sent off via ALLY_DIED (so its On-Death fires + it hits the graveyard), a
        // regalia via a direct graveyard move; either way its registered effects go
        // dangling and are swept in settle.
        validateTargets: (state, target) => {
            const loc = findEntity(state, target as string);
            const t = loc && loc.fieldName === 'field' ? getCardBehavior(getGrandArchiveDsl(), loc.entity as GACardInstance).type : undefined;
            return t === 'ally' || t === 'regalia' ? true : 'Disintegrate must target an ally or regalia.';
        },
        resolveEffect: (state, _self, _controllerId, target) => {
            const loc = findEntity(state, target as string);
            if (!loc || loc.fieldName !== 'field') return []; // fizzle: left play since activation
            const t = getCardBehavior(getGrandArchiveDsl(), loc.entity as GACardInstance).type;
            if (t === 'ally') return [{ type: 'ALLY_DIED', payload: { entityId: target as string, playerId: loc.playerId } }];
            if (t === 'regalia') return [moveEntity({ entityId: target as string, toField: 'graveyard', toPlayerId: loc.playerId! })];
            return [];
        },
    },
    fireball: {
        id: 'fireball',
        name: 'Fireball',
        type: 'action',
        element: 'FIRE',
        classes: ['MAGE'],
        subtypes: ['SPELL'],
        reserveCost: 4,
        speed: 'fast',
        // [Class Bonus] costs 2 less. Deal 1+LV damage to target unit.
        classBonus: { costReduction: 2 },
        validateTargets: (state, target) => targetUnit(state, target) ? true : 'Fireball must target a unit.',
        resolveEffect: (state, self, controllerId, target) => {
            if (!targetUnit(state, target)) return []; // fizzle: target left play since activation
            return [{ type: 'DAMAGE_TARGET', payload: { targetId: target as string, amount: 1 + championLevel(state, controllerId), sourceId: self.id } }];
        },
    },
    flame_rune_swordsman: {
        id: 'flame_rune_swordsman',
        name: 'Flame-Rune Swordsman',
        type: 'ally',
        element: 'FIRE',
        classes: ['MAGE', 'WARRIOR'],
        subtypes: ['HUMAN'],
        reserveCost: 3,
        power: 2,
        life: 2,
        // [Class Bonus] Floating Memory — a vanilla dual-class body otherwise.
        classBonus: { floatingMemory: true },
    },
    focused_flames: {
        id: 'focused_flames',
        name: 'Focused Flames',
        type: 'action',
        element: 'FIRE',
        classes: ['MAGE'],
        subtypes: ['SPELL'],
        reserveCost: 2,
        speed: 'slow',
        // [Class Bonus] costs 1 less. Deal 4 damage to target ally (not a champion).
        classBonus: { costReduction: 1 },
        validateTargets: (state, target) => targetAlly(state, target) ? true : 'Focused Flames must target an ally.',
        resolveEffect: (state, self, _controllerId, target) => {
            if (!targetAlly(state, target)) return []; // fizzle: ally left play since activation
            return [{ type: 'DAMAGE_TARGET', payload: { targetId: target as string, amount: 4, sourceId: self.id } }];
        },
    },
    ignite_the_soul: {
        id: 'ignite_the_soul',
        name: 'Ignite the Soul',
        type: 'action',
        element: 'FIRE',
        classes: ['MAGE'],
        subtypes: ['SPELL'],
        reserveCost: 1,
        speed: 'fast',
        // Deal 1 damage to target unit. [Class Bonus] Floating Memory.
        classBonus: { floatingMemory: true },
        validateTargets: (state, target) => targetUnit(state, target) ? true : 'Ignite the Soul must target a unit.',
        resolveEffect: (state, self, _controllerId, target) => {
            if (!targetUnit(state, target)) return []; // fizzle: target left play since activation
            return [{ type: 'DAMAGE_TARGET', payload: { targetId: target as string, amount: 1, sourceId: self.id } }];
        },
    },
    impassioned_tutor: {
        id: 'impassioned_tutor',
        name: 'Impassioned Tutor',
        type: 'ally',
        element: 'FIRE',
        classes: ['MAGE'],
        subtypes: ['HUMAN'],
        reserveCost: 2,
        power: 1,
        life: 3,
        // "On Attack: Your champion gets +1 level until end of turn." Fires when THIS
        // ally is declared as the attacker; mints a temp_level modifier on the
        // champion. The modifier LOGIC can't live on this def — Impassioned Tutor is a
        // field ally, so registerEntityEffects would auto-register it as an inert
        // self-aura; it lives on the impassioned_focus holder (the blademaster_boon
        // pattern).
        triggers: {
            on_attack: {
                on: 'ATTACK_DECLARED',
                handle: (state, self, action, index) => {
                    if (action.payload?.attacker !== self.id) return [];
                    const owner = controllerOf(state, self);
                    if (!owner) return [];
                    const champ = championOf(state, owner);
                    if (!champ) return [];
                    return [addModifier({ modifier: {
                        instanceId: `impassioned_${self.id}_${index}`,
                        sourceInstanceId: self.id,
                        sourceTemplateId: 'impassioned_focus',
                        modifierKey: 'temp_level',
                        targetId: champ.id,
                        layer: 0,
                    } })];
                },
            },
        },
    },
    /** Holder for Impassioned Tutor's granted "champion +1 level until end of turn"
     *  (see impassioned_tutor). Never field-placed, so its modifier logic isn't
     *  auto-registered — the blademaster_boon pattern. */
    impassioned_focus: {
        id: 'impassioned_focus',
        name: 'Impassioned Focus',
        type: 'ability',
        modifiers: {
            temp_level: { calculateLevel: (base: number) => base + 1, untilEndOfTurn: true },
        },
    },
    purge_in_flames: {
        id: 'purge_in_flames',
        name: 'Purge in Flames',
        type: 'action',
        element: 'FIRE',
        classes: ['MAGE'],
        subtypes: ['SPELL'],
        reserveCost: 8,
        speed: 'slow',
        efficiency: true,
        // "Deal 2 damage to all units except your champion. [Class Bonus] Deal 3
        // instead." Units = allies + champions (regalia aren't units); every one on
        // the field is hit except the caster's own champion. One simultaneous batch.
        resolveEffect: (state, self, controllerId) => {
            const amount = championClassMatches(state, controllerId, getCardBehavior(getGrandArchiveDsl(), self)) ? 3 : 2;
            const myChampId = championOf(state, controllerId)?.id;
            const actions: GameAction[] = [];
            for (const pid of state.players) {
                for (const u of state.fields.field[pid] ?? []) {
                    const t = getCardBehavior(getGrandArchiveDsl(), u).type;
                    if ((t === 'ally' || t === 'champion') && u.id !== myChampId) {
                        actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: u.id, amount, sourceId: self.id } });
                    }
                }
            }
            return actions;
        },
    },
    anger_the_skies: {
        id: 'anger_the_skies',
        name: 'Anger the Skies',
        type: 'action',
        element: 'ARCANE',
        classes: ['MAGE'],
        subtypes: ['SPELL'],
        reserveCost: 3,
        speed: 'slow',
        // "Deal 3 damage to all allies. [Class Bonus] Deal 4 instead." Hits every ally
        // on the field (both players), never champions — one simultaneous damage batch.
        resolveEffect: (state, self, controllerId) => {
            const amount = championClassMatches(state, controllerId, getCardBehavior(getGrandArchiveDsl(), self)) ? 4 : 3;
            const actions: GameAction[] = [];
            for (const pid of state.players) {
                for (const u of state.fields.field[pid] ?? []) {
                    if (getCardBehavior(getGrandArchiveDsl(), u).type === 'ally') {
                        actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: u.id, amount, sourceId: self.id } });
                    }
                }
            }
            return actions;
        },
    },
    arcane_blast: {
        id: 'arcane_blast',
        name: 'Arcane Blast',
        type: 'action',
        element: 'ARCANE',
        classes: ['MAGE'],
        subtypes: ['SPELL'],
        reserveCost: 11,
        speed: 'slow',
        efficiency: true,
        // "Deal 11 damage to target champion."
        validateTargets: (state, target) => {
            const loc = findEntity(state, target as string);
            return loc?.fieldName === 'field' && getCardBehavior(getGrandArchiveDsl(), loc.entity as GACardInstance).type === 'champion'
                ? true : 'Arcane Blast must target a champion.';
        },
        resolveEffect: (state, self, _controllerId, target) => {
            const loc = findEntity(state, target as string);
            if (!loc || loc.fieldName !== 'field' || getCardBehavior(getGrandArchiveDsl(), loc.entity as GACardInstance).type !== 'champion') return [];
            return [{ type: 'DAMAGE_TARGET', payload: { targetId: target as string, amount: 11, sourceId: self.id } }];
        },
    },
    arcane_disposition: {
        id: 'arcane_disposition',
        name: 'Arcane Disposition',
        type: 'action',
        element: 'ARCANE',
        classes: ['MAGE'],
        subtypes: ['SPELL'],
        reserveCost: 3,
        speed: 'slow',
        // "Draw two cards. At the beginning of the next end phase, discard your hand.
        // [Class Bonus] Draw a card." The delayed discard is a self-removing one-shot
        // trigger (NO effect params — per the plan's params DECISION): it's anchored to
        // your champion with a deterministic per-controller id and re-add-guarded (a
        // second copy this turn is idempotent — you only discard once), fires on the
        // next PHASE_ENTERED{end}, discards your hand, then removes itself.
        resolveEffect: (state, self, controllerId) => {
            const count = championClassMatches(state, controllerId, getCardBehavior(getGrandArchiveDsl(), self)) ? 3 : 2;
            const actions: GameAction[] = [{ type: 'DRAW_CARD', payload: { playerId: controllerId, count } }];
            const champ = championOf(state, controllerId);
            const delayId = `arcane_disp_${controllerId}`;
            if (champ && !(state.effects ?? []).some(e => e.instanceId === delayId)) {
                actions.push(addTrigger({ trigger: { instanceId: delayId, sourceInstanceId: champ.id, sourceTemplateId: 'arcane_disposition_delay', triggerKey: 'discard_hand' } }));
            }
            return actions;
        },
    },
    /** The delayed one-shot for Arcane Disposition: "at the beginning of the next end
     *  phase, discard your hand." Anchored to the champion; fires on PHASE_ENTERED{end}
     *  and removes itself (its id is `arcane_disp_<owner>`, reconstructable here). */
    arcane_disposition_delay: {
        id: 'arcane_disposition_delay',
        name: 'Arcane Disposition (delayed)',
        type: 'ability',
        triggers: {
            discard_hand: {
                on: 'PHASE_ENTERED',
                handle: (state, self, action) => {
                    if (action.payload?.phase !== 'end') return [];
                    const owner = controllerOf(state, self);
                    if (!owner || action.payload?.player !== owner) return [];
                    const actions: GameAction[] = (state.fields.hand[owner] ?? []).map(c => moveEntity({ entityId: c.id, toField: 'graveyard', toPlayerId: owner }));
                    actions.push(removeEffect({ instanceId: `arcane_disp_${owner}` })); // one-shot
                    return actions;
                },
            },
        },
    },
    arcane_sight: {
        id: 'arcane_sight',
        name: 'Arcane Sight',
        type: 'action',
        element: 'ARCANE',
        classes: ['MAGE'],
        subtypes: ['SPELL'],
        reserveCost: 0,
        speed: 'fast',
        // "+1 level until end of turn" — a temporary calculateLevel modifier on the
        // champion (swept in the End phase), folded like Magus Disciple's static one.
        modifiers: {
            temp_level: {
                calculateLevel: (base: number) => base + 1,
                untilEndOfTurn: true,
            },
        },
        // "Your champion gets +1 level until end of turn. Draw a card."
        resolveEffect: (state, instance, controllerId) => {
            const actions: GameAction[] = [{ type: 'DRAW_CARD', payload: { playerId: controllerId } }];
            const champ = championOf(state, controllerId);
            if (champ) {
                actions.push(addModifier({ modifier: {
                    instanceId: `temp_level_${instance.id}`,
                    sourceInstanceId: instance.id,
                    sourceTemplateId: 'arcane_sight',
                    modifierKey: 'temp_level',
                    layer: 0,
                    targetId: champ.id,
                } }));
            }
            return actions;
        },
    },
    power_overwhelming: {
        id: 'power_overwhelming',
        name: 'Power Overwhelming',
        type: 'action',
        element: 'ARCANE',
        classes: ['MAGE'],
        subtypes: ['SPELL'],
        reserveCost: 0,
        speed: 'fast',
        // "Remove any amount of enlighten counters from your champion. Your champion
        // gets +1 level for each counter removed this way until end of turn." The +N is
        // expressed by N stacked +1 temp_level modifiers (the proliferation idiom — no
        // params). An ACTION, so the modifier isn't auto-registered. Removing enlighten
        // as an EFFECT isn't a cost, so Mana Limiter doesn't gate it.
        modifiers: {
            temp_level: { calculateLevel: (base: number) => base + 1, untilEndOfTurn: true },
        },
        resolveEffect: (state, self, controllerId) => {
            const champ = championOf(state, controllerId);
            const enl = (champ?.counters?.enlighten as number | undefined) ?? 0;
            if (!champ || enl === 0) return []; // nothing to remove
            return postChoice(getGrandArchiveDsl(), state, choiceTemplateId('power_overwhelming', 'remove'), controllerId, { sourceId: self.id, max: enl }, self.id);
        },
        choices: {
            /** Remove 0..max enlighten from your champion; it gains +1 level (until EOT)
             *  per counter removed, as N stacked temp_level modifiers hosted on this card
             *  (sourceTemplateId 'power_overwhelming'). */
            remove: {
                name: 'Remove how many enlighten counters (each grants +1 champion level EOT)?',
                validateAnswer: (state, choice, answer, chooserId) => {
                    const n = (answer as { amount?: unknown } | undefined)?.amount;
                    const max = choice.counters!.max as number;
                    if (!Number.isInteger(n) || (n as number) < 0 || (n as number) > max) return `Choose between 0 and ${max}.`;
                    const champ = championOf(state, chooserId);
                    if (!champ || (n as number) > ((champ.counters?.enlighten as number | undefined) ?? 0)) return 'Not enough enlighten.';
                    return true;
                },
                resolveChoice: (state, choice, answer, chooserId) => {
                    const n = (answer as { amount: number }).amount;
                    const champ = championOf(state, chooserId);
                    if (!champ || n <= 0) return [];
                    const actions: GameAction[] = [modifyEntityCounter({ entityId: champ.id, counterKey: 'enlighten', operation: 'add', value: -n })];
                    for (let i = 0; i < n; i++) actions.push(addModifier({ modifier: {
                        instanceId: `po_${choice.counters!.sourceId as string}_${i}`,
                        sourceInstanceId: champ.id,
                        sourceTemplateId: 'power_overwhelming',
                        modifierKey: 'temp_level',
                        targetId: champ.id,
                        layer: 0,
                    } }));
                    return actions;
                },
            },
        },
    },
    spellshield_arcane: {
        id: 'spellshield_arcane',
        name: 'Spellshield: Arcane',
        type: 'action',
        element: 'ARCANE',
        classes: ['MAGE'],
        subtypes: ['SPELL', 'REACTION'],
        reserveCost: 3,
        speed: 'fast',
        // "The next time damage would be dealt to your champion this turn, prevent
        // that damage. Put enlighten on your champion equal to the amount prevented."
        // (The [Class Bonus] cost reduction is a Wave 4 cost fold.)
        prevention: { filter: 'any', gainEnlighten: true, untilEndOfTurn: true },
        resolveEffect: (state, self, controllerId) => {
            const champ = championOf(state, controllerId);
            return champ ? grantPreventInstance(champ.id, 'spellshield_arcane', self.id) : [];
        },
    },
};

// Starter decklists moved to ./decks.ts (mirrors mtg/decks.ts, hearthstone/decks.ts).
// The index barrel re-exports them, so `LORRAINE_STARTER`/`RAI_STARTER` importers
// via grand-archive/index.js are unaffected.
