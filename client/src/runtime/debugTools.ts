// ─── Debug tooling: scenario injection + telemetry ───────────────────────────
// The client is a debug/test bench first — these are always compiled in.
//
// SCENARIO INJECTION: everything is local, so the host's initial state is ours
// to craft. A Scenario is a JSON override applied to the RAW (pre-settle)
// state right before the LocalMatchSession is created: the match is built
// normally (decks stocked, heroes seated, counters initialized), then the
// scenario overwrites just what it names — "hand is two Hammers, board has a
// Wisp, 10 mana" — and clears the pending mulligan choices so play starts
// immediately. playerView redaction still applies afterwards; this only
// shapes the truth the host starts from.
//
// Ways in:
//   • URL: ?scenario=<name> loads JSON from localStorage['cgc-scenario-<name>']
//   • console: __game.debugSaveScenario('name', {...}) stores one;
//     __game.debugLoadScenario({...}) restarts the match with it applied.
//
// CAVEATS a scenario author must know:
//   • Battlefield-staged entities SKIP enter-the-battlefield registration —
//     their triggers/modifiers/shields are NOT in state.effects. Stage cards
//     in HAND (plus lands to pay with) and cast them when the ability must
//     actually work; stage on the battlefield only for inert board presence.
//   • Staged floating mana is emptied on the first phase entry (CR 500.4
//     and HS equivalents) — stage untapped lands / counters instead.
//
// TELEMETRY: every human intent, host update (cause + full delta), rejection
// and error is recorded in a ring buffer AND printed to the console with the
// full post-update view. When something goes wrong: copy(__game.debugDump())
// and hand over the string — seed + scenario + the action log reproduce the
// match deterministically.

import type { GameAction, GameDefinition } from '@cardinal/engine/engine/types.js';

// ─── Scenario ────────────────────────────────────────────────────────────────

/** A field entry: a bare template id, or a partial instance whose `entityId`
 *  names the template (extra keys — counters, owner, … — override). */
export type ScenarioEntry = string | Record<string, unknown>;

export interface Scenario {
  /** fieldId → per-player arrays (or one flat array for global fields).
   *  Named fields are REPLACED wholesale for the players they mention. */
  fields?: Record<string, Record<string, ScenarioEntry[]> | ScenarioEntry[]>;
  /** counterId → value, or per-player map (merged key-by-key). */
  counters?: Record<string, unknown>;
  /** Shallow-merged over turnState (activePlayerId, phaseId, …). */
  turnState?: Record<string, unknown>;
  /** Clear pending choices so the game starts at once (default true). */
  clearChoices?: boolean;
  /** Seed the pre-redaction reveal store so hidden-zone entities (a library the
   *  chooser is searching) become visible to specific seats — mirrors the
   *  revealEntity a real search/surveil posts, which seat redaction then honours.
   *  Each entry names an INSTANCE id + who may see it. */
  reveals?: { entityId: string; toPlayers: string[] | 'all' }[];
}

let mintSeq = 0;

/** Template id/partial → full serializable instance (non-function template
 *  props copied under it — the same shape hydration produces). */
function instantiate(
  dsl: GameDefinition<any, any, any, any>,
  entry: ScenarioEntry,
  fieldId: string
): Record<string, unknown> {
  const partial: Record<string, unknown> = typeof entry === 'string' ? { entityId: entry } : { ...entry };
  const templateId = partial.entityId as string | undefined;
  const def = templateId ? dsl.cards?.[templateId] : undefined;
  if (templateId && !def) throw new Error(`Scenario: unknown template '${templateId}'`);
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(def ?? {})) {
    if (key === 'id') continue;
    const val = (def as Record<string, unknown>)[key];
    if (typeof val !== 'function') out[key] = val;
  }
  Object.assign(out, partial);
  out.id ??= `dbg_${fieldId}_${mintSeq++}`;
  return out;
}

/**
 * Apply a scenario to a raw (pre-settle, unfrozen) state. Returns a new
 * state; the input is not mutated. Generic: no game knowledge beyond the
 * state shape — what the entries MEAN is the DSL's business, exactly like a
 * test fixture.
 */
export function applyScenario<S>(dsl: GameDefinition<any, any, any, any>, raw: S, scenario: Scenario): S {
  // JSON round-trip, NOT structuredClone: hydrated instances carry nested
  // function baggage (triggers/choices maps copied off the card defs) that
  // structuredClone rejects. JSON drops them — the exact semantics the
  // session wire applies to every view, and behavior lookups go through the
  // DSL's defs by entityId, never through instance copies.
  // (Also: the concrete per-game state interfaces don't carry index
  // signatures — work over the structural shape, hand back the caller's type.)
  const next = JSON.parse(JSON.stringify(raw)) as {
    fields: Record<string, unknown>;
    counters: Record<string, unknown>;
    turnState: Record<string, unknown>;
  };

  for (const [fieldId, value] of Object.entries(scenario.fields ?? {})) {
    if (Array.isArray(value)) {
      (next.fields as Record<string, unknown>)[fieldId] = value.map(e => instantiate(dsl, e, fieldId));
    } else {
      const target = ((next.fields as Record<string, unknown>)[fieldId] ??= {}) as Record<string, unknown>;
      for (const [pid, entries] of Object.entries(value)) {
        target[pid] = entries.map(e => instantiate(dsl, e, fieldId));
      }
    }
  }

  for (const [counterId, value] of Object.entries(scenario.counters ?? {})) {
    const existing = (next.counters as Record<string, unknown>)[counterId];
    if (value !== null && typeof value === 'object' && existing !== null && typeof existing === 'object') {
      Object.assign(existing as Record<string, unknown>, value); // per-player map: merge keys
    } else {
      (next.counters as Record<string, unknown>)[counterId] = value;
    }
  }

  Object.assign(next.turnState, scenario.turnState ?? {});

  // Seed the reveal store (pre-redaction) so a searched library is visible to
  // the chooser, exactly as a real revealEntity would make it.
  if (scenario.reveals) (next as { reveals?: unknown }).reveals = scenario.reveals;

  // Skip pregame decisions (mulligans) unless the scenario stages its own.
  if ((scenario.clearChoices ?? true) && !(scenario.fields && 'pending_choices' in scenario.fields)) {
    if ('pending_choices' in next.fields) {
      next.fields.pending_choices = [];
    }
  }

  return next as unknown as S;
}

/** Resolve the ?scenario= URL param to a Scenario (localStorage-backed). */
export function scenarioFromUrl(params: URLSearchParams): Scenario | undefined {
  const name = params.get('scenario');
  if (!name) return undefined;
  const rawJson = localStorage.getItem(`cgc-scenario-${name}`);
  if (!rawJson) {
    console.warn(`[cgc] no scenario '${name}' — save one with __game.debugSaveScenario('${name}', {...})`);
    return undefined;
  }
  try {
    return JSON.parse(rawJson) as Scenario;
  } catch (e) {
    console.warn(`[cgc] scenario '${name}' is not valid JSON:`, e);
    return undefined;
  }
}

// ─── Telemetry ───────────────────────────────────────────────────────────────

export interface DebugLogEntry {
  /** ms since match boot */
  t: number;
  kind: 'boot' | 'intent' | 'update' | 'rejected' | 'error' | 'note' | 'terminated';
  data: unknown;
}

/**
 * Ring buffer of everything that crossed the seat boundary, newest last.
 * `dump()` emits the forensic bundle: seed + scenario + the full ordered log
 * (intents and update deltas) — enough to replay the match deterministically.
 */
export class DebugLog {
  private entries: DebugLogEntry[] = [];
  private readonly t0 = performance.now();
  private readonly max = 1000;

  constructor(private header: Record<string, unknown>) {
    this.record('boot', header);
  }

  record(kind: DebugLogEntry['kind'], data: unknown): void {
    this.entries.push({ t: Math.round(performance.now() - this.t0), kind, data });
    if (this.entries.length > this.max) this.entries.splice(0, this.entries.length - this.max);
  }

  get history(): readonly DebugLogEntry[] {
    return this.entries;
  }

  /** The copy-paste forensic bundle. `tail` is the live state to append. */
  dump(tail: Record<string, unknown>): string {
    return JSON.stringify({ ...this.header, ...tail, log: this.entries }, null, 1);
  }
}

/** Console print for one host update — the full objects, browsably. */
export function logUpdate(game: string, cause: unknown, update: { delta?: GameAction[]; view?: unknown; actions?: GameAction[] }): void {
  const causeType = (cause as { type?: string } | undefined)?.type ?? String(cause ?? 'initial');
  console.log(`[cgc:${game}] update ← ${causeType}`, {
    cause,
    delta: update.delta,
    view: update.view,
    actions: update.actions,
  });
}
