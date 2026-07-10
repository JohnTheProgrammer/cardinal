# Action enumeration — engine seam BUILT (2026-07-03)

**Status: vertical slice landed (2026-07-03).** Engine: `enumerate?(state,
playerId): GameAction[]` on `GameActionDefinition` + pure `availableActions(dsl,
state, playerId)` in `engine.ts` (iterates gameActions' enumerate hooks, keeps
candidates whose own `guard` at `external` origin passes — exported via
`game/index.js`). Choices: `enumerateAnswers` on choice-template behaviors +
an `enumerate` hook on shared `SUBMIT_CHOICE` that expands them. HS wired
(`enumerate` on END_TURN/PLAY_CARD/USE_HERO_POWER/DECLARE_ATTACK, all-subsets
`enumerateAnswers` on mulligan). Parity proven in `src/tests/enumeration.test.ts`
over full greedy games: guard verdict ≡ full-dispatch verdict for every raw
candidate (the theorem that lets availableActions filter by guard alone),
`availableActions` == guard-passing raw candidates, and the greedy bot's realized
move is ALWAYS enumerated. Suite 435 green, tsc clean. NEXT: MTG client consumes
`availableActions` from day one; MTG `enumerate` hooks fill in demand-driven; HS
client backport only where it deletes code. Enumerate hooks may over-produce —
the guard is the authority, so a hook is free to offer the whole target universe.

---
Original decision context (superseded status line above):


**Problem.** The engine can VERIFY any action (pure dry-run: build → dispatch →
check `res.error` → discard) but cannot ENUMERATE "what actions are available to
player X?" Today the action space is hand-rolled by each caller — the HS client's
`isPlayable`/`canAttack`/`playTargets`/`attackTargets` helpers and the greedy AI's
loop both re-derive the same candidate sets. That knowledge lives in guard/execute
code: checkable, not queryable.

**Decision (2026-07-03 update — build now, at the client's leading edge).** The
MTG client is the first real consumer, so enumeration is built JUST BEFORE / while
the MTG client is built, co-evolving — NOT retrofitted after (the HS client's
hand-rolled `isPlayable`/`canAttack`/`playTargets` helpers show what the retrofit
costs: written once, torn out later). Superseded the original "defer until a
consumer arrives" stance — same trigger, picked at the leading edge.
- Build the SEAM, not MTG's full combinatorial surface, up front. The engine hook
  + loop + choice-answer enumeration is the bounded piece that unblocks the client.
  MTG cast combinatorics (optional costs, spree, per-mode targets, mana payment)
  stay DEMAND-DRIVEN — each action's `enumerate` hook fills in as the client
  surfaces the need, never speculatively.
- Do NOT change the Hearthstone CLIENT. Its dry-run validation is correct and
  cheap; the affordance helpers are small. HS is still the second game the engine
  enumeration is validated against (parity test), but the client backport waits
  until it deletes code.
- Vertical first slice: (1) `enumerate` hook on `GameActionDefinition` +
  `availableActions(dsl, state, playerId)` (filters candidates through EXISTING
  guards) + `enumerateAnswers` on choice templates (sampled/representative form —
  full 2ⁿ mulligan subsets NOT needed for v1); (2) wire HS's action + choice
  defs; (3) parity test: `availableActions(HS)` ≡ the legal set greedy/dry-run
  already accepts, no HS-client change. THEN the MTG client consumes it from day
  one.

**Why it belongs in the engine (two-gate).** Enumeration is MCTS's `getLegalMoves`
in disguise — the purity/determinism north star already commits to needing it.
Four re-implementations collapse into one list: UI affordances, search AI, coverage
fuzzer, sim driver. The enumeration LOOP is zero-game-knowledge (gate 1); each DSL
declares the game-specific candidate part (gate 2). See [[engine-vs-dsl-layering]].

**Shape.** `GameActionDefinition` grows an optional hook, exposed as
`availableActions(dsl, state, playerId)`; the engine expands candidates and filters
them through the EXISTING guards (the dry-run it already does). Two forms:
- `enumerate(state, playerId): GameAction[]` — per-action generator (PREFERRED;
  can be smart).
- OR a declarative parameter-domain spec (`cardId` from hand-of-actor, `targetId`
  from characters, optional…) that the engine expands into a candidate product.
Prefer per-action `enumerate` hooks over a pure declarative domain product — see
wrinkle 2.

**Two wrinkles to design for.**
1. Pending choices ARE actions (`SUBMIT_CHOICE`) but their answer spaces aren't
   simple products: mulligan = 2ⁿ subsets, Sleight-of-Hand = pick-one-of-two.
   Choice templates need their own `enumerateAnswers` (or a sampled/parameterized
   form). MCTS forces this anyway. Ties to the rendering-engine work package —
   the totality-law note (`mtg-stack-plan.md`, THE TOTALITY LAW) already flags
   `answerSchema`+`targetSpec`+legal-move enumeration as "the one place
   decision-surfaces-are-data was never applied." See [[mtg-stack-plan]].
2. MTG cast machinery goes combinatorial: optional costs, spree modes, per-mode
   targets, eventual mana-payment choices. Finite at current pool size, but this
   is exactly WHY per-action `enumerate` hooks (smart) beat a declarative domain
   product (can't be).
