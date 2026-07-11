# Deferred: DSL→client connection-strengthening ideas

Status: **DEFERRED** (2026-07-10). The existing test stack — engine suite (800
suites / 4877 tests), the headless affordance-completeness sweep (all ~590
cards), the seat-playability fuzz ratchet, the interaction-shape conformance
suite, and the browser trajectory tier — already gets us "mostly there" on the
guarantee that every DSL-declared action is reachable and host-accepted through
a rendered affordance. These four ideas would harden it further but are NOT
blockers for playtesting or deployment. Priority right now is playtesting +
deployment toward dedicated premium clients. Revisit when the core loop is
stable.

## 1. Determinism / replay gate (quality ratchet)
Record (seed, action-log) from any session and assert a fresh replay produces a
byte-identical state trajectory. We already have golden canaries per game; this
generalizes it to arbitrary sessions (esp. playtest sessions) so any
nondeterminism regression is caught immediately. **Value:** protects the
replayability invariant the whole engine rests on. **Cost:** medium — need a
session recorder + replay harness in `src/session/`.
**DELIVERED 2026-07-11.** The seat-fuzzer now records every match's
root-action transcript (`MatchResult.transcript`) and can be driven FROM one
(`RunOptions.script` — all per-step invariants stay live) plus each seat's
final redacted view (`finalViews`). `src/tests/replay-gate.test.ts` plays a
seeded fuzz match per game (MTG/HS/GA), rebuilds the session, replays the
transcript, and asserts every seat's final view is byte-identical. The same
script mechanism is the repro-harvest spine (item 3) and mirrors the takeback
replay path, so all three share one proven mechanism.

## 2. Conservation invariants (bug-class killer)
Assert global conservation laws after every dispatch in fuzz/golden runs: card
count conserved across zones (nothing vanishes/dupes except by explicit
create/destroy), mana pools non-negative, life totals only change via logged
effects, counter totals reconcile. **Value:** catches an entire class of "card
leaked / duplicated / debuff applied for free" bugs generically instead of
one-card-at-a-time. **Cost:** low–medium — a post-dispatch invariant checker
hooked into the existing fuzz loop.
**DELIVERED 2026-07-11 (card conservation, the highest-value law).** The
full-truth self-play driver (`mtg-enumeration-soundness.test.ts`) asserts every
25 steps that the MULTISET of deck-origin cards (`/_card_\d+$/` ids) across all
zones is byte-identical to step 0 for the entire game — deck cards may only
move zones, never vanish or duplicate (tokens/abilities mint+cease freely).
Placed in the full-truth suite rather than the seat fuzzer deliberately: seat
views are redacted, so only the host side can count hidden zones honestly.
**Remaining laws DELIVERED 2026-07-11**: (2) mana-pool WELL-FORMEDNESS — every
floating pool (general/restricted/artifact/legendary/combat/haste) must stay a
pure mana-symbol string every step; (3) LIFE-CHANGE PROVENANCE — each step's
health movement must equal the sum of that step's journaled health writes.
The provenance ledger encodes the life-loss chokepoint's journal shape (a
negative health add appears twice: the replaced original and the applied
`ll: true` re-emission — only the marked twin counts), which the law itself
surfaced on its first run. Same full-truth driver as the card law.

## 3. Repro-harvest loop (playtesting force-multiplier — keep on radar)
When a playtest session (human or fuzz) hits an error/wedge/violation,
auto-serialize the (seed, action-log, failing assertion) into a permanent
regression fixture under the test suite. Turns every bug found while playing
into a locked test with zero manual authoring. **Value:** directly serves the
playtesting phase — this is HOW playtest findings become permanent coverage.
Of the four, this is the one most worth pulling forward if playtesting starts
surfacing bugs faster than we can hand-write tests. **Cost:** medium.
**DELIVERED 2026-07-11 (fuzz side).** A violating seat-fuzz match is
auto-serialized (game, seed, harness meta, violations, root-action TRANSCRIPT —
policy-independent, unlike a seed-only repro) into
`engine/src/tests/fixtures/repro/<game>-<seed>.json` by
`src/conformance/repro-harvest.ts`, wired via `CampaignSpec.onMatch` in the
fuzz suite. `repro-regression.test.ts` replays every checked-in fixture with
all invariants live and asserts it stays clean; falsification tests prove a
divergent/regressed transcript records PARITY rather than passing vacuously.
Workflow: red fuzz run prints the fixture path → fix → commit fixture with the
fix. REMAINING (human side): harvesting a HUMAN playtest session needs the
server to expose its LocalMatchSession root-action log (already kept for
takebacks) — pull that when a dogfood bug next needs a hand-authored repro.

## 4. Wire-contract goldens (premium-client enabler)
Snapshot the exact `playerView` / `playerDelta` / `availableActions` /
interaction-shape wire payloads for representative scenarios as goldens, so any
change to the seat-facing contract is a visible, reviewed diff. **Value:** a
dedicated premium client builds against this wire contract; goldens make the
contract a stable, versioned surface that can't drift silently under the client.
**Cost:** low — serialize + snapshot at the seat boundary (JSON already
round-trips there).
**DELIVERED 2026-07-11.** `engine/src/tests/wire-contract-golden.test.ts` +
its snapshot file freeze (1) the STATIC contract — the full choice-template →
answerShape-kind table — and (2) the DYNAMIC surface via a scripted
LocalMatchSession match driven ONLY through offered actions: initial redacted
view, availableActions offers, per-seat SeatUpdate events (P1's own keep vs
P2's scrubbed copy — verified zero identity leak), a pending choice with its
enumerated SUBMIT_CHOICE offers, and the SeatError shape. Deterministic
(re-run in --ci reproduces all 9 snapshots). Regenerate with
`npx jest -u src/tests/wire-contract-golden` in the same commit as any
intended contract change.

## 5. Offer-driven bot (deferred 2026-07-10)
Replace the hand-coded bot heuristics (open TODO about re-teaching it rules)
with a host-side policy that SELECTS among the host's enumerated
`availableActions` — the same seat-contract surface the client and the
Affordance-Completeness suite consume. Properties: can never make an illegal
play; automatically supports every new card whose DSL enumerates offers (zero
per-card bot upkeep); improves via one evaluation function. **Origin note:**
this was first raised as a hunch about the browser-tier hang — that turned out
to be testmode event-loop starvation (see BROWSER-TIER-DIAGNOSIS.md), not the
bot, so there is no urgency. Pull it forward when playtesting wants a stronger
opponent, or when bot upkeep next causes friction. Host-side `BotDriver`
policies run over full truth (`src/simulation/greedy.ts` is the stepwise HS
reference); `simulate.ts` stays untouched (goldens lock its trajectory).
**IN PROGRESS 2026-07-11 (architecture delivered, strength open).** New
`bots/` workspace (`@cardinal/bots` — user call: a bot that plays through the
enumerated offer surface is a CLIENT of the session API, a peer of the browser
client, so it doesn't belong inside the engine; the engine keeps simulate.ts
goldens + the conformance fuzzer). `bots/src/mtg-offer-bot.ts` plays full
games exclusively through availableActions/choice offers (casts the whole
cube, zero per-card code, never-illegal by construction) with
dispatch→quiescence-rollout→evaluate scoring at ~2ms/move.
`bots/scripts/arena.ts` is the fitness function (vs greedy, decks alternated).
Measured 4-8 vs greedy (a race-pressure eval variant measured 0-12): board is
over-valued vs damage, so it under-attacks developed boards. Greedy remains
the client's play bot until the arena shows parity; eval changes require an
arena run in the same commit.

## 6. Undo support (deferred 2026-07-10)
Two distinct undo affordances, both surfaced by dogfooding (an accidental land
tap during combat):
- **(a) Netplay global undo** — a toggleable lobby feature, lichess-style
  takeback with opponent consent: either player may request to rewind the last
  action(s); the game rewinds only if the opponent agrees. Opt-in per lobby so
  competitive matches can disable it. Requires host-side state rewind (the
  determinism/replay spine in item 1 makes this cheap — rewind = replay the
  action-log minus the tail).
  **DELIVERED 2026-07-10 (v1).** `allowTakebacks` lobby toggle (default ON,
  `createLobby`/`LobbyInfo`), `requestTakeback`/`respondTakeback` consent
  protocol (server routes the offer, rewinds only on ACCEPT),
  `LocalMatchSession.takeback(seat)` = deterministic replay of the log minus the
  requester's last root (and its tail); the resync streams through the normal
  redacted seat feed (full view resync, mirroring resume). Client: REQUEST
  TAKEBACK in the session bar, an ACCEPT/REFUSE consent modal, and a
  "Takeback: rewound <action>" toast + log line. Tests:
  `engine/src/tests/takeback.test.ts` (rewind determinism, refusal no-op,
  redaction preserved, toggle off). **v1 CAVEAT — hidden information:** a
  takeback may rewind an action that revealed hidden info (e.g. a card seen
  during resolution). v1 does NOT refuse those; **consent covers it** — the
  opponent only accepts a rewind of information they agree to un-see, and the
  rewound state re-redacts normally at the seat feed (nothing extra leaks). A
  stricter "refuse-if-revealed" rule is future work if competitive play wants it.
  Only the requester's LAST root is rewound in v1 (requester-chosen depth is
  future work).
- **(b) Local legal undo** — for non-consequential, information-neutral actions
  that reveal nothing and commit nothing (e.g. untapping a land before its mana
  is spent; Arena ships exactly this). No opponent consent needed because the
  action carried no game-state consequence the opponent observed. Scope: only
  actions the engine can prove reversible with no hidden-information leak and no
  triggered side effects. **Origin:** 2026-07-10 dogfooding (accidental land tap
  during combat). **Cost:** (b) low–medium (needs an engine "reversible action"
  predicate), (a) medium (consent protocol + rewind, leans on item 1).
  **DELIVERED 2026-07-11 (b).** SESSION-level neutrality proof (engine core
  untouched): `LocalMatchSession.canLocalUndo/localUndo` rewinds a seat's LAST
  root action iff its journal contains only raw counter writes (DSL entries are
  pure nodes; unknown primitives fail closed), consumed no randomness, every
  seat's playerDelta equals the true journal (nothing redacted from anyone), no
  later root built on it, re-dispatch reproduces the live state byte-for-byte,
  and its type isn't game-vetoed (`localUndoExclude` — MTG/GA EXCHANGE_PRIORITY,
  HS END_TURN: journal-neutral but strategically meaningful). SERVER: a
  takeback request tries localUndo FIRST — instant rewind (cause LOCAL_UNDO),
  no consent modal, works even with consent takebacks disabled; everything else
  falls through to the consent protocol unchanged. ZERO new client UI (same
  REQUEST TAKEBACK button; instant resolution + a log line). Tests:
  `engine/src/tests/local-undo.test.ts` (6 proofs incl. byte-identical
  restoration at both seats) + `client/e2e/net-takeback.test.ts` scenario C
  (24/24 over a real socket; A/B prove non-neutral actions still route through
  consent).

## 7. Art delivery: runtime static, not build-baked (deferred 2026-07-11)
Art is currently baked into the client build (`import.meta.glob('@assets/…')`),
so every build machine needs the gitignored 128M `assets/` present BEFORE
`vite build` — an assets-less build silently ships with no card images (bit the
live VPS deploy 2026-07-10). Refactor to runtime static URLs (Caddy/any static
host serves `assets/`; art changes need no rebuild). Fold into the client
promotion pass; also the right shape for the premium client.

## 8. Dockerized deploy + CI/CD (planned NEXT WEEK, 2026-07-11)
User will restart the VPS fresh. Deliverables: Dockerfile(s) + compose (Caddy
container: static + wss proxy; server container; client built inside the image),
asset fetch during image build/init (never rsync-from-laptop), push-to-main
auto-deploy (Actions build + webhook/watchtower or a VPS runner — simplest
wins), one fresh-VPS setup script, docs replace the manual /srv+systemd ritual.
Interim: `scripts/deploy-vps.sh` (in repo) does pull→build→publish→conditional
restart today. **Origin:** manual-deploy friction after the live IONOS setup.

---
When picking these up, sequence suggested at defer time: **2 then 1** (cheap,
high bug-catch), **3** when playtesting is active, **4** right before starting a
dedicated client, **5** when playtesting wants a stronger opponent, **7** inside
the promotion pass, **8** next week (user-scheduled).
