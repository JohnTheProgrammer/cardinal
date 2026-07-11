// ─── Seat-blind playability fuzzer (the driver + the invariants) ─────────────
//
// The engine's own suites verify the DISPATCH contract: hand-built actions
// dispatched against FULL truth. This driver verifies the SEAT contract — the
// only surface the browser client ever touches: the redacted `playerView`, the
// JSON-round-tripped `SeatUpdate.actions` (the host's `availableActions`), and
// enumerated `SUBMIT_CHOICE` answers. It plays a whole match through
// `SeatHandle`s ALONE and never reads full truth (no `debugTruth`, no
// `state.seed`, no direct `availableActions` on truth).
//
// THE PLAYABILITY LAW it enforces: every settled non-terminal state must be
// advanceable from the seat boundary — some seat's enumerated offers must
// contain at least one action that dispatches cleanly, every pending choice
// must enumerate at least one valid answer, and every id an offer names must be
// resolvable in the offering seat's own redacted view (after JSON round-trip).
//
// Determinism is sacred: every choice the driver makes comes from a seeded PRNG
// built on the engine's own `drawRandom` (NO Math.random), so a violation is
// fully reproducible from {game, seed, step}.

import type { GameAction } from '../engine/types.js';
import { drawRandom } from '../engine/utility.js';
import type { MatchSession, SeatHandle, SeatEvent } from '../session/types.js';

// ─── Seeded PRNG (engine drawRandom, never Math.random) ──────────────────────

/** A deterministic stream over the engine's `drawRandom`. The match seed feeds
 *  it; each draw advances a private nonce, so the driver's decisions are a pure
 *  function of the seed and are decoupled from the game's own RNG nonce. */
export class SeededRng {
    private nonce = 0;
    constructor(private readonly seed: string) {}
    /** Float in [0, 1). */
    float(): number {
        return drawRandom(this.seed, this.nonce++, { mode: 'float' });
    }
    /** Integer in [min, max] inclusive. */
    int(min: number, max: number): number {
        if (max <= min) return min;
        return drawRandom(this.seed, this.nonce++, { mode: 'int', min, max });
    }
    /** Uniform element of a non-empty array. */
    pick<T>(arr: readonly T[]): T {
        return arr[this.int(0, arr.length - 1)]!;
    }
}

// ─── Violations, shapes, results ─────────────────────────────────────────────

export type ViolationClass = 'STALL' | 'PARITY' | 'VISIBILITY' | 'JSON' | 'CRASH';

/** A structured, self-contained repro pointer — never a throw. */
export interface Violation {
    class: ViolationClass;
    game: string;
    seed: string;
    step: number;
    seat?: string;
    /** The complete offending offer (or choice answer), so the class is a repro. */
    offer?: GameAction;
    /** Human detail: the rejection reason, the unresolvable id, etc. */
    detail: string;
}

/** One structural fingerprint of an offer/answer payload — the demand-side
 *  census entry for a future interaction-shape vocabulary. */
export interface ShapeEntry {
    /** `${actionType}::${recursiveShape(payload)}`. */
    fingerprint: string;
    actionType: string;
    /** Recursive sorted-key-set + value-types signature of the payload. */
    shape: string;
    count: number;
    /** One representative: the concrete payload + the card/template it named. */
    example: { payload: unknown; templateId?: string };
}

export interface MatchResult {
    game: string;
    seed: string;
    steps: number;
    /** True when the match reached `game_over`. */
    terminal: boolean;
    winner?: string;
    /** True when the driver stopped at the step cap without terminating (soft —
     *  a long game, not a violation). */
    hitStepCap: boolean;
    /** True when a STALL/CRASH/all-offers-illegal condition ended the match. */
    stopped: boolean;
    stopReason?: string;
    violations: Violation[];
    shapes: Map<string, ShapeEntry>;
    /** Template ids that APPEARED in this match's decks (coverage denominator). */
    appeared: Set<string>;
    /** template id → the distinct action types that exercised it (cast/activated). */
    exercised: Map<string, Set<string>>;
    /** Every distinct action type the driver actually submitted (progress proof). */
    submittedTypes: Set<string>;
    /** Every root action submitted, in order — the POLICY-INDEPENDENT repro
     *  transcript. Replaying it via `RunOptions.script` reproduces the exact
     *  trajectory even after the driver's selection policy changes (the repro-
     *  harvest fixture format, deferred-strengthening item 3). */
    transcript: { seat: string; action: GameAction }[];
    /** JSON of each seat's final redacted view — the replay-gate comparison
     *  surface (same transcript ⇒ byte-identical seat-visible outcome). */
    finalViews: Record<string, string>;
}

// ─── The game harness a caller supplies ──────────────────────────────────────

export interface GameHarness {
    game: string;
    /** Build a fresh session + the ordered seat ids for one match seed.
     *  `deckTemplates` (optional) is the set of template ids the decks contained
     *  — the coverage denominator (MTG cube sweep). */
    createSession(seed: string): { session: MatchSession<any, any, any, any>; players: string[]; deckTemplates?: Set<string> };
    /** Action types the policy DEPRIORITIZES (priority passes / end-turn) so the
     *  driver actually develops the board instead of passing the game away. */
    passActionTypes: Set<string>;
    /** DECISION-INFORMATION escape hatch: choice TEMPLATE ids that have DECLARED
     *  an opt-out (a `blindIds` justification on their def) from the rule that
     *  every param entity id must resolve in the chooser's own view. Flagged
     *  templates are SKIPPED here but REPORTED by the conformance test (which reads
     *  the declared justifications straight off the defs) — never silently passed.
     *  Empty today; a template that seems to need it is a finding, not a reason to
     *  flag it. */
    blindChoiceTemplates?: Set<string>;
}

// ─── Structural fingerprint (sorted key set + value types, recursive) ────────

/** Recursive shape: objects → sorted `{k:shape,…}`, arrays → deduped
 *  `[shape|shape]`, scalars → their typeof. Identity-free — two payloads with
 *  the same keys/types but different values share a fingerprint. */
export function recursiveShape(value: unknown): string {
    if (value === null) return 'null';
    if (Array.isArray(value)) {
        if (value.length === 0) return '[]';
        const inner = [...new Set(value.map(recursiveShape))].sort();
        return `[${inner.join('|')}]`;
    }
    if (typeof value === 'object') {
        const entries = Object.entries(value as Record<string, unknown>)
            .map(([k, v]) => `${k}:${recursiveShape(v)}`)
            .sort();
        return `{${entries.join(',')}}`;
    }
    return typeof value;
}

// ─── Seat-view id resolution (mirrors the client's findVisibleInstance) ──────

type AnyView = { players: string[]; fields: Record<string, unknown> };

/** Resolve an instance id to a NON-STUB entity anywhere in the viewer's own
 *  redacted view — exactly how the client's `findVisibleInstance` resolves a
 *  target. Hidden stubs (`entityId === ''`) do not count. */
export function findInView(view: AnyView, id: string): { id: string; entityId?: string } | null {
    for (const field of Object.values(view.fields)) {
        const pools: any[][] = Array.isArray(field)
            ? [field as any[]]
            : Object.values((field ?? {}) as Record<string, any[]>).filter(Array.isArray);
        for (const pool of pools) {
            const hit = pool.find(c => c && c.id === id);
            if (hit && hit.entityId !== '') return hit;
        }
    }
    return null;
}

/** VISIBILITY rule: an id an offer names is RESOLVABLE by the offering seat iff
 *  it is empty (the decline/scrub sentinel — carries no reference), a player id
 *  (view.players), or a non-stub entity in the seat's own view (findInView,
 *  which also resolves hero/stack/choice pseudo-entities since those are real
 *  entities in visible fields). Anything else the client literally cannot
 *  attach an affordance to — a VISIBILITY violation. */
export function idResolvable(view: AnyView, id: string): boolean {
    if (id === '') return true; // decline/scrub sentinel — not a reference
    if (view.players.includes(id)) return true;
    return findInView(view, id) !== null;
}

/** Does a key name a single entity id? (`…Id`, or bare `id`.) */
function isIdKey(key: string): boolean {
    return key === 'id' || /Id$/.test(key);
}
/** Does a key name an array of entity ids? (`…Ids`, plus the DSL's `replace` /
 *  `bottom` mulligan id-arrays.) */
function isIdArrayKey(key: string): boolean {
    return /Ids$/.test(key) || key === 'replace' || key === 'bottom';
}

/** Collect every `{key,id}` an offer's payload (or a choice's params) references,
 *  recursively — using ONLY the generic id-naming conventions (`…Id`/`…Ids`, plus
 *  the mulligan `replace`/`bottom` arrays). Cross-game safe: a value under an
 *  `…Id` key IS meant to be an entity id, so this never false-positives on plain
 *  strings (filter names, colours) and never fires for a payload that names no
 *  ids. Empty strings are kept here and skipped by {@link idResolvable}. */
export function collectRefIds(value: unknown, key: string, out: { key: string; id: string }[]): void {
    if (typeof value === 'string') {
        if (isIdKey(key)) out.push({ key, id: value });
        return;
    }
    if (Array.isArray(value)) {
        for (const el of value) {
            if (typeof el === 'string') {
                if (isIdArrayKey(key)) out.push({ key, id: el });
            } else {
                collectRefIds(el, key, out); // arrays of objects (blocks: [{…}])
            }
        }
        return;
    }
    if (value && typeof value === 'object') {
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
            collectRefIds(v, k, out);
        }
    }
}

/** LOW-VALUE offers the policy deprioritizes so the board actually develops:
 *  priority passes (per harness), plus SUBMIT_CHOICE answers that mulligan away
 *  a fresh hand, cancel, or purely decline. Never EXCLUDED — still chosen when
 *  nothing better exists, or ~30% of the time — so no legal move is unreachable
 *  and declines still get exercised. Payload-shape based (DSL-agnostic keys). */
export function isLowValueOffer(a: GameAction, passTypes: Set<string>): boolean {
    if (passTypes.has(a.type)) return true;
    if (a.type === 'SUBMIT_CHOICE') {
        const ans = (a.payload as { answer?: unknown } | undefined)?.answer;
        if (ans && typeof ans === 'object' && !Array.isArray(ans)) {
            const o = ans as Record<string, unknown>;
            if (o.mulligan === true || o.cancel === true) return true;
            if (Object.keys(o).length === 0) return true; // pure decline
        }
    }
    return false;
}

/** The card/template an offer is "about", resolved from the offering seat's own
 *  view — used for shape examples and MTG cast/activate coverage. */
function primaryTemplateId(view: AnyView, action: GameAction): string | undefined {
    const p = (action.payload ?? {}) as Record<string, unknown>;
    for (const k of ['cardId', 'sourceId', 'permanentId', 'entityId', 'attackerId']) {
        const id = p[k];
        if (typeof id === 'string' && id !== '') {
            const hit = findInView(view, id);
            if (hit?.entityId) return hit.entityId;
        }
    }
    return undefined;
}

// ─── JSON round-trip idempotency (the wire() boundary audit) ─────────────────

function jsonIdempotent(value: unknown): boolean {
    return JSON.stringify(value) === JSON.stringify(JSON.parse(JSON.stringify(value)));
}

// ─── The driver ──────────────────────────────────────────────────────────────

export interface RunOptions {
    stepCap: number;
    /** When true, probe EVERY offer each step for PARITY (thorough, costlier).
     *  When false, only the chosen offer is probed (fast long runs still get
     *  full PARITY on realized moves). Default true. */
    probeAll?: boolean;
    /** REPLAY MODE (repro-harvest): drive from this recorded transcript instead
     *  of the seeded policy — step i submits script[i] (probed first; a scripted
     *  action that is no longer offered or no longer accepted records PARITY).
     *  Every per-step invariant (VISIBILITY, JSON, STALL, decision-information)
     *  still runs; the match ends when the script is exhausted. */
    script?: { seat: string; action: GameAction }[];
}

/** Play one full match through the seat boundary, collecting violations, the
 *  shape census, and coverage. Never touches full truth. */
export function runMatch(harness: GameHarness, seed: string, opts: RunOptions): MatchResult {
    const probeAll = opts.probeAll ?? true;
    const { session, players, deckTemplates } = harness.createSession(seed);
    const rng = new SeededRng(`${seed}#seatfuzz`);
    const seats = new Map<string, SeatHandle<any, any, any, any>>(
        players.map(p => [p, session.seat(p)]),
    );

    const result: MatchResult = {
        game: harness.game, seed, steps: 0, terminal: false, hitStepCap: false,
        stopped: false, violations: [], shapes: new Map(),
        appeared: deckTemplates ?? new Set(), exercised: new Map(),
        submittedTypes: new Set(), transcript: [], finalViews: {},
    };
    const record = (v: Omit<Violation, 'game' | 'seed'>) =>
        result.violations.push({ game: harness.game, seed, ...v });

    // JSON audit on the live seat traffic (every SeatUpdate the host delivers).
    for (const p of players) {
        seats.get(p)!.onEvent((e: SeatEvent<any, any, any, any>) => {
            if (e.kind !== 'update') return;
            for (const [field, val] of [['actions', e.actions], ['view', e.view], ['delta', e.delta], ['cause', e.cause]] as const) {
                if (!jsonIdempotent(val)) {
                    record({ class: 'JSON', step: result.steps, seat: p, detail: `SeatUpdate.${field} is not JSON-idempotent` });
                }
            }
        });
    }

    const censusOffer = (view: AnyView, a: GameAction) => {
        const fp = `${a.type}::${recursiveShape(a.payload ?? {})}`;
        const existing = result.shapes.get(fp);
        if (existing) { existing.count++; return; }
        const tid = primaryTemplateId(view, a);
        result.shapes.set(fp, {
            fingerprint: fp, actionType: a.type, shape: recursiveShape(a.payload ?? {}),
            count: 1, example: { payload: a.payload ?? {}, ...(tid !== undefined ? { templateId: tid } : {}) },
        });
    };

    let step = 0;
    for (; ; step++) {
        if (step >= opts.stepCap) { result.hitStepCap = true; break; }

        // Read the seat boundary. A throw here is a CRASH (enumeration/projection bug).
        let views: Map<string, AnyView>;
        let offers: Map<string, GameAction[]>;
        try {
            views = new Map(players.map(p => [p, seats.get(p)!.view() as AnyView]));
            offers = new Map(players.map(p => [p, seats.get(p)!.actions()]));
        } catch (err) {
            record({ class: 'CRASH', step, detail: `reading seat boundary threw: ${(err as Error).message}` });
            result.stopped = true; result.stopReason = 'crash-reading-boundary'; break;
        }

        // Terminal? (uniform across DSLs: counters.game_over)
        const anyView = views.get(players[0]!)!;
        const over = (anyView as any).counters?.game_over === true;
        if (over) {
            result.terminal = true;
            result.winner = (anyView as any).counters?.winner || undefined;
            break;
        }

        // Census + VISIBILITY over EVERY offer (client must render all of them).
        for (const p of players) {
            const view = views.get(p)!;
            for (const a of offers.get(p)!) {
                censusOffer(view, a);
                const refs: { key: string; id: string }[] = [];
                collectRefIds(a.payload, '', refs);
                for (const { key, id } of refs) {
                    if (!idResolvable(view, id)) {
                        record({ class: 'VISIBILITY', step, seat: p, offer: a,
                            detail: `offer names ${key}='${id}', unresolvable in ${p}'s own view` });
                    }
                }
            }
            // DECISION-INFORMATION invariant (the params arm of VISIBILITY): every
            // entity id a pending choice DOES name in its PARAMS must RESOLVE in the
            // chooser's own redacted view — the "surveiled card invisible" class (a
            // hidden-zone choice whose reveal is missing names a card that is a stub
            // for the chooser). Generic + cross-game: keys off the `…Id`/`…Ids`
            // convention only, so a DSL that names NO ids engages nothing (naming is
            // a per-DSL convention — MTG's; resolvability is the invariant). Params
            // are authored by postChoice, never machine-enumerated, so this is immune
            // to the genericChoiceAnswers soup. A template that DELIBERATELY names ids
            // the chooser cannot see declares an opt-out (`blindIds` on its def →
            // harness.blindChoiceTemplates): skipped here, REPORTED by the conformance
            // test off the def (never silent). No template declares it today.
            const pendingChoices = (view.fields as Record<string, unknown>).pending_choices;
            for (const c of Array.isArray(pendingChoices) ? pendingChoices : []) {
                const choice = c as { entityId?: string; counters?: Record<string, unknown> } | null;
                if (!choice || choice.entityId === undefined) continue; // hidden stub — not this seat's decision
                if (choice.counters?.chooser !== p) continue; // only the seat that must answer it
                if (harness.blindChoiceTemplates?.has(choice.entityId)) continue; // declared, reported opt-out
                const refs: { key: string; id: string }[] = [];
                collectRefIds(choice.counters, '', refs);
                for (const { key, id } of refs) {
                    if (!idResolvable(view, id)) {
                        record({ class: 'VISIBILITY', step, seat: p,
                            detail: `choice '${choice.entityId}' param names ${key}='${id}', invisible in the chooser ${p}'s own view` });
                    }
                }
            }
        }

        // STALL: no seat has any offer while the game is live.
        const flat: { seat: string; action: GameAction }[] = [];
        for (const p of players) for (const a of offers.get(p)!) flat.push({ seat: p, action: a });
        if (flat.length === 0) {
            record({ class: 'STALL', step, detail: 'no seat has any offer but the game is not over' });
            result.stopped = true; result.stopReason = 'stall'; break;
        }

        // PARITY: every offer must dispatch cleanly (probe = host dry-run on the
        // round-tripped action). Build the submittable set as we go.
        // probe() may THROW (a reducer bug the dry-run trips) rather than return a
        // rejection string; per this driver's contract every fault is a STRUCTURED
        // repro, never a propagated throw, so a throw is recorded as CRASH and the
        // offer treated as non-submittable (it can't be safely realized).
        const safeProbe = (seat: string, action: GameAction): { err: string | null } | { crash: string } => {
            try { return { err: seats.get(seat)!.probe(action) }; }
            catch (e) { return { crash: (e as Error).message }; }
        };
        const submittable: { seat: string; action: GameAction }[] = [];
        if (probeAll) {
            for (const { seat, action } of flat) {
                const r = safeProbe(seat, action);
                if ('crash' in r) record({ class: 'CRASH', step, seat, offer: action, detail: `probe threw: ${r.crash}` });
                else if (r.err) record({ class: 'PARITY', step, seat, offer: action, detail: `offered but probe rejected: ${r.err}` });
                else submittable.push({ seat, action });
            }
        }

        // Choose a move. SCRIPT MODE: follow the recorded transcript verbatim
        // (every loop iteration below this point submits exactly once, so the
        // submitted count always equals `step` — script[step] is the next entry).
        // LIVE MODE: with p=0.7 prefer a NON-pass move (so the board develops
        // and cards get cast); else uniform over all. Deterministic either way.
        let chosen: { seat: string; action: GameAction };
        if (opts.script) {
            if (step >= opts.script.length) break; // transcript exhausted — normal end
            chosen = opts.script[step]!;
            const stillOffered = flat.some(o => o.seat === chosen.seat
                && JSON.stringify(o.action) === JSON.stringify(chosen.action));
            if (!stillOffered) {
                record({ class: 'PARITY', step, seat: chosen.seat, offer: chosen.action,
                    detail: 'replayed transcript action is no longer among the seat\'s offers' });
            }
        } else {
            const pool = probeAll ? submittable : flat;
            if (pool.length === 0) {
                // every offer failed PARITY — a deadlock the client can't escape.
                result.stopped = true; result.stopReason = 'all-offers-illegal'; break;
            }
            const meaningful = pool.filter(o => !isLowValueOffer(o.action, harness.passActionTypes));
            const bucket = (meaningful.length > 0 && rng.float() < 0.7) ? meaningful : pool;
            chosen = rng.pick(bucket);
        }

        // When not probing all (or replaying a script), probe the chosen move
        // for PARITY now.
        if (!probeAll || opts.script) {
            const r = safeProbe(chosen.seat, chosen.action);
            if ('crash' in r) {
                record({ class: 'CRASH', step, seat: chosen.seat, offer: chosen.action, detail: `chosen offer probe threw: ${r.crash}` });
                result.stopped = true; result.stopReason = 'crash-on-probe'; break;
            }
            if (r.err) {
                record({ class: 'PARITY', step, seat: chosen.seat, offer: chosen.action, detail: `chosen offer probe rejected: ${r.err}` });
                result.stopped = true; result.stopReason = 'chosen-offer-illegal'; break;
            }
        }

        // Coverage: record what this move casts/activates (from the seat's view).
        const tid = primaryTemplateId(views.get(chosen.seat)!, chosen.action);
        if (tid) {
            const set = result.exercised.get(tid) ?? new Set<string>();
            set.add(chosen.action.type); result.exercised.set(tid, set);
        }
        result.submittedTypes.add(chosen.action.type);
        result.transcript.push(chosen);

        // Submit through the seat. A synchronous throw is a CRASH (reducer bug).
        try {
            seats.get(chosen.seat)!.submit(chosen.action);
        } catch (err) {
            record({ class: 'CRASH', step, seat: chosen.seat, offer: chosen.action,
                detail: `submit threw: ${(err as Error).message}` });
            result.stopped = true; result.stopReason = 'crash-on-submit'; break;
        }
    }

    result.steps = step;
    // The replay-gate comparison surface: each seat's final redacted view.
    // (A boundary crash was already recorded above; don't let it mask the run.)
    try {
        for (const p of players) result.finalViews[p] = JSON.stringify(seats.get(p)!.view());
    } catch { /* CRASH already recorded */ }
    return result;
}
