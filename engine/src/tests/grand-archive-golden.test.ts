import { Game, getCardBehavior } from '../engine/index.js';
import { grandArchiveDsl, LORRAINE_STARTER, RAI_STARTER, effectiveReserveCost } from '../dsls/grand-archive/index.js';

// ─── Full-game simulation (deterministic golden) ─────────────────────────────
// A greedy deterministic driver plays the two REAL starter decks (Lorraine vs
// Rai) against each other: each main phase it declares an attack when its
// champion can, otherwise activates the first hand card it can pay for, and
// answers every pending choice by a fixed always-legal policy (the decline /
// identity arm the Totality Law guarantees, or the first legal candidate).
// Because the engine is pure and seeded, the whole trajectory is deterministic —
// any unintended change to ANY mechanic (costs, choices, combat steps, triggers,
// SBAs) shifts the outcome and trips these values. If a rules change intentionally
// alters play, update the goldens in the same commit. (The MTG/HS golden's sibling.)

const dsl = grandArchiveDsl as any;
const beh = (c: any) => getCardBehavior(dsl, c);
const isWeapon = (c: any) => { const b = beh(c); return b.type === 'regalia' && b.durability !== undefined; };
const champOf = (s: any, pid: string) => (s.fields.field[pid] || []).find((c: any) => beh(c).type === 'champion');
const firstOfType = (s: any, pid: string, type: string) => (s.fields.field[pid] || []).find((c: any) => beh(c).type === type);
const anyUnit = (s: any) => {
    for (const p of s.players) {
        const u = (s.fields.field[p] || []).find((c: any) => beh(c).type === 'ally' || beh(c).type === 'champion');
        if (u) return u;
    }
    return undefined;
};

function answerChoice(s: any): { playerId: string; payload: Record<string, unknown> } {
    const c = s.fields.pending_choices[0]!;
    const chooser = c.counters!.chooser as string;
    const tid = c.entityId as string;
    const A = (answer: unknown) => ({ playerId: chooser, payload: { answer } });
    switch (tid) {
        // ── Turn-structure / combat choices ──────────────────────────────────
        case 'order_triggers':
            return A({ order: (JSON.parse(c.counters!.groups as string) as unknown[]).map((_, i) => i) });
        case 'banish_for_draw': return A({ banish: false });        // decline
        case 'intercept': return A({ redirect: false });            // don't shield
        case 'retaliation': return A({ retaliators: [] });          // don't retaliate
        case 'glimpse': return A({ top: JSON.parse(c.counters!.cards as string), bottom: [] }); // all back on top
        case 'arcanists_prism_order': return A({ order: JSON.parse(c.counters!.cards as string) }); // identity
        // ── Lifted card choices ──────────────────────────────────────────────
        case 'power_overwhelming_remove': return A({ amount: 0 });  // remove none
        case 'spirit_blade_ghost_strike_boon': return A({});        // decline the banish
        case 'creative_shock_damage': return A({});                 // decline the "may"
        case 'spirit_blade_dispersion_resolve': return A({ weapons: [], split: [] }); // decline
        case 'creative_shock_discard':
            return A({ cardId: (s.fields.hand[chooser] || [])[0]!.id });
        case 'weaponsmith_durability':
            return A({ weaponId: (s.fields.field[chooser] || []).find(isWeapon)!.id });
        case 'ornamental_greatsword_buff':
            return A({ allyId: firstOfType(s, chooser, 'ally')!.id });
        case 'prismatic_edge_fire':
            return A({ target: anyUnit(s)!.id });
        case 'lorraine_wandering_warrior_tutor':
            return A({ weaponId: (JSON.parse(c.counters!.candidates as string) as string[])[0] });
        case 'spirit_blade_ascension_tutor':
            return A({ regaliaId: (JSON.parse(c.counters!.candidates as string) as string[])[0] });
        case 'crux_sight_return':
            return A({ cardId: (JSON.parse(c.counters!.candidates as string) as string[])[0] });
    }
    throw new Error(`sim: unhandled choice '${tid}'`);
}

export function simulateGrandArchive(seed: string) {
    const g = new Game(dsl, seed, 2, { player_1: { decks: { ...LORRAINE_STARTER } }, player_2: { decks: { ...RAI_STARTER } } });
    let deltaCount = g.initialDelta.length;
    let steps = 0;
    while (!(g.state as any).counters.game_over) {
        if (++steps > 40000) throw new Error('sim did not terminate');
        const s = g.state as any;

        if (s.fields.pending_choices.length > 0) {
            const a = answerChoice(s);
            const r = g.dispatch({ type: 'SUBMIT_CHOICE', playerId: a.playerId, payload: a.payload });
            if (r.error) throw new Error(`choice(${s.fields.pending_choices[0].entityId}): ${r.error}`);
            deltaCount += r.delta.length;
            continue;
        }

        const pid = s.counters.priority as string;
        const own = s.turnState.activePlayerId === pid;
        const main = s.turnState.phaseId === 'main';
        const quiet = s.fields.stack.length === 0 && s.fields.combat.length === 0;
        const attempt = (type: string, payload?: Record<string, unknown>): boolean => {
            const r = g.dispatch({ type, playerId: pid, ...(payload ? { payload } : {}) });
            if (!r.error) deltaCount += r.delta.length;
            return !r.error;
        };

        if (own && main && quiet) {
            // 1) Attack the enemy champion with our champion when it can (has an
            //    attack card in intent or an equipped weapon with durability).
            const champ = champOf(s, pid);
            const oppId = s.players.find((p: string) => p !== pid)!;
            const oppChamp = champOf(s, oppId);
            if (champ && oppChamp && !champ.counters?.rested) {
                const weapon = (s.fields.field[pid] || []).find((c: any) => isWeapon(c) && (c.counters?.durability ?? 0) > 0);
                const hasIntent = (s.fields.intent[pid] || []).length > 0;
                if (hasIntent || weapon) {
                    const payload: Record<string, unknown> = { attacker: champ.id, target: oppChamp.id };
                    if (!hasIntent && weapon) payload.weapon = weapon.id;
                    if (attempt('DECLARE_ATTACK', payload)) continue;
                }
            }
            // 2) Activate the first hand card we can afford. Try a few candidate
            //    payloads (no target / enemy champ / own champ) and keep the first
            //    that the guard accepts; skip cards needing richer payloads.
            let acted = false;
            for (const card of s.fields.hand[pid] || []) {
                const b = beh(card);
                if (!('reserveCost' in b) && b.type !== 'action' && b.type !== 'ally' && b.type !== 'attack' && b.type !== 'regalia') continue;
                const cost = effectiveReserveCost(s, pid, b);
                const others = (s.fields.hand[pid] || []).filter((h: any) => h.id !== card.id).slice(0, cost);
                if (others.length < cost) continue; // can't pay
                const payment = others.map((h: any) => h.id);
                const targets = [undefined, oppChamp?.id, champ?.id];
                let done = false;
                for (const t of targets) {
                    const payload: Record<string, unknown> = { cardId: card.id, payment };
                    if (t !== undefined) payload.target = t;
                    if (attempt('ACTIVATE', payload)) { done = true; break; }
                }
                if (done) { acted = true; break; }
            }
            if (acted) continue;
        }

        if (!attempt('EXCHANGE_PRIORITY')) throw new Error(`sim stuck at ${s.turnState.phaseId} priority=${pid}`);
    }
    const st = g.state as any;
    return {
        winner: st.counters.winner as string,
        turns: st.turnState.turnNumber as number,
        decked: { p1: st.counters.decked.player_1, p2: st.counters.decked.player_2 },
        life: {
            p1: champOf(st, 'player_1')?.counters?.damage ?? null,
            p2: champOf(st, 'player_2')?.counters?.damage ?? null,
        },
        deltaCount, steps,
    };
}

describe('Grand Archive full-game golden — Lorraine vs Rai, real starter decks', () => {
    it('is fully deterministic in the seed (identical trajectory)', () => {
        const a = simulateGrandArchive('ga-golden-1');
        const b = simulateGrandArchive('ga-golden-1');
        expect(a).toEqual(b);
    });

    it('seed ga-golden-1: Lorraine wins turn 70 by killing Rai\'s champion', () => {
        const r = simulateGrandArchive('ga-golden-1');
        expect(r.winner).toBe('player_1');
        expect(r.turns).toBe(70);
        // Decisive by CHAMPION DEATH: Rai's spirit (life 15) took 16; nobody decked.
        // (Was a turn-65 deck-out before element legality (2026-07-04): the sim
        // could cast off-element cards; with those plays gone the game runs
        // longer and ends on damage instead. Lorraine still wins both seeds.)
        expect(r.decked).toEqual({ p1: false, p2: false });
        expect(r.life).toEqual({ p1: 12, p2: 16 }); // lethal on Rai (>= 15), Lorraine survives
        // The trajectory canary: the exact number of journal entries. (History:
        // 7008→7010 Inspiring Call memory-draw via DRAW_CARD; 7010→7006 deck
        // hydration moved into onSetup; 7006→7031 combat-as-detached-phases
        // markers; 7031→6956 retaliation = attacked ally only.)
        expect(r.deltaCount).toBe(7030); // 6956→7030: element legality on ACTIVATE/materialize (rules fix 2026-07-04) — winner held
    });

    it('seed ga-golden-2: Lorraine wins turn 74 by killing Rai\'s champion', () => {
        const r = simulateGrandArchive('ga-golden-2');
        expect(r.winner).toBe('player_1');
        expect(r.turns).toBe(74);
        // Decisive by CHAMPION DEATH: Rai's spirit (life 15) took 18 damage; nobody
        // decked. (Turn 62 → 74 under element legality — same fix as seed 1.)
        expect(r.decked).toEqual({ p1: false, p2: false });
        expect(r.life.p2).toBe(18);           // lethal (>= 15)
        expect(r.life.p1).toBe(12);           // Lorraine survives (< 15)
        expect(r.deltaCount).toBe(8224);      // 7045→8224: element legality (rules fix 2026-07-04, winner held); 7165→7045: retaliation = attacked ally only; 7123→7165: combat-as-phases markers; 7127→7123: DECK_HYDRATED gone; 7124→7127: Inspiring Call memory-draw via DRAW_CARD
    });
});
