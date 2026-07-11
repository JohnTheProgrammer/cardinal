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

## 2. Conservation invariants (bug-class killer)
Assert global conservation laws after every dispatch in fuzz/golden runs: card
count conserved across zones (nothing vanishes/dupes except by explicit
create/destroy), mana pools non-negative, life totals only change via logged
effects, counter totals reconcile. **Value:** catches an entire class of "card
leaked / duplicated / debuff applied for free" bugs generically instead of
one-card-at-a-time. **Cost:** low–medium — a post-dispatch invariant checker
hooked into the existing fuzz loop.

## 3. Repro-harvest loop (playtesting force-multiplier — keep on radar)
When a playtest session (human or fuzz) hits an error/wedge/violation,
auto-serialize the (seed, action-log, failing assertion) into a permanent
regression fixture under the test suite. Turns every bug found while playing
into a locked test with zero manual authoring. **Value:** directly serves the
playtesting phase — this is HOW playtest findings become permanent coverage.
Of the four, this is the one most worth pulling forward if playtesting starts
surfacing bugs faster than we can hand-write tests. **Cost:** medium.

## 4. Wire-contract goldens (premium-client enabler)
Snapshot the exact `playerView` / `playerDelta` / `availableActions` /
interaction-shape wire payloads for representative scenarios as goldens, so any
change to the seat-facing contract is a visible, reviewed diff. **Value:** a
dedicated premium client builds against this wire contract; goldens make the
contract a stable, versioned surface that can't drift silently under the client.
**Cost:** low — serialize + snapshot at the seat boundary (JSON already
round-trips there).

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
