# Card Game Engine Specification & DSL Guide

This document outlines the architecture, state lifecycle, and schema of the Headless Card Game Engine. It serves as a guide for implementing new card games using the engine's Domain-Specific Language (DSL).

## A note on "DSL": today's API, tomorrow's description language

The north star is an engine that can take a *description* of a game's rules and cards and enforce it. Today, "DSL" means something narrower — **TypeScript written against the engine's API** — and that is deliberate sequencing, not a contradiction of the goal.

A language is extracted from usage, not invented ahead of it. Every field in a declarative schema is a frozen opinion about which axes of variation matter, and those axes are only discovered by writing games against the API and watching which shapes repeat. A JSON rules format designed against one validated game would encode that game's silhouette (two players, one board, attack/health, mana) into the schema itself — and schema is the most expensive place to be wrong, because descriptions written against it become load-bearing.

The declarative layer is expected to **precipitate rather than be designed**, and it is already happening where patterns have stabilized: `scarlet_crusader: { cost: 3, baseAttack: 3, baseHealth: 1, divineShield: true }` is a string key-value description that would survive JSON serialization today, and the `triggers`/`modifiers`/replacement maps are mostly data with behavior hanging off keys. Meanwhile `gameActions` like `DECLARE_ATTACK` are pure code. That gradient — cards mostly data, game actions mostly code — is the natural DSL frontier. The description language is not a cliff to cross but a **promotion process**: a shape earns a schema entry once it has recurred enough times across **at least two games**. Mature systems all land in the same place anyway — a declarative layer for the ~90% of cards that fit patterns, and an escape hatch to code for the rest.

Deferring the description language does not mean neglecting it. One invariant keeps the option cheap, and the codebase already enforces it: **data references behavior by key, never by closure.** An `Effect` carries `key: 'divine_shield'` into a registry — never a function; hydrated instances strip functions (§2.3); replacement/trigger/modifier behaviors are all key-addressed maps. Guard this in review: a hook that captures ambient state in a closure, an effect that stores a callback, or identity-based semantics that can't round-trip through JSON silently erodes the future. Held to, the eventual description language becomes a thin **compiler frontend that lowers descriptions onto today's API**, with the API remaining the single source of semantic truth — rather than a second semantics that drifts from the engine's actual behavior.

---

## 1. Core Architecture

The engine is designed as a **headless, pure-state TS/JS library** with a single runtime dependency (`seedrandom`, the deterministic PRNG behind seed+nonce draws) that can run natively in any JavaScript runtime (browser, Node.js, Web Workers, etc.). 

It operates entirely using pure functions on three main concepts:
1. **`GameState<TCounters, TFields, TCardDef, TEntityDef>`**: A plain, immutable state tree that contains the entire game state, parameterized for compile-time type safety.
2. **`createGameState(dsl, seed, numPlayers, setupConfig)`**: A pure initialization function that builds the structural skeleton (counters, empty fields, turn state) and then runs the DSL's `setup.onSetup` transform on it, returning the game FULLY SET UP with the clock not started. The `seed` is required — the engine never manufactures its own entropy, so the caller supplies it (e.g. `crypto.randomUUID()`, a server-assigned seed, or a fixed seed for tests/replay). It is persisted on the state, making the whole game deterministically replayable from `seed` + the action log. The optional `setupConfig` is an opaque per-player input (keyed by playerId) handed straight to `onSetup` as an argument — **it never touches state**, so there is nothing to clean up or redact. **Decks are not an engine concept** — a deck is just a field of entities the DSL builds: raw decklists ride `setupConfig` (by convention `{ [pid]: { decks: { [deckName]: templateIds } } }`), and each DSL's `onSetup` hydrates them into instances via the shared `hydrateDecks` helper (`dsls/shared.ts`, deterministic ids `<player>_<deck>_card_<n>`), shuffles (the engine's seeded `shuffle` primitive — deterministic in seed+nonce, never client-side), and deals. Deck legality is likewise game-module territory: exported validators (`validateHearthstoneDeck`, `validateMtgDeck`), enforced opt-in at the host boundary (`buildHearthstoneState({validateDecks: true})`).
3. **`settleState(dsl, state)`**: A pure function that starts the game clock on a fully-set-up raw state: journals `GAME_SETUP`, runs the setup→play gate, resolves turn overrides, fires the starting phase's `onEnter` hook, and settles auto-advancements. (The DSL's `onSetup` already ran inside `createGameState`.)
4. **`dispatch(dsl, state, action)`**: A pure transition reducer function that takes an action and the current state. It guards the root action, then drains a flat FIFO action queue — eliminating recursive mid-execution nested dispatches — and returns the next immutable state, the previous state, and the ordered delta log of all actions resolved during the cycle.

### Immutability & The Command-Sourcing Reducer Pattern
To support AI simulations (like MCTS), time-travel debugging, and undo/redo, the state transitions are **strictly pure and immutable**. 

The engine uses a **100% pure command-sourcing / functional reducer architecture**:
1. **DSL Actions/Hooks**: Are strictly read-only and return arrays of enqueued `GameAction` intents (`(state, action) => GameAction[]`).
2. **Engine Actions**: Are pure state-to-state reducers (`(state, action, dsl) => State`) defined in the `engineActionRegistry` that return shallow-copied states.
3. **Dispatch/Settle**: Thread the state sequentially through the actions queue: $\text{State}_{n+1} = \text{Reducer}(\text{State}_n, \text{Action})$.
4. The previous state is returned unchanged as `previousState` without requiring any cloning overhead.
5. The resulting state is recursively frozen (`deepFreeze`) to prevent future modifications.

---

## 2. DSL Schema & Type Safety

By parameterizing `GameDefinition` and `GameState` with generic types for `TCounters`, `TFields`, `TCardDef`, and `TEntityDef`, the engine provides complete compile-time autocomplete and type checking inside DSL rule definitions.

```typescript
export interface GameDefinition<
    TCounters extends Record<string, any>,
    TFields extends Record<string, any>,
    TCardDef,
    TEntityDef
> {
    counters: CounterDefinition[];
    fields: FieldDefinition[];
    phases: Record<string, PhaseDefinition<TCounters, TFields, TCardDef, TEntityDef>>;
    turns: Record<string, TurnDefinition>;
    gameActions: Record<string, GameActionDefinition<TCounters, TFields, TCardDef, TEntityDef>>;
    initialTurnId?: string;
    initialPhaseId?: string;
    resolveTurn?: (state: GameState<TCounters, TFields, TCardDef, TEntityDef>, playerId: string) => ResolvedTurn;
    cards?: Record<string, TCardDef>;
    entities?: Record<string, TEntityDef>;
    cardTypes?: Record<string, Partial<TCardDef>>;
    setup?: {   // the setup→play gate (see §3, §15)
        // build the starting world (deck hydration/deal) — an UNLOGGED pure transform
        onSetup?: (state: GameState<TCounters, TFields, TCardDef, TEntityDef>, setupConfig?: Record<string, unknown>) => GameState<TCounters, TFields, TCardDef, TEntityDef>;
        // false ⇒ the settled game RESTS at the reserved 'setup' phase (clock not started)
        shouldAdvance?: (state: GameState<TCounters, TFields, TCardDef, TEntityDef>) => boolean;
    };
    onStateSettled?: (state: GameState<TCounters, TFields, TCardDef, TEntityDef>, recentActions: GameAction[]) => GameAction[];
    // "if X would happen, instead Y" — the replacement-interception seam (§6)
    replaceAction?: (state: GameState<TCounters, TFields, TCardDef, TEntityDef>, action: GameAction) => ReplacementResult | null;
    // per-viewer presentation layers for face-down / morph entities (§10)
    presentationLayers?: (state: GameState<TCounters, TFields, TCardDef, TEntityDef>, entity: HydratedEntity<TCardDef>) => EntityLayer[] | undefined;
}
```

### 2.1 Counters
Counters track numerical values, player references, or string/boolean states.

*   `id`: Unique identifier (e.g., `'health'`, `'priority'`).
*   `type`: `'number' | 'player' | 'string' | 'boolean'`.
*   `initialValue`: The starting value, taken LITERALLY — the engine interprets no sentinels. A `player`-typed counter that should start at "the first player" initializes to a placeholder (`''`) and is bound to a real id by the DSL's `onSetup` (which receives the built skeleton with `state.players` in hand): turn order is game policy, not engine knowledge.
*   `perPlayer`: 
    *   If `false` (global counter): Stored as `state.counters[id] = value`.
    *   If `true` (per-player counter): Stored as a dictionary `state.counters[id][playerId] = value`.

`MODIFY_COUNTER`'s `add` operation is RELATIVE and leans on JS `+` directly:
a `number` counter sums, a `string` counter CONCATENATES (canonical, not
incidental). The append exists so cumulative string state (e.g. a mana-pool
pip string) obeys the simultaneity law like numbers do — two sibling `add`s
computed against one snapshot both land, where absolute `set`s would clobber
(§4.1a). The reducer supplies the type-correct identity for an unset counter
(`''`/`0`) and throws loudly when the value's runtime type doesn't match the
counter's declared type, or on `add` to a `boolean`/`player` counter. Note
the asymmetry: `MODIFY_ENTITY_COUNTER`'s `add` remains numeric-only.

### 2.2 Fields
Fields define locations where cards or other entities reside (e.g., hand, deck, battlefield).

*   `id`: Unique identifier (e.g., `'graveyard'`).
*   `isOrdered`: If `true`, the zone operates like a stack/queue (order matters, e.g. a deck or MTG stack).
*   `perPlayer`: If `true`, each player gets their own isolated instance of this field (e.g. `'hand'`), otherwise it is global (e.g. `'battlefield'`).
*   *State Structure:*
    *   Global fields: `state.fields[id] = []`.
    *   Player fields: `state.fields[id][playerId] = []`.

### 2.3 Hydration & Serializability (No-Function Rule)
To support clean serializability and state preservation, **no functions can exist inside the state object**.
* Hydrated cards and entities are constructed as pure data instances of type `HydratedEntity<TDef>` where:
  ```typescript
  export type HydratedEntity<TDef> = {
      id: string;      // Unique instance ID
      entityId: string; // Template ID (maps to cards or entities map in GameDefinition)
  } & TDef;
  ```
* During hydration, the engine copies all data fields from the DSL template but automatically strips any template-level functions.
* When executing state transitions (like playing a card or dealing damage), the engine looks up the static definition from the DSL's template using the entity's `entityId` to execute its code.

### 2.4 Generic Non-Card Entities
For games that use custom non-card entities (like Heroes in Hearthstone or Totems on the battlefield), the DSL provides an `entities` configuration:
* Defined as `entities` in the `GameDefinition` as a `Record<string, TEntityDef>`.
* Hydrated in the game state as a `HydratedEntity<TEntityDef>` (where `entityId` maps to a key in `dsl.entities`).
* Keeps templates for non-card entity behaviors (like armor reduction or damage mitigation hooks) completely separate from standard playable card templates.

### 2.5 Card Types Prototype Registry
To share common behaviors across cards of the same classification (e.g. `'spell'`, `'minion'`, `'creature'`), the DSL provides a prototype registry:
* Defined as `cardTypes` in the `GameDefinition` as a `Record<string, Partial<TCardDef>>`.
* Individual card definitions can declare a `type` matching a key in `cardTypes` to inherit its default behavior hooks, and override any property (such as custom `resolvePlay` or stats).
* **Multi-type cards**: a def may declare `types: ['artifact', 'creature']` (primary first) instead of a scalar `type`. `getBehaviorByTemplateId` merges each named prototype in DECLARATION ORDER, with the card's own def spread LAST — so later types override earlier ones and the def overrides them all. Scalar `type` is the single-type shorthand for the same merge (`[type]`); each DSL picks one convention and keeps to it (HS/GA use scalar `type`, MTG uses `types`).
* **No Class Inheritance**: Merging is executed via plain object spread inside the engine utility `getBehaviorByTemplateId` — THE primary entry point, and MEMOIZED per `(dsl, templateId)` (the hottest lookup in the system). `getCardBehavior(dsl, card)` is the thin instance wrapper that resolves via the instance's `entityId`.

```typescript
// Exported engine utilities
const behavior = getBehaviorByTemplateId(dsl, templateId); // by template id (memoized)
const same     = getCardBehavior(dsl, card);               // instance wrapper
```

---

## 3. Game State Lifecycle

```
[ Game Definition (DSL) ]
         │
         ▼
 1. createGameState(dsl, seed, numPlayers, setupConfig)
         ├─► builds the structural skeleton (counters, empty fields, turnState)
         ├─► dsl.setup.onSetup(skeleton, setupConfig) ──► DSL hydrates decks
         │      (shared hydrateDecks helper), shuffles, deals, distributes
         │      entities purely — an UNLOGGED transform (no journal entries).
         │      setupConfig is a plain argument; it NEVER rides the state.
         │      (may also seed setup decisions, e.g. pending mulligan choices)
         ▼
    [ RAW state: fully set up, clock not started ]
         ▼
 2. settleState()
         ├─► THE SETUP→PLAY GATE: dsl.setup?.shouldAdvance(state)?
         │      false ──► REST at reserved phaseId 'setup' (no clock: no
         │                resolveTurn/START_TURN/onEnter). Later, the dispatch
         │                whose settled state satisfies the gate runs beginPlay
         │                below — its delta carries the entire game start.
         ├─► beginPlay: resolveTurn() ──► Sets starting turnId & phaseId
         │             initialPhase.onEnter() ──► returns actions
         ├─► evaluatePhaseAdvancement() (Auto-skips untap/auto phases, applying actions)
         ├─► deepFreeze()
         ▼
    [ Game Settles into initial state ]
         │
         ├─────────────────────────────────────────┐
         ▼ (Player Inputs action)                  ▼ (Engine Internal)
 3. dispatch(state, action)               dispatch(state, MOVE_TO_NEXT_PHASE)
         │                                         │
         ▼ (Check Guard)                           ▼
    Approved? ──No──► [Return Error]         advancePhase()
         │                                         │
         Yes                                       ├─► Current phase.onExit() (returns actions)
         ▼                                         ├─► Update activePlayer/phaseId purely
     execute() (returns actions)                   ├─► Next phase.onEnter() (returns actions)
         │                                         ▼
         └─────────────────► evaluatePhaseAdvancement() (Auto-skips & applies actions)
                                   │
                                   ▼
                             [deepFreeze()] ──► [Return new frozen state]
```

### 3.1 Phase successor routing & detached phases

A phase may declare `next(state) => phaseId | null` (`PhaseDefinition.next`,
`types.ts`). `advancePhase` consults it on EVERY advance BEFORE the turn's
phase-order index math: a non-null result is an IN-TURN transition to that
phase — no `END_TURN`/`START_TURN` bookkeeping runs, even when advancing from
the last phase in the turn's list — while `null` falls back to the default
phase-order successor. The hook is static rules text; its inputs are ordinary
counters/fields written by executes (it never mutates state).

This enables **DETACHED phases**: phases declared in `dsl.phases` but absent
from every turn's phase list, reached and unwound purely by routing. They model
re-entrant subroutines — Grand Archive's combat steps and MTG's extra-combat
routing are the consumers. Two guardrails: a detached phase that advances
without a route (nowhere in a phase list, no `next`) throws rather than
silently wedging, and routing cycles are caught by the auto-advance bound in
`advancePhase`.

---

## 4. Play Actions & The Action Queue (UI Event Logging)

To support rich UI animations (e.g. visualizing a spell card being played, then showing subsequent damage impacts sequentially), the engine uses a flat FIFO action queue rather than recursive nested dispatch calls.

**THE REDUCER CLOCK-INDEPENDENCE INVARIANT: engine reducers never read
`turnState`.** A reducer's output is a function of the payload and the state
the payload NAMES (the entity being moved must exist — referential, checked
loudly), never of ambient context the payload doesn't name. Per-player
addressing is always explicit payload data: there is no active-player
fallback anywhere in the reducer registry, because a queued action resolving
after a turn/phase boundary must not silently retarget (emit-time intent vs
apply-time context). A DSL wanting "default to the active player" ergonomics
supplies it at EMIT time in its writes facade, where the author's state is
the state. Only the phase machinery — whose entire job is the clock — reads
and writes `turnState`. Enforced by `src/tests/engine-invariants.test.ts`.

### 4.1 The Drain-Loop Dispatch Model

The engine's `dispatch` function flattens the execution tree using an explicit queue:
```typescript
execute: (state: GameState, action: GameAction) => GameAction[];
```

**Why a queue instead of recursive calls?** Direct recursion caused two game-breaking bugs:
1. **APNAP / Simultaneous Trigger Bug**: If two cards trigger on the same event (e.g. a board wipe), the first trigger would fully resolve before the second even announced itself. A proper APNAP system requires all triggers to be *gathered first*, then *drained in order*.
2. **Nested Phase Advancement Bug**: `evaluatePhaseAdvancement` was called after each nested action. A nested `DAMAGE_TARGET` could satisfy `shouldAdvance` and mutate the active phase *while the parent `PLAY_CARD` execute block was still on the call stack*, leaving the game in a corrupted state.

**How the queue works:**
```
dispatch(PLAY_CARD)
  1. Guard PLAY_CARD on immutable state → pass
  2. queue = [PLAY_CARD]
  3. Drain loop:
       dequeue PLAY_CARD → execute() → returns [DAMAGE_TARGET]
       dequeue DAMAGE_TARGET → guard on draft → execute() → returns engine actions
       queue empty
  4. evaluatePhaseAdvancement() called ONCE here
  5. deepFreeze → return
```

**Key semantics:**
* `execute(state, action)` returns a list of actions to enqueue — it never mutates state or calls dispatcher functions.
* All sibling triggers from a single parent are collected before any of them resolve.
* Phase advancement runs exactly once per `dispatch` call, after the queue is empty — mid-action phase transitions are impossible.
* **Delta log**: Every action is appended to `delta` in the order it dequeues (FIFO), giving UIs a perfect chronological event sequence to animate.

### 4.1a DISPATCH SEMANTICS: serial application, snapshot computation, and THE SIMULTANEITY LAW

This section is the mental model for everything that happens inside one
`dispatch` call. Two review cycles' worth of bugs — under-drawing, stale
latches, colliding ids, lost damage — were all the SAME misunderstanding, so
the model is worth stating precisely.

#### The lifecycle of a dispatch

Every dispatch runs this pipeline, strictly in order, exactly once:

1. **Root guard** — the player's action is validated against the immutable
   pre-state (`origin: 'external'`). Rejection returns `{error, unchanged}`.
2. **The drain** — a FIFO queue starting with the root action. Each dequeued
   action is (a) offered to `replaceAction`, (b) applied via its engine
   reducer, or (c) executed as a DSL action whose returned intents are
   APPENDED to the queue (guards re-run as `'internal'`; a rejection fizzles,
   marked in the delta). Bounded by `MAX_DRAIN_ACTIONS`.
3. **The settle fixpoint** — `onStateSettled(state, recentActions)` runs with
   the slice of the delta it hasn't seen; whatever it returns is drained; the
   loop repeats until it returns nothing. State-based actions, effect sweeps,
   and trigger firing live here.
4. **The setup→play gate** (§15) — if the settled state is still resting at the
   reserved `'setup'` phase and NOW satisfies `setup.shouldAdvance`, `beginPlay`
   runs here: `resolveTurn` seats the first player, the starting phase's
   `onEnter` fires, and the clock starts — so THIS delta carries the entire game
   start. On every later dispatch the state is past `'setup'` and this is a no-op.
5. **Phase advancement** — evaluated ONCE, after the settle loop: while the
   current phase's `shouldAdvance` holds, advance (onExit → turn bookkeeping →
   the `MOVE_TO_NEXT_PHASE` marker → onEnter), draining each advance fully.
6. **Post-advance settle** — one more state-based fixpoint for conditions the
   phase-entry hooks created. (Deliberate asymmetry: no re-advancement after
   this settle — a choice posted here holds the phase via `shouldAdvance` on
   the NEXT dispatch.)
7. **Freeze** — the result is deep-frozen (structural sharing makes this
   O(changed nodes)) and returned with the complete delta journal.

#### Serial application, snapshot computation

Nothing in this engine ever applies concurrently. Every reducer runs one at a
time, in deterministic order — **application is always serial**. "Simultaneity"
is a property of *computation timing*, not application: when one `execute` (or
one settle pass of trigger handles) produces several actions, all of them were
**computed against the same snapshot** — none of their computations saw a
sibling's outcome, even though their applications will land one after another.

So every action in the system lives a two-phase life: *computed at a snapshot,
applied serially later.* The gap between those phases is where every
simultaneity bug lives. There are exactly three places the gap opens:

1. **Siblings** — the actions one `execute` returns.
2. **A settle pass** — all trigger handles in one `collectTriggerFirings` pass
   run against the same settled state (deliberately: every death trigger must
   see the same pre-wipe world, and APNAP must GATHER all firings before any
   applies).
3. **Deferred groups** — actions computed at fire time but enqueued later
   (`order_triggers` continuations, choice resolutions). The snapshot they
   were computed against can be several dispatches old by the time they apply.

This design is load-bearing, not accidental: batch semantics are what make
mutual combat kills, board wipes, the look-back rule, and gather-then-order
trigger handling CORRECT. Do not "fix" it by applying eagerly.

#### THE LAW and its constructions

**An action that depends on a sibling's outcome must not be a sibling** —
dependence must be expressed as sequence (a continuation), and anything that
must be unique or cumulative across one snapshot must not be derived from that
snapshot alone. The law is enforced BY CONSTRUCTION at each leak point; use
the matching construction instead of hand-rolling:

| You need… | Use | Never |
|---|---|---|
| N dependent steps (draw N, escalating fatigue) | a **continuation chain** — each action enqueues its successor (`DRAW_CARD count`, `GENERATE_RANDOM then`) | N siblings |
| cumulative counter math | **relative `add`** writes | absolute `set` computed from snapshot state |
| unique ids for mints | `mintFromSeq` offsets within ONE execute; the **required `uniq` param** on `mintAbilityOnStack`/`postChoice` across firings (a trigger handle passes its firing `index`; a resolution passes its instance id) | two snapshot reads of `entity_seq` |
| a threshold / Nth-time / once-per-X condition | an **ordinal event** computed where the event is EMITTED (`CARD_DRAWN { ordinal }`) | a latch counter read at fire time — every firing in the pass reads it stale |

And the **backstops**: `PLACE_ENTITY` and `ADD_EFFECT` reject duplicate
ids/instanceIds at application time with a loud error. A simultaneity bug that
slips past every construction becomes an immediate throw pointing at this
section — never silent corruption (the failure mode that let one SUBMIT_CHOICE
erase two pending choices).

One residual convention (not yet construction): deferred groups replay raw
engine primitives with no guard-fizzle net, so trigger handles that mint must
stay defensive — re-check `findEntity` inside the minted ability's resolve —
or emit guarded DSL actions instead of bare primitives.

(Provenance: the law was extracted from a real bug family across two review
cycles — Arcane Intellect drew 1 of 2, fatigue didn't escalate, batched hero
hits overwrote each other, two Swiftspears' prowess minted one id, two Nemesis
reflections shared one choice, and Faerie Mastermind's latch double-fired.
Every one was the same two-phase gap in a different costume.)

### 4.2 Card Playing & Spell Resolution Workflow
Standard playable cards are resolved in the Hearthstone DSL using the following pattern:

1. **Card Template Hooks:** Define target constraints and spell resolution hooks on the card template itself:
```typescript
const cards = {
    fireball: {
        id: "fireball",
        name: "Fireball",
        cost: 4,
        type: "spell",
        validateTarget: (state, target) => {
            const loc = findEntity(state, target.id);
            if (!loc) return "Target not found";
            if (loc.fieldName !== "hero" && loc.fieldName !== "battlefield") {
                return "Can only target heroes or minions.";
            }
            return true;
        },
        resolveEffect: (state, instance, actingPlayerId, target) => {
            if (target) {
                return [{
                    type: "DAMAGE_TARGET",
                    payload: { targetId: target.id, amount: 6 }
                }];
            }
            return [];
        }
    }
};
```

2. **Generic `PLAY_CARD` Game Action:** Handles cost checking, pays the cost, moves the card out of hand, and invokes the template's `resolvePlay` hook:
```typescript
const gameActions = {
    PLAY_CARD: {
        id: "PLAY_CARD",
        guard: (state, action) => {
            const { cardId, targetId } = action.payload;
            const hand = state.fields.hand[action.playerId];
            const card = hand.find(c => c.id === cardId);
            const cardDef = dsl.cards[card.entityId];

            // Mana Cost Check
            if (state.counters.mana[action.playerId] < cardDef.cost) {
                return "Not enough mana";
            }

            // Target Check
            if (cardDef.validateTarget) {
                const targetLoc = findEntity(state, targetId);
                return cardDef.validateTarget(state, targetLoc.entity, action.playerId);
            }
            return true;
        },
        execute: (state, action) => {
            const { cardId, targetId } = action.payload;
            const hand = state.fields.hand[action.playerId];
            const card = hand.find(c => c.id === cardId)!;
            const cardDef = dsl.cards[card.entityId];

            const actions: GameAction[] = [
                {
                    type: "MODIFY_COUNTER",
                    payload: { counterId: "mana", playerId: action.playerId, operation: "add", value: -cardDef.cost }
                }
            ];

            const targetLoc = findEntity(state, targetId);

            // Execute the card template play logic
            if (cardDef.resolvePlay) {
                actions.push(...cardDef.resolvePlay(state, card, action.playerId, targetLoc?.entity));
            }
            return actions;
        }
    }
};
```
Using this hierarchical dispatch pattern, the UI can simply listen for the `PLAY_CARD` action (paying the mana cost and placing the card in the graveyard), and then animate the subsequent `DAMAGE_TARGET` actions found in the returned `delta` log sequentially.

### 4.3 Randomness (`GENERATE_RANDOM`)

Randomness is **not** a provider handed into hooks — that would inject non-determinism into otherwise pure functions. Instead it is a first-class **engine action**. Determinism lives entirely in the state tree: every draw is a pure function of `state.seed` + `state.nonce`, and each draw advances the nonce by exactly one. Same seed + same action stream ⇒ identical rolls, which is what makes MCTS rollouts, replay, and time-travel debugging sound.

Because a DSL `execute` returns its actions synchronously and cannot receive a value back, randomness uses **continuation passing**: a DSL action enqueues `GENERATE_RANDOM`, naming the follow-up action(s) to run once the roll is known. The engine computes the value, advances the nonce, and enqueues each follow-up with the result injected into its payload at the reserved key `_random` (exported as `RANDOM_RESULT_KEY`). The follow-up is an ordinary DSL action, so it can branch on the value freely.

```typescript
// A DSL action that needs a die roll:
execute: (state, action) => [
    {
        type: 'GENERATE_RANDOM',
        payload: {
            spec: { mode: 'int', min: 1, max: 6 },   // or { mode: 'float' }
            // count: 3,                              // optional: deliver a number[] of 3 draws
            then: { type: 'RESOLVE_ROLL', playerId: action.playerId, payload: { /* … */ } }
        }
    }
]

// The follow-up receives the roll and decides what to do with it:
RESOLVE_ROLL: {
    id: 'RESOLVE_ROLL',
    execute: (state, action) => {
        const roll = action.payload._random as number;   // number[] when `count` was set
        return roll >= 4 ? [/* … */] : [/* … */];
    }
}
```

**Modes:** `float` returns a value in `[0, 1)`; `int` returns an integer in `[min, max]` inclusive. An optional `count` produces that many independent draws (each on its own nonce) and delivers them as a `number[]`.

**Selection is the DSL's job.** There is deliberately no `pick`/`shuffle` engine mode: index selection (`int(0, len-1)`), draws with or without replacement, weighting, and shuffles are all built in DSL code on top of the `int` primitive, where their semantics can evolve without touching the engine core. The engine only supplies unbiased numbers; it never carries your arrays.

The rolled value is visible in the `delta` log (on the injected follow-up action), so UIs and replays can observe every roll.

**DSL idiom — the continuation trampoline.** Because `then` is dispatched by action TYPE, every follow-up must be a type registered in `dsl.gameActions` — which would push a card-specific roll follow-up up into the DSL's core action registry. The engine contract stops here; on top of it a DSL may add ONE generic follow-up action that reads a card key from its payload and delegates to per-card behavior, so card-specific continuations live on the card, not the registry. MTG's `CARD_CONTINUATION` is this trampoline (payload `{templateId, key, ...params}` → the card def's `continuations[key]`); see patterns.md "Card-specific roll follow-ups".

---

### 4.4 Mid-game shuffling (`SHUFFLE_FIELD`)

`SHUFFLE_FIELD { field, playerId? }` deterministically reorders one field
array — a Fisher–Yates over `state.seed` + `state.nonce`, advancing the nonce
one draw per swap (length 0/1 is a valid no-op that advances nothing). It is
the queueable counterpart of the setup-time `shuffle` helper: `onSetup` builds
state directly and can shuffle inline, but nothing inside a dispatch could
reorder a deck until this action existed. Mulligans and "shuffle into your
library" effects are the clients. Passed both layering gates: raw array
reordering with zero game knowledge, universal across deck games. Note
`GENERATE_RANDOM` cannot express this — a Fisher–Yates needs draws with
shrinking ranges, and its spec is fixed for all `count` draws.

An optional `entityIds` narrows the shuffle to a SUBSET: only the positions
those entities currently occupy are permuted (seeded, in place); every other
position is left untouched, and ids not present in the field are ignored. This
is the "put the rest on the bottom of your library in a random order" idiom —
randomize the named cards without disturbing the rest of the deck (Narset's
random-order bottoming, cascade/Once-Upon-a-Time bottoming).

### 4.5 `availableActions` — the query counterpart of dispatch

`dispatch` VERIFIES one action; `availableActions(dsl, state, playerId)`
(`engine.ts`) ENUMERATES what is legal — the query half the purity/determinism
north star always implied (MCTS's `getLegalMoves`). It is pure and read-only:
no dispatch, no mutation.

The construction is deliberately thin, and the guarantees fall out of it:

* **Union then filter.** It walks every action definition, calls each one's
  `enumerate(state, playerId)` for candidates, and keeps only those the action's
  OWN `guard` (origin `'external'`) accepts. `enumerate` may freely OVER-produce
  — the guard is the sole authority on legality, so an enumerator can be sloppy
  and still never yield an illegal action.
* **Guard ≡ dispatch parity, by construction.** The filter is the exact
  predicate `dispatch` applies to a root action, so for any root action
  `guard(...) === true` ⟺ `dispatch(...).error === undefined` (execute/drain
  never set a top-level error — only the external guard can). The enumerated
  list and a dry-run dispatch therefore cannot disagree.
* **Effect-only / internal actions contribute nothing.** An action without an
  `enumerate` hook is skipped entirely — engine-internal and effect-only actions
  are invisible to clients, exactly as intended.
* **Pending-choice answers.** `SUBMIT_CHOICE`'s `enumerate` hook expands the
  active choice's answers via the template's `enumerateAnswers`, so a frozen
  game still offers the chooser its legal answers through the same channel.

Consumers: UI affordances, search AI, coverage fuzzers, and sim drivers all
share this one list. The match-session layer ships it to every seat as
`SeatUpdate.actions` (empty when it isn't that seat's move), so clients build
affordances from the host's answer instead of re-deriving the rules (§10, and
CLAUDE.md "Match sessions").

## 5. Lifecycle Naming Taxonomy

To maintain consistency across different card behaviors and core engine logic, definitions and custom lifecycle methods should adhere to the following prefix taxonomy:

### 5.1 `validate[X]` (The Gatekeepers)
* **Role**: Synchronous pre-flight checks. Called before allowing an action or effect to execute.
* **Rules**: Must be pure functions. They never mutate state. They return `true` or an error string.
* **Examples**: `validateTarget`, `validatePlayCondition`.

### 5.2 `resolve[X]` (The Executors)
* **Role**: Resolving a spell, ability, or play transition.
* **Rules**: Must be pure functions. They return new lists of actions (`GameAction[]`) to enqueue.
* **Examples**: `resolvePlay`, `resolveEffect`.

### 5.3 `handle[X]` & `intercept[X]` (The Event Listeners)
* **Role**: Reactive hooks executing on board events.
* **Rules**: Must be pure functions that return new actions (`GameAction[]`) to be enqueued.
  * `handle`: Returns new actions to be enqueued (triggered abilities).
  * `intercept`: Returns replacement actions or stat modification actions (replacement/deduction effects).
* **Examples**: `interceptDamage` (e.g. hero armor reduction actions), `handleDeath`.

### 5.4 `calculate[X]` (The State Modifiers)
* **Role**: Continuous effects or dynamic modifiers (like taxes or stat calculations).
* **Rules**: Pure functions that compute a modified value without mutating state.
* **Examples**: `calculateManaCost`, `calculateAttack`, `calculateHealth`.

## 6. Effects: Modifiers and Triggers (One Store)

Continuous modifiers ("this creature gets +1/+1", read on demand via §5.4) and
triggered abilities ("**whenever** X happens, do Y") are stored in **one** engine
side-table, `state.effects: Effect[]`, because they share an identical spine —
identity, source, lifetime, and a resolution-ordering scalar. What differs is
*consumption*, not storage: a modifier is **pulled** (folded into a value when a
stat is read); a trigger is **pushed** (fired to enqueue actions when its event
resolves). That consumption split — not the record shape — is the real boundary.

* **Store (engine)**: an opaque, serializable `Effect`
  `{ instanceId, sourceInstanceId, sourceTemplateId, kind, key, order, targetId?,
  counters? }`. `counters?: Record<string, EntityCounterValue>` is an opaque
  per-instance parameter bag (an X magnitude, a chosen color, an `untilEndOfTurn`
  flag) — the same engine-stores/DSL-interprets contract as entity counters,
  written ONCE at `ADD_EFFECT` (deliberately no mutation action).
  `kind` (`'modifier' | 'trigger' | …`) selects the consuming subsystem; `key`
  points into that card's per-kind behavior map; `order` is a sort priority
  (modifiers: application layer; triggers: firing order), ties broken by
  registration timestamp. Reducers: `ADD_EFFECT`, `REMOVE_EFFECT`, and
  `SET_EFFECT_ORDER` (mutating the sort scalar — e.g. MTG re-ordering triggers
  before they resolve). The engine never interprets these fields.
* **Interpretation (DSL)**: `sweepEffects(dsl, state)` removes expired/dangling
  effects of either kind (dangling is kind-aware: a modifier lives with its
  *target*, a trigger with its *source*). `fireTriggers(dsl, state, recentActions)`
  is the push consumer; `applyStatModifiers` (in the DSL) is the pull consumer.
  Both live in `dsls/shared.ts` / the DSL and run from `onStateSettled`. The typed
  `addModifier`/`addTrigger` constructors are the authoring surface — they stamp
  `kind` and map `modifierKey`/`layer`, `triggerKey` onto the unified record, so
  card definitions still read in kind-specific terms.
* **Observation**: `onStateSettled(state, recentActions)` receives the slice of the
  delta log resolved since it last ran. Triggers key off that action stream, so
  they can observe *ephemeral* events (damage that didn't kill, a card drawn) that
  leave no residue in end-state — the gap a state-only sweep can't cover.
  * **The executed-actions invariant**: the delta is a complete journal of
    *attempts* — it also contains replaced actions and guard-fizzled actions,
    marked via `meta` and never removed (the client animates the attempt; history
    stays complete). Triggers observe *facts*: "whenever X happens" means happened,
    so `fireTriggers` skips any entry failing the `actionExecuted` predicate
    (`meta.replacedByEffect` / `meta.fizzled`). This is one uniform rule for every
    delta consumer: history readers take the whole journal; fact-derivers
    (triggers, statistics, delta-folding clients) filter with `actionExecuted`.
  * **Observable prevention**: a replacement that should itself be triggerable
    ("whenever damage is prevented") does NOT get an exemption from the invariant —
    it *emits a semantic event action* (e.g. a no-op `DAMAGE_PREVENTED` marker with
    a curated payload) in its replacement list. That event executes, so triggers
    key on it through the normal path. Mirrors MTG's model: replacements transform
    the event before it occurs; triggers see only the final, executed events.
* **Registration**: declarative + automatic. A card declares a `triggers` (or
  `modifiers`) map; the minion cardType's `resolvePlay` registers every declared
  trigger on summon, so a new triggered card touches only its own definition.
* **Ordering**: `fireTriggers` sorts triggers by `(order, registration timestamp)`
  and returns their effects to be drained together — the "gather first, then drain
  in order" shape the §4.1 APNAP note calls for. In Hearthstone all triggers share
  `order === 0`, so the timestamp tiebreak yields play order — the
  order-0/registration-timestamp default. Full APNAP (active-player-first +
  player-chosen sequence) IS modeled, for MTG: `collectTriggerFirings` gathers
  every firing, then `emitApnapTriggerSteps` + `createOrderTriggersChoice` lay
  the Active Player's firings on the stack first and hand any player with 2+
  simultaneous firings the `order_triggers` pending choice to sequence them (§14
  is the full account). A DSL without an ordering policy stays on the
  gather-as-collected default.
* **Replacement effects** ("if X *would* happen, instead Y") are the third `kind`
  on this spine, dispatched the same way triggers and modifiers are. The engine hook
  `replaceAction(state, action)` runs in `drainQueue` before each action resolves:
  `null` lets it proceed; a `ReplacementResult {actions, effectId?}` *replaces* it —
  the original stays in the delta (the attempt animates) but doesn't execute, and the
  result's actions run in its place. The hook is a one-liner delegating to the
  generic `resolveReplacements(registry, state, action)`: it walks the
  `kind:'replacement'` effects in `(order, registration)` order, asks each one's
  `replace` behavior, and the first that fires wins — **no per-card branching**, so a
  new replacement effect is one registry entry. Replacement behaviors live in a
  per-game **replacement registry** (`HS_REPLACEMENTS`) rather than on card defs,
  because they're *disembodied*: many different cards grant the same Divine Shield, so
  its `replace` logic can't hang off any one card. (Contrast Frothing's trigger, which
  is card-specific and resolves via `sourceTemplateId`.) Divine Shield is the only
  client today: a `divine_shield` replacement effect on a minion turns a
  `DAMAGE_TARGET` into it into a shield-pop (`REMOVE_EFFECT`), so no `DAMAGE_DEALT`
  follows. This is why damage is two actions (§7): replacements attach to the
  "would-be-dealt" request, triggers observe the "was-dealt" event, and they must be
  distinct.
  * **Provenance**: replacement relationships are recorded on the delta, not the
    effect store. `GameAction.meta` (engine-stamped, always onto a *copy* — the
    engine never mutates a caller- or DSL-owned action object) links the two — the
    replaced action gets `replacedByEffect` (the effect id), each replacement gets
    `replacesActionIndex` (the delta index of what it stood in for). History/replay is
    a log concern (immutable, structurally-shared states make snapshots cheap), so
    consumed effects are *removed*, never tombstoned — `state.effects` is current
    truth only.
  * **Fizzles**: a queued *internal* action whose guard rejects it does not throw —
    an internal rejection means an earlier action in the same batch raced it (its
    target vanished, its condition no longer holds), which is a game event, not a
    bug. The action stays in the delta marked `meta.fizzled` (the guard's reason)
    and its effect is skipped. Unknown action *types* still throw: a typo is a bug.
    Fizzled entries fail `actionExecuted`, so triggers never observe them.
  * **Why only replacements get a registry**: an ability hooks the action lifecycle at
    one of four points — creation/static (charge, baked into initial state; even "gain
    Charge" is a one-shot counter poke with no recurring decision point), legality
    (taunt, frozen — read in guards), resolution/replacement (divine shield —
    `replaceAction`), or reaction (triggers — `fireTriggers`). Taunt is a *restriction*,
    not a *replacement* — a "pull" that folds into a legality verdict rather than a
    number — and stays inline in the `DECLARE_ATTACK` guard. An ability earns a registry
    hook only when it has a recurring decision point AND is disembodied/grantable;
    Divine Shield is the only one that clears both bars, so the registry is deliberately
    scoped to replacements rather than generalized into a cross-phase keyword system.
* **Reference**: `frothing_berserker` ("whenever a minion takes damage, gain +1
  Attack") — a `triggers.frothing_gain` entry that adds a permanent `frothing_stack`
  modifier per damage event. It keys on the `damageTaken += n` residue, so a
  Divine-Shield-absorbed hit and healing (both a different action shape) don't fire.

## 7. Damage: Request vs. Dealt (a worked example of the seams)

Damage is deliberately two actions, because prevention and observation need
different anchors:

- **`DAMAGE_TARGET {sourceId?, targetId, amount}`** — the *request*. This is where
  prevention/replacement applies (Divine Shield, future "prevent the next damage").
  Its `amount` is pre-mitigation.
- **`DAMAGE_DEALT {sourceId?, targetId, amount}`** — the *confirmed hit*. Emitted by
  `DAMAGE_TARGET` once it survives replacement; it applies the damage to the target's
  pools (`applyDamage`: hero armor→health, minion `damageTaken`) and is the
  canonical event triggered abilities observe.

Two mitigation types land in their natural stage:

- **Divine Shield = prevention** → a replacement at the `DAMAGE_TARGET` stage. The
  hit is cancelled and the shield pops; no `DAMAGE_DEALT` is produced, so no damage
  and no on-damage trigger (freeze, Frothing) fires.
- **Armor = application** → not a replacement. Damage *is* dealt (so it can still
  freeze), it just spends armor before health inside `DAMAGE_DEALT`.

Worked example — a minion attacks a Scarlet Crusader (3/1, Divine Shield):
```
DECLARE_ATTACK              ← animates the attack (always emitted)
  DAMAGE_TARGET → crusader  ← request; replaceAction sees the shield
  REMOVE_EFFECT shield      ← shield pops (client animates); no DAMAGE_DEALT follows
  DAMAGE_TARGET → attacker  ← the counter-attack is unaffected
  DAMAGE_DEALT  → attacker  ← confirmed; attacker takes the crusader's 3
```
Water Elemental (freeze what it damages) keys on `DAMAGE_DEALT` where
`sourceId === self`, so it never fires on a shield-absorbed hit (no `DAMAGE_DEALT`)
and only on damage it actually dealt.

**Ordering chained damage — the `then` continuation.** `DAMAGE_TARGET`/`DAMAGE_DEALT`
accept an optional `then: GameAction` that fires *after* the hit fully resolves.
`DAMAGE_TARGET` forwards `then` onto `DAMAGE_DEALT`, which enqueues it *after*
`applyDamage`'s counter-pokes (engine actions applied immediately), so `then` runs
with the damage already reflected in state. If the hit is prevented, `replaceAction`
re-appends `then` after the shield-pop, so the chain still advances. This lets random
split-damage bolts (Arcane Missiles, Mad Bomber) route through the real pipeline:
`RESOLVE_RANDOM_BOLT` emits one `DAMAGE_TARGET {targetId, amount, then: <next bolt>}`
— so bolts now respect Divine Shield and emit `DAMAGE_DEALT`, while `then` keeps each
bolt's damage (or shield-pop) landing before the next bolt re-rolls its candidate pool.

**Freeze** applies to minions (`frozen`/`frozenThisTurn` instance counters) and heroes
(`hero_frozen`/`hero_frozen_this_turn` per-player counters). A frozen character can't
attack. `FREEZE_TARGET` sets the `*_this_turn` flag unconditionally; thaw happens at
the owner's `start_of_turn` (folded into the loop that resets summoning sickness):
if the flag is set it's cleared (this is the frozen turn), otherwise the character
thaws. So a character misses exactly one of its own turns — whether frozen on the
opponent's turn or mid-turn (e.g. attacking into a Water Elemental). The flag is the
minimal state needed for this; it can't be derived from "did it attack," because a
character frozen as a defender or by a Frost spell never attacked.

**(2026-07: MTG now shares this pipeline** — `DAMAGE_TARGET`/`DAMAGE_DEALT`
plus a `CREATURE_DIED` death event whose `handleDeath` hook receives the
pre-move state, i.e. last-known information. Death effects are direct hooks
rather than store-registered triggers by design: a death trigger's source is
already in the graveyard when triggers fire, so the liveness zones would
correctly skip it — the seam that must observe an entity's own departure
cannot live in a store swept by departure.)

## 8. The Stack as a DSL Pattern (MTG)

MTG's stack — the make-or-break structure for response-based card games — is
implemented entirely in the DSL (`dsls/mtg/`), with **zero stack-specific engine
code**. The total engine diff required was one line: widening
`MODIFY_ENTITY_COUNTER`'s value type to allow strings. The pattern decomposes into
four pieces, all built from existing primitives:

1. **The stack is an ordered, global field.** Casting = `MOVE_ENTITY` from hand
   onto it (top = end of array); resolving = popping the last element. No new zone
   machinery.
2. **Casting and resolving are separate actions, bridged by persisted choices.**
   `CAST_SPELL` validates (priority, the cardType's `validateCast` timing
   gatekeeper, `payMana`, `validateTargets`), pays, then persists the caster and
   chosen target ids **as string instance counters on the card itself** before
   moving it to the stack. That persistence is the essence of the stack: a spell
   resolves later than it was cast, in a different state, possibly never. The
   caster retains priority after casting (CR 601.2i).
3. **Resolution rides the priority system.** The stack-aware `EXCHANGE_PRIORITY`
   (reusing the shared pattern's guard) implements resolve-instead-of-advance:
   all players passing over a NON-empty stack resets the passes, returns priority
   to the active player, and enqueues `RESOLVE_TOP_OF_STACK` (LIFO pop →
   re-validate persisted targets → all-illegal **fizzles** to the graveyard with
   no effect (CR 608.2b) → else `resolveEffect(state, instance, controller,
   targets)`). Only an all-pass over an EMPTY stack lets `shouldAdvance` move the
   phase — stated directly in the phase rule (CR 500.2), not implied by pass
   choreography. Any action (casting, a special action, a mana ability) resets
   the pass count (CR 116.4), which is what creates response windows.
4. **Spell speed is the cardType's `validateCast` gatekeeper**, not an enum:
   `sorcery` = own turn + main phase + empty stack; `instant` = no restriction
   beyond holding priority. A card overrides the hook to change its own speed —
   flash is a per-card override, not new machinery. Lands define no gatekeeper at
   all: they are unplayable via `CAST_SPELL` (`PLAY_LAND` is a special action that
   never touches the stack, CR 116.2a).

Countering is then just a spell whose **target is a stack object**: Spell Stutter's
`validateTargets` looks the target up on the stack, and its resolution emits a
semantic `SPELL_COUNTERED` event (per §6's observable-prevention convention — a
distinct executed action, so clients animate "countered" differently from
"resolved" and future "whenever a spell is countered" triggers have their event)
which moves the target to its controller's graveyard unresolved. Counter-chains
need no special casing: a counter whose target already left the stack fizzles by
the ordinary target-re-validation rule. (Spell Stutter's full text — "unless its
controller pays {2}" — hands the decision to a *different* player mid-resolution;
that is §9's pending-choice primitive, and its first client.)

Validated end-to-end in `dsls/mtg/tests/`: bolt → response window → tapping
mana mid-response → counter on top → LIFO resolution → the bolt never resolves;
plus counter-chain fizzles and phase-freeze while the stack is occupied.

## 9. Mid-Resolution Choices (the pending-choice primitive)

> **Promoted (2026-07):** the pattern's mechanics — `pendingChoice`,
> `pendingChoiceError`, `postChoice`, `createSubmitChoiceAction` — now live in
> `shared.ts` under the two-DSL rule (Hearthstone's mulligan is the second
> client; §15). MTG's helpers delegate. This section's design reasoning is
> unchanged.

Some effects need a player's decision *during* resolution — "counter unless its
controller pays {2}" (Spell Stutter), "scry 1" (Opt), damage ordering, discard
selection. Like the stack, this is a DSL pattern built from existing primitives:
**the engine diff was zero.**

### 9.1 The criterion: front-load if you can, reify only if you must

**A decision rides the initiating action's payload whenever it can be
front-loaded.** Targets, modes, X values — all are chosen at
`CAST_SPELL`/`ACTIVATE_ABILITY` time and persisted as instance counters (§8.2). A
pending choice exists **only** when the decision cannot be known at initiation
time, which happens in exactly two ways:

1. **The decision belongs to a different player.** Spell Stutter's caster cannot
   choose whether its target's controller pays.
2. **The decision depends on information revealed mid-resolution.** Opt's scry is
   the caster's own choice, but it's about a card whose identity only becomes
   known while the spell is resolving.

If neither applies, do **not** post a choice — put the decision in the payload.
(A choice that could have been front-loaded is pure friction: an extra round-trip,
an extra frozen state, and a lie about when the information became available.)

This is `GENERATE_RANDOM`'s shape (§4.3) with a human as the value source: both
wrap a **continuation** around a value dispatch can't compute itself. Randomness
is synchronous (derived from seed+nonce), so its continuation (`then`) executes
inside the same dispatch. A player's decision is asynchronous, so the
continuation is *reified into state* and resumed by a new root action.

### 9.2 The three pieces (all DSL)

1. **The choice is a pseudo-entity** in `pending_choices` (an ordered global
   field; the head is active). `postChoice` — sibling of `mintAbilityOnStack` —
   places it with the chooser and any scalar params as instance counters, and its
   *behavior by template key*: cards author choices inline (`choices:`, same
   ergonomics as `abilities:`), and `liftInlineChoices` compiles them into
   `type: 'choice'` templates at module init. The continuation lives in the
   registry, never as a closure in state — state stays serializable.
2. **The freeze is a guard, not paused control flow.** Dispatch always runs to
   completion; "waiting" is a rest-state plus `pendingChoiceError` prepended to
   every player-facing guard (the `gameOverError` pattern — both folded into
   `haltedError`). During a resolution *nobody has priority*: even
   `EXCHANGE_PRIORITY` is frozen, so passes and phases cannot advance. The two
   exceptions: the chooser's `SUBMIT_CHOICE`, and the chooser's mana abilities
   (`ACTIVATE_MANA_ABILITY`, CR 605.3a) — a "pay {N}" demand must be payable.
3. **`SUBMIT_CHOICE` resumes.** A new root action: its guard checks the sender is
   the chooser and runs the template's `validateAnswer` (payability,
   well-formedness); its execute removes the choice entity (`REMOVE_ENTITY` — it
   ceases to exist, like a resolved ability) and enqueues
   `resolveChoice(state, choice, answer, chooserId)` — the rest of the
   interrupted effect. Sequencing falls out naturally: Opt's draw happens *after*
   the scry because the draw lives in the scry's continuation.

**THE TOTALITY LAW for choices:** a pending choice freezes every player, so a
choice with no satisfiable answer is a hard deadlock — the one way this engine
can genuinely stall. Every choice template must therefore have a TOTAL answer
space: either a decline/no-op arm ("pay: false"), or a poster that verifies
satisfiability before posting (Manifold checks a Mouse exists; scry skips when
the library is empty; the discard demands exactly what the hand holds by
construction). Audited true for all current templates; enforced by discipline
and the review checklist, since satisfiability is a semantic property no guard
can check generically. Related client note: answer SHAPES are currently
hook-only (`validateAnswer` + its schema-styled error strings) — a declarative
`answerSchema` joins `targetSpec` on the rendering-engine work package, per the
decision-surfaces-are-data principle.

**Seat-contract formalization (2026-07):** the answer SHAPE is now DECLARED, not
just enforced. Every `choice` template carries an `answerShape` from a closed
protocol vocabulary (`@cardinal/protocol` `InteractionShape` — `pick-n`, `order`,
`partition`, `division`, `targeted`, `confirm-decline`, `mode-select`, `scalar`,
`compose-declaration`, `name`, `palette`, plus the `enumerable` marker for the
server-listed answer spaces), so a client renders ONE widget per shape instead of
a bespoke renderer per card. The declaration is INERT engine data — the engine
ships it opaquely (it lives on DSL templates, never on state, so goldens are
untouched); only clients and conformance read it. Two conformance tests keep it
trustworthy: TOTALITY (every `choice` template declares) and HONESTY (a template's
real answers match its shape). See patterns.md "The interaction-shape vocabulary".

Two clients validate the pattern from both sides of the criterion: Spell Stutter
(other player's decision — decline → `SPELL_COUNTERED`; pay → the spell survives
on the stack) and Opt (own decision on mid-resolution information — top or bottom
of the library, then draw). A third client shows choices aren't only for cards:
the cleanup step's **discard to maximum hand size** (CR 514.1) posts a
`cleanup_discard` choice — a `type: 'choice'` template authored directly (it
belongs to the turn structure, not a card) — and `cleanup.shouldAdvance` holds
the step open until it's answered; the discards resolve as semantic
`DISCARD_CARD` events. A fourth client, **multi-block damage division**
(`assign_combat_damage`, CR 510.1c modern free division), shows how a choice
preserves SIMULTANEITY: when an attacker is blocked by 2+ creatures, the
damage step posts the division to the attacking player and defers the ENTIRE
combat damage batch into the continuation — blockers' return damage must not
land before the attacker divides, so a gang-blocked attacker still kills its
chosen blocker while dying to the pile. Note what scry did **not** need: visibility
machinery. Rules enforcement operates on full truth regardless of who may *see*
it; who sees the top card is a projection/client concern — §10.

## 10. Visibility & Per-Player Views

Hidden information is a **projection problem, not a transition problem**.
Dispatch always operates on — and returns — full truth; purity, replay, and the
rules never learn about visibility. What each player may *see* is derived by a
pure function, `playerView(dsl, state, viewerId)`, that the host calls per
player before sending state out. Never hand a raw `GameState` to an untrusted
client.

Three layers, in order of precedence:

1. **Static field visibility** (`FieldDefinition.visibility`) — a
   **player-list function**, not an enum:
   `(players, ownerId) => string[]` answers "who sees this partition's
   contents". The common cases have canonical helpers — `visibleToAll`
   (default when absent — battlefield, stack, graveyard), `visibleToOwner` (a
   hand, a secret zone), `visibleToNone` (nobody, **including the owner** — a
   library: you know your decklist, not your deck order) — and anything else
   is a one-line lambda (a Hanabi hand: `players.filter(p => p !== ownerId)`).
   Deliberately a function of the player pool and partition owner ONLY, never
   of game state — state-dependent sight belongs to the reveals store; this
   split is what keeps the baseline static. `validateDsl` probes the function
   (must return an array; an owner-scoped rule on a global field is flagged —
   no owner exists, nobody would ever see it).
2. **The reveals store** (`state.reveals: RevealEntry[]`) — dynamic,
   per-entity exceptions that punch back through any field visibility. Written
   by two engine actions: `REVEAL_ENTITY` (direct `entityIds`, or the
   positional form `field`/`fieldPlayerId`/`index`/`amount` — "the top card of
   that library" — resolved to concrete ids **at execution time** so records
   survive reorders) with `toPlayers: string[] | 'all'`; and `CONCEAL_ENTITY`
   to retract. `REMOVE_ENTITY` sweeps a removed entity's reveals (no dangling
   records). The store answers only "visible *right now*" — what a player
   already saw in a delivered view is theirs to remember; knowledge persistence
   is client memory, deliberately not state.
3. **The projection** (`engine/view.ts`) — hidden entities become
   count-preserving stubs (`{ id: '', entityId: '', hidden: true }`): identical
   and id-less, so zone *sizes* stay public (a hand of 7 is public information)
   while the instance-id↔identity join is severed. The view also: strips
   `seed`/`nonce` (with them a client can re-run the setup shuffle and read
   every library — the master leak; setup input itself never rides the state,
   `onSetup` receives it as an argument); omits effect rows whose **source entity** the
   viewer can't see (an `Effect.sourceTemplateId` would otherwise name a
   face-down card); and filters the reveals list itself to entries addressed
   to the viewer.

Worked example — scry: Opt's resolution emits `REVEAL_ENTITY` (top of own
library, `toPlayers: [controller]`) alongside the pending choice, so "look at
the top card" is literally a reveal-to-self: the chooser's view shows the card,
the opponent's keeps the stub, and the choice's continuation emits
`CONCEAL_ENTITY` when the decision lands. The *rules* of scry never touched any
of this — §9 enforced them on full truth; this section only controls sight.

### 10.1 Three mechanisms beyond the static-field/reveals/projection stack

The three layers above only ever PUNCH SIGHT OPEN (grant a viewer more than the
field default). Three later additions cover the cases they can't; the engine
contract is here, the card-facing side is in patterns.md.

1. **Per-entity visibility override.** `HydratedEntity.visibility?:
   EntityVisibility` (an explicit list of player ids), written by the
   `SET_ENTITY_VISIBILITY` engine action. When present it REPLACES that entity's
   field default in projection (`view.ts` `entityBaseSeenBy`) — reveals still
   compose on top — so a card can be FACE DOWN in an otherwise-public zone
   (foretell: an exiled card seen only by its owner). It is plain data, so it
   travels with the entity through zone moves until cleared. This is what the
   reveals store cannot do: hide an entity BELOW its field's default.
2. **Presentation layers.** `GameDefinition.presentationLayers(state, entity)`
   returns ordered `EntityLayer[]` (`{ tag, visibility?, snapshot }`) — or
   `undefined` for ordinary entities (purely additive, golden-neutral). The DSL
   returns already-RESOLVED snapshots (the engine ships them opaquely, runs no
   game math). `playerView` ships the `'active'` layer to every viewer
   identically (the resolved gameplay outcome is viewer-independent) and hidden
   layers only where their `visibility` admits the viewer. Unlike the binary
   override above, this expresses an entity that is PUBLIC-as-one-thing and
   SECRET-as-another: a public face-down 2/2 (morph / manifest / a DFC shell)
   whose real identity rides only to its controller.
3. **`GameActionDefinition.redactDelta`.** Root DSL actions pass through
   `playerDelta` UNSCRUBBED by default (they are public announcements). A SECRET
   root action overrides this hook to scrub its OWN delta payload — foretell's
   exile-from-a-hidden-hand blanks the card id so the move is public but the card
   named is not. This qualifies the "root actions pass through unscrubbed"
   default rather than breaking it.

**Why this is engine, when the stack and choices were DSL:** visibility passes
the layering heuristic — it's raw data with no game semantics. The levels are
schema metadata, reveal records are opaque rows, and the projection is generic
over any DSL. What stays with the game is the *when*: only the DSL knows that
scry reveals to self, that a Cabal Therapy reveals a hand to everyone, or when
a reveal ends.

**Delta filtering** (`playerDelta(dsl, previousState, delta, viewerId)`) —
the journal counterpart of `playerView`, and like it a pure projection:
**replay-based per-viewer filtering**, no alias maps, no host-side state. The
delta leaks harder than the state (instance ids encode decklist position —
`<player>_<deck>_card_<n>` in hydration order — so a bare id permits an
id↔identity join; setup itself journals nothing, since onSetup's
hydration/dealing is an unlogged pure transform), and an entity's
visibility can flip **mid-batch**: a drawn card becomes visible to its owner
at the moment of the draw. So `playerDelta` folds the delta over
`previousState` — applying only engine-registry entries, the sole actions
that mutate state — and judges each entry by the same visibility predicates
as `playerView` (one rulebook; a divergence between the two projections would
itself be a leak) **at that entry's own moment**. A reveal earlier in the
batch opens sight for everything after it; Opt conceals *after* the bottoming
move precisely so the chooser's own delta keeps the id of the card they
watched go under.

Scrubbing rules: entries are **redacted in place, never dropped** (output
index i = input index i, so `meta.replacesActionIndex` cross-references
survive, and the *traffic* — what kind of thing happened, touching which
zones — stays public, matching what a player at a physical table sees in
card backs). `MOVE_ENTITY`/`REMOVE_ENTITY` blank the id unless the viewer may
see either end; `PLACE_ENTITY` stubs the entity; `MODIFY_ENTITY_COUNTER`
blanks id and value, keeps the key; `ADD/REMOVE_EFFECT`/`SET_EFFECT_ORDER`
collapse to `{hidden: true}` when the effect's source is unseen;
`REVEAL_ENTITY`/`CONCEAL_ENTITY` drop ids not meant for the viewer.
Deliberate pass-throughs: DSL game-action payloads (root actions are public
announcements — casting, passing, submitting a choice), `MODIFY_COUNTER`
(counters carry no visibility), and `meta.fizzled` reason strings.

Deferred by design: **id aliasing is not an alternative but an optional later
layer** — identity leaks live mostly in payloads, so the replay filter is
required under any plan; deterministic tokens
(`hash(gameSecret, shuffleEpoch, entityId)`) could later stand in for blanked
ids to restore *continuity of hidden objects* ("the card they drew is the one
they just played" — trackable at a paper table; full blanking over-hides).
One documented member of the id-join caveat class: choice-entity params and
SUBMIT_CHOICE answers pass through `playerDelta` (and the public
`pending_choices` zone) unscrubbed — Sleight of Hand's pick choice carries two
hidden-library instance ids. Ids remain identity-opaque without a join, same
as the hydration-id caveat; scrub these payloads if that caveat is ever
closed.

MCTS/AI note: visibility metadata doubles as the information-set boundary a
determinizer needs — hidden-zone stubs mark exactly what to sample.

**The match-session contract** (`src/session/`) is where this projection becomes
a boundary a client can trust: a seat only ever receives `playerView` /
`playerDelta` / `availableActions` output, JSON round-tripped — never raw truth.
The full host/client contract is documented in CLAUDE.md ("Match sessions").

## 11. Casting Costs & Modal Spells (MTG)

What a spell costs is ONE pure function — `castingCost(state, card, casterId,
options)` — used identically by CAST_SPELL's guard and execute (validation and
payment cannot diverge) and exported so a client can price a cast live from its
`playerView`. It mirrors CR 601.2f: base cost, plus chosen **optional
additional costs**, minus **reductions**, with a generic-only floor (colored
pips are never reduced — Haughty Djinn never makes Opt cheaper than {U}).

Reductions come from two sites: a card's own `reduceCost` hook (Witchstalker
Frenzy's per-attacker discount, Spell Stutter's Faerie clause) and
`reduceCost` hooks on registered modifier behaviors (`foldCostReduction`, the
cost-flavored sibling of the stat fold) — external discounts like Haughty
Djinn's register through the ordinary `staticAbilities` machinery, so their
lifetime is the source permanent's, ended by the liveness sweep like any
modifier.

Optional costs (kicker, offspring, spree modes) are **front-loaded** per the
choice criterion (§9.1): the caster decides at announcement, so they ride the
payload and are persisted on the stack object like targets. The schema is the
**declarative-decision-surface principle** in action — *decision surfaces are
data; hooks only enforce*: `optionalCosts { min, max, options: { key: { cost,
name, targets: {min,max} } } }` is serializable, survives hydration, and
appears in the caster's view, so a rendering client builds the cast dialog
without executing DSL code, and CAST_SPELL's **generic guard** enforces the
same data (unknown keys, duplicates, min/max, per-mode target counts) with
specific errors before any card hook runs. A known same-shape gap, deferred
with a trigger: plain `targets` are still hook-only (`validateTargets`);
declarative `targetSpec` metadata lands when the rendering-engine work starts.

**The modal convention** (spree — Phantom Interference, Three Steps Ahead):
each mode is an optional cost (`min: 1` makes the bare spell uncastable); the
chosen modes' targets ride BOTH the flat `targets` counter (so the fizzle rule
and counter-targeting work unchanged — per CR 608.2b, if every target is
illegal the WHOLE spell fizzles, untargeted modes included; the test kills a
spree's only target and watches the token mode die with it) and an
`optionTargets` JSON counter for the mode→target mapping consumed at
resolution, which runs chosen modes in printed order and skips any single mode
whose target raced away while others stayed legal.

Also in this layer: **+1/+1 counters** are the instance counter `plus1`,
applied AFTER the modifier fold in `calculatePower`/`calculateToughness` — one
line that encodes exactly the CR 613.4 layer order this pool needs (7a CDAs,
which are just modifiers that ignore their base, then 7c pumps, then 7d
counters).

## 12. Combat Keywords, Attachments & Restricted Mana (MTG)

**Keywords are read through `hasKeyword(state, instance, key)`, never the raw
template prop**: printed keywords are template booleans (the keyword string
doubles as the prop name), granted ones come from `grantKeywords` on any
applicable modifier behavior — the boolean sibling of the stat fold, sharing
one applicability rulebook (`modifierAppliesTo`, promoted to dsls/shared.ts;
a consumer with its own applicability logic would silently disagree with the
others). Hexproof rides a GENERIC targeting restriction layered over per-card
`validateTargets` at cast, activation, and fizzle re-validation — which is
what makes "Shore Up in response" save a creature by the ordinary fizzle rule.

**Trample** re-enters the damage division: a trampler with blockers always
divides (even single-blocked — lethal-vs-overkill is a real decision), its
division may name the defending player, and the validator enforces
lethal-to-every-blocker (net of marked damage, CR 702.19e) before any excess.
A blocked trampler whose blockers all died assigns everything to the player —
the one exception to the sticky-`blocked` rule.

**Double strike** adds the first-strike combat damage step
(`combat_damage_first`, CR 510.5) to the turn structure. The step EXISTS only
while a first/double striker is in combat: with none it advances instantly,
deliberately without a priority round — an extra response window every combat
would be a rules deviation, not a simplification. `assignCombatDamage` filters
dealers per step; the SBA sweep between steps is what makes a first-strike
kill silence the blocker's return blow.

**Attachments** (Monster Role): an attached token carries `attachedTo` and an
`aura: true` static ability — registered with NO targetId, its beneficiaries
selected live by `matchTarget`. Detachment is an SBA (host gone → graveyard,
where the token-cease SBA erases it), as is Role uniqueness (newest survives).

**Restricted mana** (Rockface Village): a second per-player pool spendable
only on creature spells, spent FIRST when legal (strictly optimal, keeping
deterministic payment honest), emptied with the main pool; `{C}` needed no
machinery at all — a colorless pool char can never exact-match a colored pip
and the generic phase takes anything. Multi-mana-ability permanents declare
`manaAbilities` keyed for ACTIVATE_MANA_ABILITY's `abilityKey`.

## 13. Planeswalkers (MTG)

Loyalty is an instance counter set from the printed value at entry; loyalty
abilities are ordinary activated abilities whose `loyaltyCost` implies sorcery
timing, a SHARED once-per-turn latch per permanent (CR 606.3), sufficiency for
minus costs (CR 606.5), and payment at ACTIVATION. Damage to a planeswalker
removes loyalty instead of marking damage (CR 120.3c); the zero-loyalty SBA
routes through the same generic death event as creatures (including
Obliterating Bolt's exile rider). Attacks declare an optional per-attacker
OBJECTIVE (`attackTargets`) — a defender's planeswalker instead of the player —
which unblocked and trample-excess combat damage follows; a declared walker
that left the battlefield makes the attack punch air (CR 506.4c, simplified).
The legend rule is a newest-survives SBA (simplified from owner's-choice).
Jaya's −8 emblem is a battlefield pseudo-entity (a documented simplification of
the emblem zone) whose spell copies are stack TOKENS — they inherit the
original's persisted targets/options, resolve first, and cease when they leave
the stack via the ordinary token SBA.

## 14. APNAP, Trigger Stacking Order & the Look-Back Rule (MTG)

Simultaneous triggers GATHER, then order, then resolve — never
first-dispatcher-wins. The shared collector (`collectTriggerFirings`) runs
every matching handle at fire time (so look-back state is what handles see)
and returns firings without enqueueing; `fireTriggers` remains the
order-as-collected flattening for games without an ordering policy. MTG's
policy (CR 101.4 / 603.3b): the Active Player's firings go on the stack first
— so the Non-Active Player's resolve first — and a player with two or more
simultaneous firings ORDERS them via the `order_triggers` pending choice,
whose params carry the pre-computed actions as JSON (first-listed stacks
first, resolving last); remaining players' steps chain through the
continuation.

The `looksBack` trigger flag implements CR 603.10a: a dies-style trigger fires
from the graveyard for the ONE settle pass covering the batch that killed its
source — the liveness sweep, computed in the same pass, then removes it. Blood
Artist is the canonical client: killed by the same Day of Judgment as the
opponent's Doomed Traveler, it drains once per dying creature (its own death
included) from beyond the grave, while the Traveler's Spirit — the non-active
player's trigger, atop the stack — is born before any drain resolves.

## 15. Pregame Mulligans (MTG & Hearthstone)

Both games model the mulligan on the **shared pending-choice machinery**
(§9, promoted to `shared.ts` under the two-DSL rule when Hearthstone became
its second client) combined with the engine's **setup→play gate**: `onSetup`
seeds one `mulligan` choice per player into `pending_choices`, the standard
choice FREEZE blocks ordinary actions, and the DSL declares

    setup: { shouldAdvance: (state) => pendingChoice(state) === null }

— the same contract as a phase's `shouldAdvance`, applied to the game's FIRST
transition. While it holds, the settled game rests at the reserved
`turnState.phaseId === 'setup'`, outside any turn: no `resolveTurn`, no
START_TURN, no initial-phase onEnter — the game clock has not started, so
pregame decisions happen during setup where they belong, not inside turn 0's
phases. The dispatch that answers the last choice carries the entire game
start in its delta (and `resolveTurn` sees the post-decision state). The gate
closed a lifecycle asymmetry: every other transition was already DSL-gated
(phases via shouldAdvance, turns via resolveTurn); setup→play was the only
unconditional one. Its sibling fix, same principle: a phase's `onExit`
actions drain against the PRE-advance state — hook actions resolve under the
state they were declared for. Test drivers and sims clear the queue
explicitly (SUBMIT_CHOICE per player — a driver policy, not DSL behavior).

The shared pieces (`shared.ts`): `pendingChoice` / `pendingChoiceError`
(loosely-typed head-of-queue reads — prefix player-facing guards with the
latter), `postChoice(dsl, …)` (the posting actions; required `uniq`
disambiguator per §4.1a), and `createSubmitChoiceAction(getDsl)` (the answer
action, chooser-gated, validated by the choice template's
`validateAnswer`/`resolveChoice` hooks; takes the DSL as a lazy dsl-ref
accessor and resets `consecutive_passes` only when the game declares it).
Templates default to strict FIFO — only the queue head is answerable (MTG
keeps this: CR 103.5 announces in turn order). A template marked
`concurrent: true` may be answered from anywhere in the queue by its own
chooser, which is how simultaneous decisions are expressed.
A DSL opts in by declaring a `pending_choices` field, freezing its guards,
and registering the action.

**MTG (CR 103.5, London).** Answer `{ mulligan: true }` to shuffle the hand
away (MOVE ×N → `SHUFFLE_FIELD` → chained draw-7 — FIFO does the sequencing)
— the continuation re-posts the next round's decision at the BACK of the
queue, so the FIFO order reproduces CR 103.5's announce-in-turn-order-then-
repeat rounds. Answer `{ keep: true, bottom: [...] }` to keep, owing exactly
one bottomed card per mulligan taken (validated against `mulligans_taken`;
bottoming appends — the library's top is index 0). Satisfies THE TOTALITY LAW:
any N cards from a 7-card hand pay the bottom.

**Hearthstone.** Answer `{ replace: string[] }` once: the named cards are
shuffled back and the same number redrawn; an empty array keeps all; The Coin
is compensation, not a dealt card — irreplaceable. The template is
**`concurrent: true`**: either player may answer first, each naming their own
choice by id — real HS mulligans are simultaneous, and per-viewer delta
filtering already hides the opponent's redraw identities, so unordered
answering IS the simultaneous semantics. **The turn does not begin until the
last answer** — the setup→play gate holds the game outside any turn, and the
completing dispatch runs turn 1's start (mana, the turn draw) after the
mulligan resolves: the real ordering, with P1 choosing replacements from
their true 3-card opener, owned by the engine lifecycle rather than spliced
into a choice resolution. One stated deviation remains: returns are
shuffled in before the redraw, so redrawing a tossed card is possible (real
HS sets them aside first).
