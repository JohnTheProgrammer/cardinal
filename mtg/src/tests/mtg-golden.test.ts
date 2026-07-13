import { Game, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { mtgDsl, hasKeyword, calculatePower, calculateToughness } from '../index.js';

// ─── Full-game simulation (deterministic golden) ─────────────────────────────
// A greedy deterministic driver plays the two REAL decklists (docs/blue-tempo,
// docs/red-aggro maindecks) against each other: plays a land, taps out, casts
// whatever it can, attacks with everything, chunk-blocks, and answers every
// pending choice by fixed policy. Because the engine is pure and seeded, the
// entire trajectory is deterministic — any unintended change to ANY mechanic
// (costs, choices, combat steps, triggers, SBAs) shifts the outcome and trips
// these values. If a rules change intentionally alters play, update the
// goldens in the same commit. (The HS golden's sibling.)

const BLUE_TEMPO = [
    ...Array(3).fill('faebloom_trick'), ...Array(2).fill('phantom_interference'), 'three_steps_ahead',
    ...Array(20).fill('island'), ...Array(2).fill('tempest_djinn'), ...Array(4).fill('opt'),
    ...Array(4).fill('haughty_djinn'), ...Array(4).fill('brineborn_cutthroat'), ...Array(4).fill('spectral_sailor'),
    ...Array(4).fill('sleight_of_hand'), ...Array(4).fill('faerie_mastermind'), ...Array(2).fill('unsummon'),
    ...Array(4).fill('spell_stutter'), ...Array(2).fill('shore_up'),
];
const RED_AGGRO = [
    ...Array(4).fill('heartfire_hero'), ...Array(4).fill('screaming_nemesis'), ...Array(4).fill('monstrous_rage'),
    ...Array(3).fill('witchstalker_frenzy'), ...Array(4).fill('rockface_village'), ...Array(4).fill('manifold_mouse'),
    ...Array(4).fill('emberheart_challenger'), ...Array(17).fill('mountain'), ...Array(4).fill('hired_claw'),
    ...Array(2).fill('lightning_strike'), ...Array(4).fill('monastery_swiftspear'), ...Array(2).fill('shock'),
    ...Array(4).fill('burst_lightning'),
];

function answerChoice(s: any): { playerId: string; payload: Record<string, unknown> } {
    const c0 = s.fields.pending_choices[0];
    if (c0.entityId === 'mulligan') {
        // Policy: always keep the opening hand.
        return { playerId: c0.counters.chooser, payload: { choiceId: c0.id, answer: { keep: true, bottom: [] } } };
    }
    const choice = s.fields.pending_choices[0]!;
    const chooser = choice.counters!.chooser as string;
    const tid = choice.entityId as string;
    const opp = s.players.find((p: string) => p !== chooser)!;
    if (tid === 'cleanup_discard') {
        const excess = choice.counters!.excess as number;
        return { playerId: chooser, payload: { answer: { discard: (s.fields.hand[chooser] || []).slice(0, excess).map((c: any) => c.id) } } };
    }
    if (tid === 'assign_combat_damage') {
        const step = (choice.counters!.step as 'first' | 'regular') ?? 'regular';
        const active = s.turnState.activePlayerId!;
        const defender = s.players.find((p: string) => p !== active)!;
        const dBoard = s.fields.battlefield[defender] || [];
        const assignments: Record<string, Record<string, number>> = {};
        for (const a of s.fields.battlefield[active] || []) {
            if (!a.counters?.attacking) continue;
            const blockers = dBoard.filter((b: any) => b.counters?.blocking === a.id);
            const trample = hasKeyword(s, a, 'trample');
            if (!(blockers.length >= 2 || (blockers.length >= 1 && trample))) continue;
            const fs = hasKeyword(s, a, 'firstStrike'), ds = hasKeyword(s, a, 'doubleStrike');
            if (!(step === 'first' ? (fs || ds) : (!fs || ds))) continue;
            let remaining = calculatePower(s, a);
            const div: Record<string, number> = {};
            for (const b of blockers) {
                const lethal = Math.max(0, calculateToughness(s, b) - ((b.counters?.damage as number) ?? 0));
                const give = Math.min(remaining, lethal);
                div[b.id] = give; remaining -= give;
            }
            if (remaining > 0) {
                if (trample) div[defender] = remaining;
                else div[blockers[blockers.length - 1]!.id] = (div[blockers[blockers.length - 1]!.id] ?? 0) + remaining;
            }
            assignments[a.id] = div;
        }
        return { playerId: chooser, payload: { answer: { assignments } } };
    }
    if (tid === 'pay_or_counter') return { playerId: chooser, payload: { answer: { pay: false } } };
    if (tid === 'opt_scry') return { playerId: chooser, payload: { answer: { toBottom: false } } };
    if (tid === 'sleight_of_hand_pick') return { playerId: chooser, payload: { answer: { toHand: choice.counters!.first } } };
    if (tid === 'three_steps_ahead_discard') return { playerId: chooser, payload: { answer: { discard: [(s.fields.hand[chooser] || [])[0]!.id] } } };
    if (tid === 'screaming_nemesis_reflect') return { playerId: chooser, payload: { answer: { target: opp } } };
    if (tid === 'order_triggers') {
        const groups = JSON.parse(choice.counters!.groups as string) as unknown[];
        return { playerId: chooser, payload: { answer: { order: groups.map((_, i) => i) } } };
    }
    if (tid === 'manifold_mouse_combat_mode') {
        const mouse = (s.fields.battlefield[chooser] || []).find((c: any) => (getCardBehavior(mtgDsl, c).subtypes ?? []).includes('Mouse'))!;
        return { playerId: chooser, payload: { answer: { mode: 'doubleStrike', target: mouse.id } } };
    }
    if (tid === 'declare_attackers') {
        // Attack with everything that legally can (into the face).
        const attackerIds = (s.fields.battlefield[chooser] || []).filter((c: any) =>
            getCardBehavior(mtgDsl, c).types.includes('creature') && !c.counters?.tapped
            && (!c.counters?.summoningSickness || hasKeyword(s, c, 'haste'))).map((c: any) => c.id);
        return { playerId: chooser, payload: { answer: { attackerIds } } };
    }
    if (tid === 'declare_blockers') {
        // One chump block onto the first attacker (respecting flying), else none.
        const active = s.turnState.activePlayerId!;
        const attacker = (s.fields.battlefield[active] || []).find((c: any) => c.counters?.attacking);
        const blocker = attacker && (s.fields.battlefield[chooser] || []).find((c: any) =>
            getCardBehavior(mtgDsl, c).types.includes('creature') && !c.counters?.tapped
            && (!hasKeyword(s, attacker, 'flying') || hasKeyword(s, c, 'flying')));
        return { playerId: chooser, payload: { answer: { blocks: (attacker && blocker) ? [{ blockerId: blocker.id, attackerId: attacker.id }] : [] } } };
    }
    throw new Error(`sim: unhandled choice '${tid}'`);
}

function castPayload(s: any, pid: string, card: any): Record<string, unknown> | null {
    const opp = s.players.find((p: string) => p !== pid)!;
    const enemyCreature = (s.fields.battlefield[opp] || []).find((c: any) => getCardBehavior(mtgDsl, c).types.includes('creature'));
    const ownCreature = (s.fields.battlefield[pid] || []).find((c: any) => getCardBehavior(mtgDsl, c).types.includes('creature'));
    switch (card.entityId) {
        case 'shock': case 'lightning_strike': case 'burst_lightning':
            return { targets: [opp] };
        case 'obliterating_bolt': // true text: creature or planeswalker only
            return enemyCreature ? { targets: [enemyCreature.id] } : null;
        case 'witchstalker_frenzy': case 'unsummon':
            return enemyCreature ? { targets: [enemyCreature.id] } : null;
        case 'monstrous_rage': case 'shore_up':
            return ownCreature ? { targets: [ownCreature.id] } : null;
        case 'faebloom_trick': return { targets: [] };
        case 'phantom_interference': return { targets: [], options: ['spirit'] };
        case 'three_steps_ahead': return { targets: [], options: ['draw'] };
        case 'spell_stutter': return null;
        default: return {};
    }
}

export function simulateMtg(seed: string) {
    const g = new Game(mtgDsl as any, seed, 2, { player_1: { decks: { main: [...BLUE_TEMPO] } }, player_2: { decks: { main: [...RED_AGGRO] } } });
    let deltaCount = g.initialDelta.length;
    let steps = 0;
    while (!(g.state as any).counters.game_over) {
        if (++steps > 30000) throw new Error('sim did not terminate');
        const s = g.state as any;
        if (s.fields.pending_choices.length > 0) {
            const a = answerChoice(s);
            const r = g.dispatch({ type: 'SUBMIT_CHOICE', playerId: a.playerId, payload: a.payload });
            if (r.error) throw new Error(`choice(${s.fields.pending_choices[0].entityId}): ${r.error}`);
            deltaCount += r.delta.length;
            continue;
        }
        const pid = s.counters.priority!;
        const own = s.turnState.activePlayerId === pid;
        const main = s.turnState.phaseId === 'main1' || s.turnState.phaseId === 'main2';
        const attempt = (type: string, payload?: Record<string, unknown>): boolean => {
            const r = g.dispatch({ type, playerId: pid, ...(payload ? { payload } : {}) });
            if (!r.error) deltaCount += r.delta.length;
            return !r.error;
        };
        if (own && main && s.fields.stack.length === 0) {
            const land = (s.fields.hand[pid] || []).find((c: any) => getCardBehavior(mtgDsl, c).types.includes('land'));
            if (land && (s.counters.lands_played_this_turn[pid] ?? 0) === 0 && attempt('PLAY_LAND', { cardId: land.id })) continue;
            const untapped = (s.fields.battlefield[pid] || []).find((c: any) => {
                const b = getCardBehavior(mtgDsl, c);
                return (b.producesMana || b.manaAbilities) && !c.counters?.tapped;
            });
            if (untapped) {
                const key = untapped.entityId === 'rockface_village' ? { abilityKey: 'colorless' } : {};
                if (attempt('ACTIVATE_MANA_ABILITY', { cardId: untapped.id, ...key })) continue;
            }
            let cast = false;
            for (const card of s.fields.hand[pid] || []) {
                if (!getCardBehavior(mtgDsl, card).validateCast) continue;
                const payload = castPayload(s, pid, card);
                if (payload === null) continue;
                if (attempt('CAST_SPELL', { cardId: card.id, ...payload })) { cast = true; break; }
            }
            if (cast) continue;
        }
        // Declaring attackers/blockers is a turn-based action posted as a
        // pending choice at each combat step's onEnter (answered above) — not a
        // priority action, so there is nothing to do here but pass.
        if (!attempt('EXCHANGE_PRIORITY')) throw new Error(`sim stuck at ${s.turnState.phaseId} priority=${pid}`);
    }
    const st = g.state as any;
    return { winner: st.counters.winner, turns: st.turnState.turnNumber,
        health: { p1: st.counters.health.player_1, p2: st.counters.health.player_2 },
        decked: { p1: st.counters.decked.player_1, p2: st.counters.decked.player_2 },
        deltaCount, steps };
}


describe('MTG full-game golden — blue tempo vs red aggro, real decklists', () => {
    it('seed mtg-golden-1: blue wins turn 10 at 3 life', () => {
        const r = simulateMtg('mtg-golden-1');
        expect(r.winner).toBe('player_1');
        expect(r.turns).toBe(10);
        expect(r.health).toEqual({ p1: 3, p2: 0 });
        expect(r.decked).toEqual({ p1: false, p2: false });
        // The trajectory canary: the exact number of journal entries.
        // (1890 → 1881 when the first turn's draw step became a true skip
        // (CR 103.8a): upkeep routes straight to main1 on turn 0, so the phantom
        // draw phase's marker and priority round vanish; outcome identical.
        // 1896 → 1898 when the blockers step began opening with the defender
        // holding priority (CR 509): pass sequences reorder; outcome identical.
        // 1898 → 1896 when deck hydration moved into onSetup: the two
        // DECK_HYDRATED setup entries are gone; trajectory otherwise identical.
        // 1898 → 1890 when battlefield entry moved to the enterBattlefield
        // chokepoint and exile-on-death became a replacement effect: one
        // fewer counter reset per creature entry; winner/turns/health
        // identical.)
        // (1881 → 1898 when enterBattlefield began emitting the semantic
        // PERMANENT_ENTERED event — one per land/creature/token entry, the
        // hook ETB triggers key on; winner/turns/health identical.)
        // (1898 → 1908 when the end step began emitting END_STEP_BEGAN —
        // one per turn; winner/turns/health identical.)
        // (1908 → 1924 when every permanent began entering summoning-sick —
        // sickness reads through LIVE creature types, CR 302.6, so it is
        // inert until a layer-4 animation; outcomes identical.)
        // (1924 → 1949 when spells_cast_this_turn began counting each cast
        // + untap resets — Cori-Steel's flurry; outcomes identical.)
        // (1949 → 1959 when main1 began emitting MAIN1_BEGAN — one per
        // turn's first main; sagas add lore on it; outcomes identical.)
        // (2043 → 2078 when graveyard arrivals began stamping diedOnTurn —
        // one per card entering a graveyard; 2018 → 2043 for MAIN2_BEGAN +
        // spells_cast_this_game; 2008 → 2018 for DRAW_STEP_BEGAN; 1988 →
        // 2008 for LEFT_BATTLEFIELD provenance; 1971 → 1988 for the
        // enteredOnTurn stamp; 1960 → 1971 for UPKEEP_BEGAN; outcomes
        // identical.)
        // (2078 → 2091 when creature casts began counting
        // creature_spells_cast_this_turn — Vengevine; outcomes identical.)
        // (2091 → 2101 when attackers began stamping attackedOnTurn —
        // boast/raid provenance; outcomes identical.)
        // (2101 → 2116: SPELL_CAST semantic marker emitted per spell cast —
        // 15 casts this game; "whenever you cast" triggers now watch it so a
        // prepared-spell copy fires prowess/etc.; outcomes identical.)
        // (2116 → 2119: DECLARE_BLOCKERS hands priority to the active player
        // per CR 509.4a — one priority write per block declaration, 3 here;
        // outcomes identical.)
        // (2119 → 2131: CARD_PUT_INTO_GRAVEYARD semantic marker emitted per
        // graveyard arrival — Moonshadow's "put into a graveyard from anywhere"
        // event, 12 arrivals this game; outcomes identical.)
        // (2128 → 2210: BECAME_TAPPED — a semantic event synthesized once at the
        // tap chokepoint (replaceAction) for every untapped→tapped transition
        // (Magda's "whenever a Dwarf becomes tapped"). Lands one delta per tap
        // (mana taps + attacker taps), +82 this seed; winner/turns/health
        // identical.)
        // (2131 → 2128: declaring attackers/blockers became a turn-based action
        // posted as a pending choice at each combat step's onEnter, decoupled
        // from priority. Empty-attack combats now route combat_attackers →
        // combat_end (CR 508.8), skipping the blockers + damage steps and their
        // priority rounds; the old defender-first-priority and post-block
        // priority-hand writes are gone. Net −3 deltas this seed;
        // winner/turns/health identical.)
        // (2210 → 2242: life_lost_this_turn — a per-turn tracker bumped once at
        // the health-decrease chokepoint (replaceAction) for every point of life
        // a player loses (Kaito's "each opponent who lost life this turn"). One
        // delta per health-loss MODIFY_COUNTER (combat/burn damage, life
        // payments), +32 this seed; winner/turns/health identical.)
        // (2242 → 2253: untap now parks `priority` to null on entry (CR 502.4 —
        // no player receives priority during untap), closing a window where the
        // stale counter let the non-active player act during the opponent's
        // untap. One MODIFY_COUNTER per untap step, +11 this seed;
        // winner/turns/health identical.)
        // (2253 → 2303: triggered abilities go ON THE STACK (CR 603.3) — a
        // direct-effect trigger is wrapped in a respondable `deferred_trigger`
        // stack object that resolves via a priority window instead of applying
        // inside the settle pass. Adds PLACE_ENTITY + RESOLVE + priority deltas
        // per wrapped firing, +50 this seed. The greedy driver doesn't respond
        // to the new windows, so winner/turns/health are IDENTICAL — this is a
        // pure delta-churn shift, not an outcome change.)
        // 2303→2311: enterBattlefieldReset re-arms as-enters decisions (one
        // asEntersResolved write per battlefield entry, CR 400.7 — dogfood
        // batch 3); winner/turns/health identical.
        expect(r.deltaCount).toBe(2324); // 2311→2324: creatures_attacked_this_combat — one tally write per DECLARE_ATTACKERS + a reset per combat_start entry with a nonzero tally (Kytheon's attack-HISTORY flip, batch 13)
    });

    it('seed mtg-golden-2: blue wins turn 14 at 12 life', () => {
        const r = simulateMtg('mtg-golden-2');
        expect(r.winner).toBe('player_1');
        expect(r.turns).toBe(14);
        expect(r.health).toEqual({ p1: 12, p2: -4 });
        // 2446→2361: declaring attackers/blockers became a turn-based action
        // posted as a pending choice at each combat step's onEnter, decoupled
        // from priority. Empty-attack combats route combat_attackers →
        // combat_end (CR 508.8), skipping the blockers + damage steps and their
        // priority rounds; the old defender-first-priority and post-block
        // priority-hand writes are gone. Net −85 deltas this seed (more
        // no-attack combats than seed 1); winner/turns/health identical.
        // 2361 -> 2479: BECAME_TAPPED emitted per untapped->tapped transition at the
        // tap chokepoint (Magda); +118 this seed; winner/turns/health identical.
        // 2479 -> 2508: life_lost_this_turn bumped once per point of life lost at
        // the health-decrease chokepoint (Kaito); +29 this seed; winner/turns/health
        // identical.
        // 2508 -> 2523: untap parks `priority` to null on entry (CR 502.4 — no
        // priority during untap), one MODIFY_COUNTER per untap step, +15 this
        // seed; winner/turns/health identical.
        // 2523→2529: enterBattlefieldReset re-arms as-enters decisions (one
        // asEntersResolved write per battlefield entry, CR 400.7 — dogfood
        // batch 3); winner/turns/health identical.
        expect(r.deltaCount).toBe(2540); // 2529→2540: creatures_attacked_this_combat writes (batch 13); 2445→2446: discardedOnTurn stamp per hand→graveyard discard (Mayhem's "if you discarded it this turn", 1 discard on this seed); 2433→2445: CARD_PUT_INTO_GRAVEYARD semantic marker per graveyard arrival (Moonshadow's "put into a graveyard from anywhere" event, 12 arrivals); 2431→2433: DECLARE_BLOCKERS hands priority to the active player (CR 509.4a) — one priority write per block declaration, 2 here; 2418→2431: SPELL_CAST semantic marker per spell cast (13 casts; cast-triggers now watch it — prepared copies fire prowess); 2409→2418: attackedOnTurn stamp per attacker (boast); 2402→2409: creature_spells_cast_this_turn per creature cast (Vengevine); 2363→2402: diedOnTurn stamp per graveyard arrival; 2336→2363: MAIN2_BEGAN per turn + spells_cast_this_game per cast; 2322→2336: DRAW_STEP_BEGAN per draw step; 2310→2322: LEFT_BATTLEFIELD provenance per exit; 2294→2310: enteredOnTurn stamp per entry; 2279→2294: UPKEEP_BEGAN per turn; 2264→2278: MAIN1_BEGAN per turn; 2240→2264: spells_cast_this_turn counting; 2220→2240: universal entry sickness (live-type read); 2206→2220: END_STEP_BEGAN per end step; 2190→2206: PERMANENT_ENTERED emitted per entry; 2199→2190: first-turn draw step truly skipped (CR 103.8a, upkeep.next); 2196→2205: blockers step opens with defender priority (CR 509); 2198→2196: DECK_HYDRATED gone; 2205→2199: enterBattlefield chokepoint + exile-on-death as replacement
    });
});
