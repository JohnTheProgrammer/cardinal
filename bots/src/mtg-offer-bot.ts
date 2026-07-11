// ─── Offer-driven MTG bot (deferred-strengthening item 5) ────────────────────
//
// A BotDriver that plays EXCLUSIVELY through the host's enumerated surface —
// `availableActions` offers and choice `enumerateAnswers` — the same contract
// the browser client and the Affordance-Completeness suite consume. Properties
// that fall out by construction:
//   · it can never make an illegal play (every candidate is engine-enumerated
//     and dispatch-scored before submission);
//   · every new card whose DSL enumerates offers is supported with ZERO
//     per-card bot code (the greedy bot's hardcoded castPayload covered ~10
//     cube cards; this covers all of them);
//   · it improves through ONE evaluation function.
//
// Decision procedure: for each candidate, DISPATCH it against the pure engine,
// roll the state forward to QUIESCENCE (resolve the stack / drain forced
// choices with first-legal answers, both seats passing priority), evaluate the
// settled board, and play the candidate with the best evaluation delta. The
// engine's purity makes this one-ply-with-resolution search cheap and exactly
// rules-true — no re-derived game knowledge can drift.
//
// Deterministic: no RNG anywhere — stable candidate order, first-best wins.

import { dispatch, availableActions, getCardBehavior } from '@cardinal/engine/engine/index.js';
import type { GameAction, GameState } from '@cardinal/engine/engine/types.js';
import type { BotDriver } from '@cardinal/engine/session/types.js';
import {
    mtgDsl, calculatePower, calculateToughness, hasKeyword,
    type MtgCounters, type MtgFields, type MtgCardDef, type MtgEntityDef, type MtgCardInstance,
} from '@cardinal/engine/dsls/mtg/index.js';

type MState = GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>;

// ─── evaluation: one number for "how good is this settled board for pid" ─────

function boardValue(state: MState, pid: string): number {
    let v = 0;
    for (const perm of state.fields.battlefield[pid] ?? []) {
        const b = getCardBehavior(mtgDsl, perm);
        if (b.types.includes('creature')) {
            v += 2 + calculatePower(state, perm) + calculateToughness(state, perm) * 0.5;
        } else if (b.types.includes('land')) {
            v += 1;
        } else {
            v += 2; // artifacts / enchantments / planeswalkers: standing value
            v += ((perm.counters?.loyalty as number) ?? 0) * 0.5;
        }
    }
    return v;
}

export function evaluateMtg(state: MState, pid: string): number {
    const opp = state.players.find(p => p !== pid)!;
    if (state.counters.game_over) {
        return state.counters.winner === pid ? 1e6 : -1e6;
    }
    // TUNING STATUS (see scripts/arena.ts — the fitness function): these
    // weights measure 4-8 vs the greedy baseline; a quadratic race-pressure
    // variant measured 0-12 (over-corrected). Strength tuning is an open,
    // arena-measured follow-up — change weights ONLY with an arena run in the
    // same commit. Known failure mode of these weights: board is over-valued
    // vs damage, so the bot under-attacks developed boards.
    const life = (state.counters.health[pid] ?? 0) - (state.counters.health[opp] ?? 0);
    const board = boardValue(state, pid) - boardValue(state, opp);
    const hand = (state.fields.hand[pid]?.length ?? 0) - (state.fields.hand[opp]?.length ?? 0);
    const myLife = state.counters.health[pid] ?? 0;
    const lifeWeight = myLife <= 5 ? 3 : 1;
    return life * lifeWeight + board * 2 + hand * 1.5;
}

// ─── quiescence rollout: settle the immediate consequence, nothing more ──────

/** The chooser's enumerated SUBMIT_CHOICE offers for this choice — the SAME
 *  chokepoint-filtered surface the client and the seat fuzzer consume (raw
 *  `enumerateAnswers` is the pre-filter soup and may contain only junk; the
 *  offer surface is guaranteed answerable by the totality law / STALL=0). */
function choiceOffers(state: MState, choice: MtgCardInstance, chooser: string): Record<string, unknown>[] {
    return availableActions(mtgDsl, state, chooser)
        .filter(a => a.type === 'SUBMIT_CHOICE'
            && (a.payload as { choiceId?: string } | undefined)?.choiceId === choice.id)
        .map(a => ((a.payload as { answer?: Record<string, unknown> }).answer ?? {}));
}

// Combat POLICY inside the lookahead: the rollout's realism decides whether
// attack/block candidates are judged against a sane opponent. First-offer
// answers made blocks/damage arbitrary and the bot mis-valued combat (measured
// 4-8 vs greedy); these mirror the greedy baseline's combat answers.

/** Sensible blocks for `chooser`: block an attacker when the best available
 *  blocker TRADES OR EATS it (kills the attacker, or survives the hit), else
 *  chump only lethal-threat attackers. */
function rolloutBlocks(state: MState, chooser: string): Record<string, unknown> {
    const active = state.turnState.activePlayerId!;
    const attackers = (state.fields.battlefield[active] ?? []).filter(c => c.counters?.attacking);
    const free = (state.fields.battlefield[chooser] ?? []).filter(c =>
        getCardBehavior(mtgDsl, c).types.includes('creature') && !c.counters?.tapped);
    const myLife = state.counters.health[chooser] ?? 20;
    const incoming = attackers.reduce((a, c) => a + calculatePower(state, c), 0);
    const blocks: { blockerId: string; attackerId: string }[] = [];
    const used = new Set<string>();
    for (const atk of attackers) {
        const aPow = calculatePower(state, atk);
        const aTou = calculateToughness(state, atk);
        const candidates = free.filter(b => !used.has(b.id)
            && (!hasKeyword(state, atk, 'flying') || hasKeyword(state, b, 'flying')));
        // best = kills it AND survives > kills it > survives it; chump only at lethal risk
        let pick: MtgCardInstance | undefined;
        let pickRank = 0;
        for (const b of candidates) {
            const kills = calculatePower(state, b) >= aTou;
            const survives = calculateToughness(state, b) > aPow;
            const rank = kills && survives ? 3 : kills ? 2 : survives ? 1.5 : (incoming >= myLife ? 1 : 0);
            if (rank > pickRank) { pickRank = rank; pick = b; }
        }
        if (pick && pickRank > 0) { blocks.push({ blockerId: pick.id, attackerId: atk.id }); used.add(pick.id); }
    }
    return { blocks };
}

/** Lethal-in-order damage assignment (the golden driver's policy). */
function rolloutAssignDamage(state: MState, counters: Record<string, unknown>): Record<string, unknown> {
    const step = (counters.step as 'first' | 'regular') ?? 'regular';
    const active = state.turnState.activePlayerId!;
    const defender = state.players.find(p => p !== active)!;
    const dBoard = state.fields.battlefield[defender] ?? [];
    const assignments: Record<string, Record<string, number>> = {};
    for (const atk of state.fields.battlefield[active] ?? []) {
        if (!atk.counters?.attacking) continue;
        const blockers = dBoard.filter(b => b.counters?.blocking === atk.id);
        const trample = hasKeyword(state, atk, 'trample');
        if (!(blockers.length >= 2 || (blockers.length >= 1 && trample))) continue;
        const fs = hasKeyword(state, atk, 'firstStrike');
        const ds = hasKeyword(state, atk, 'doubleStrike');
        if (!(step === 'first' ? (fs || ds) : (!fs || ds))) continue;
        let remaining = calculatePower(state, atk);
        const division: Record<string, number> = {};
        for (const b of blockers) {
            const lethal = Math.max(0, calculateToughness(state, b) - ((b.counters?.damage as number) ?? 0));
            const give = Math.min(remaining, lethal);
            division[b.id] = give; remaining -= give;
        }
        if (remaining > 0) {
            if (trample) division[defender] = remaining;
            else division[blockers[blockers.length - 1]!.id] = (division[blockers[blockers.length - 1]!.id] ?? 0) + remaining;
        }
        assignments[atk.id] = division;
    }
    return { assignments };
}

/** Roll `state` forward until the stack is empty and no choice is pending —
 *  the immediate consequence of a candidate, resolved under "nobody responds,
 *  forced choices take their first legal answer". Bounded; returns the settled
 *  state (or the input on any dead end — scoring degrades, never throws). */
export function rolloutToQuiescence(state: MState, maxSteps = 60): MState {
    let s = state;
    const startTurn = s.turnState.turnNumber;
    for (let i = 0; i < maxSteps; i++) {
        if (s.counters.game_over) return s;
        if (s.turnState.turnNumber !== startTurn) return s; // never simulate into the next turn
        const head = s.fields.pending_choices[0] as MtgCardInstance | undefined;
        if (head) {
            const chooser = (head.counters as Record<string, unknown> | undefined)?.chooser as string | undefined;
            if (!chooser) return s;
            const answer = head.entityId === 'declare_blockers' ? rolloutBlocks(s, chooser)
                : head.entityId === 'assign_combat_damage' ? rolloutAssignDamage(s, (head.counters ?? {}) as Record<string, unknown>)
                : choiceOffers(s, head, chooser)[0];
            if (answer === undefined) return s;
            const r = dispatch(mtgDsl, s, { type: 'SUBMIT_CHOICE', playerId: chooser, payload: { choiceId: head.id, answer } });
            if (r.error) return s;
            s = r.state;
            continue;
        }
        if ((s.fields.stack ?? []).length === 0) return s; // quiescent
        const holder = s.counters.priority;
        if (!holder) return s;
        const r = dispatch(mtgDsl, s, { type: 'EXCHANGE_PRIORITY', playerId: holder });
        if (r.error) return s;
        s = r.state;
    }
    return s;
}

// ─── candidates ───────────────────────────────────────────────────────────────

interface Candidate { action: GameAction; note: string }

/** Answer candidates for the bot's own pending choice: the template's own
 *  enumeration (capped), plus a composed ATTACK-ALL for declare_attackers
 *  (offers are singles by contract — the client composes; so does the bot). */
function choiceCandidates(state: MState, head: MtgCardInstance, pid: string, cap: number): Candidate[] {
    const out: Candidate[] = [];
    const push = (answer: Record<string, unknown>, note: string): void => {
        out.push({ action: { type: 'SUBMIT_CHOICE', playerId: pid, payload: { choiceId: head.id, answer } }, note });
    };
    const offers = choiceOffers(state, head, pid);
    if (head.entityId === 'declare_attackers') {
        // Offers are SINGLES by the enumeration contract — the client composes,
        // so does the bot: consider attack-all (the union), each single, none.
        const singles = new Set<string>();
        for (const answer of offers) {
            for (const id of (answer as { attackerIds?: string[] }).attackerIds ?? []) singles.add(id);
        }
        if (singles.size > 0) push({ attackerIds: [...singles] }, 'attack-all');
        for (const id of singles) push({ attackerIds: [id] }, `attack:${id}`);
        push({ attackerIds: [] }, 'no-attacks');
        return out.slice(0, cap);
    }
    for (const answer of offers) {
        push(answer, head.entityId);
        if (out.length >= cap) break;
    }
    return out;
}

// ─── the driver ───────────────────────────────────────────────────────────────

export interface OfferBotOpts {
    /** Max candidates scored per decision (rollouts are the cost). */
    candidateCap?: number;
}

export function makeOfferMtgBot(opts: OfferBotOpts = {}): BotDriver<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef> {
    const cap = opts.candidateCap ?? 24;

    return (state, pid) => {
        if (state.counters.game_over) return null;

        // 1. Our own pending choice (MTG choices are FIFO; an opponent's isn't ours).
        const head = state.fields.pending_choices[0] as MtgCardInstance | undefined;
        let candidates: Candidate[];
        if (head) {
            if ((head.counters as Record<string, unknown> | undefined)?.chooser !== pid) return null;
            candidates = choiceCandidates(state, head, pid, cap);
        } else {
            if (state.counters.priority !== pid) return null;
            // 2. Priority window: the host's enumerated offers ARE the move list.
            //    Mana abilities are excluded — casting auto-plans payment
            //    (CR 601.2g-h), so floating mana is never a move of its own.
            const offers = availableActions(mtgDsl, state, pid)
                .filter(a => a.type !== 'ACTIVATE_MANA_ABILITY');
            if (offers.length === 0) return null;
            candidates = offers.map(a => ({ action: a, note: a.type }));
            // cheap pre-rank before the cap: real plays ahead of the pass
            candidates.sort((a, b) =>
                (a.action.type === 'EXCHANGE_PRIORITY' ? 1 : 0) - (b.action.type === 'EXCHANGE_PRIORITY' ? 1 : 0));
            candidates = candidates.slice(0, cap);
        }

        // 3. Score every candidate: dispatch → quiescence → evaluate. The pass
        //    (or first candidate) is the baseline; a real play must BEAT it.
        const baseline = evaluateMtg(rolloutToQuiescence(state), pid);
        let best: Candidate | null = null;
        let bestScore = -Infinity;
        for (const c of candidates) {
            const r = dispatch(mtgDsl, state, c.action);
            if (r.error) continue; // enumerated-but-rejected is a PARITY bug; the fuzzer owns it
            let score = evaluateMtg(rolloutToQuiescence(r.state), pid);
            // Passing keeps all options open — real plays need a strict edge, and
            // ties break toward NOT passing away a window with something to do.
            if (c.action.type === 'EXCHANGE_PRIORITY') score -= 0.01;
            if (score > bestScore) { bestScore = score; best = c; }
        }
        if (!best) return null;
        // A pending choice MUST be answered even when every answer looks bad;
        // a priority window may simply pass when nothing beats the baseline.
        if (!head && best.action.type !== 'EXCHANGE_PRIORITY' && bestScore < baseline - 4) {
            const pass = candidates.find(c => c.action.type === 'EXCHANGE_PRIORITY');
            if (pass) return pass.action;
        }
        return best.action;
    };
}

/** Default instance for hosts that just want "the good MTG bot". */
export const offerMtgBot = makeOfferMtgBot();
