# Card Table — browser client

A WebGL (PixiJS v8) client for the card game rule engine, styled after
Hearthstone / MTG Arena: fanned hand, drag-to-play, bezier targeting arrow,
procedural card art, damage splats, particles and turn banners. No image
assets — every texture is generated at runtime.

```bash
npm install
npm run dev            # vite dev server
npm run build          # typecheck + production build
npm run test:headless  # fast in-process e2e (no browser) — run on every change
npm test               # test:headless + build
npm run test:e2e             # browser e2e: build once, one preview, all UI scripts
npm run test:e2e -- smoke    # a single browser script (substring filter)
```

URL parameters: `?seed=<any>` for a fully deterministic match,
`?fast=N` to speed all animation N×, `?testmode=1` for e2e (zero animation +
cheapest render: resolution 1×, MSAA off — overridable with `?res=`/`?aa=`).

## How it talks to the engine

The engine is pure, headless TypeScript — it runs in the browser as-is. The
client imports the **source** of the sibling checkout
(`../card-game-engine/src`) via the `@engine` alias (declared in both
`vite.config.ts` and `tsconfig.json` `paths`); no build of the engine package
is needed. If either directory moves, update both configs.

The client never touches the engine directly — it holds **one seat** of a
match session (`@engine/session`): a `LocalMatchSession` hosts the rules and
a greedy bot in the other chair, and the seat receives only
`playerView`-redacted state and `playerDelta`-scrubbed journals, JSON
round-tripped. The same client code works unchanged when the local host is
swapped for a worker or socket server — it cannot tell a bot from a remote
human, and it never holds information its player shouldn't see.

Three ideas shape the whole client:

1. **Affordances are the host's answer** — every update carries `actions`,
   the host's `availableActions` for this seat. Playable glows, attack-ready
   rings, target highlights, hero-power state and the end-turn button are all
   lookups into that list (`isPlayable`/`attackTargets`/… in
   `games/hearthstone/engine.ts`); the client re-derives zero game rules.
   `probe` remains as a pre-submit check, and the host re-validates every
   submit regardless.
2. **The scrubbed delta drives animation** — each update carries this seat's
   journal of what happened, including *attempts that were replaced* (a
   Divine Shield hit arrives as `DAMAGE_TARGET` + `meta.replacedByEffect` →
   the golden shield-pop). Entries redacted for this seat name no entity and
   their fx simply skip. `games/hearthstone/animator.ts` walks the journal
   for juice; it never computes rules.
3. **`Table.sync(view)` is authoritative** — after the juice plays, the scene
   reconciles against the seat's view (create/destroy/move sprites, restyle
   stats). Animation can be wrong for 300ms; the board never lies. Updates
   queue in `SessionClient` and the controller pumps them one at a time, so a
   whole bot turn arriving in one burst still animates step by step.

## Setup shell

Opening the client with **no URL params** shows the setup shell (DOM, not
Pixi — meta-UI wants inputs and scrolling lists): pick a game, your deck, the
AI's deck, an optional seed, and start. It includes a deck builder (card pool
from each adapter's `meta`, per-game deck rules validated live: HS 30 cards /
2 copies; MTG 60+ / 4 copies, basics unlimited; HS decks carry a hero power).
Decks persist in localStorage behind `shell/deckStore.ts` — a deliberately
small interface the planned LAN lobby server will re-implement server-side.
Deep links skip the shell: `?game=…&seed=…&deck=<name>&aideck=<name>`
(e2e uses these; `deck`/`aideck` resolve against builtin + saved deck names).

## Games

`?game=hearthstone` (default) — the polished adapter: vs a host-side greedy
bot, full animation pipeline. `?game=mtg` — the protocol/adapter TEST BENCH:
vs a host-side greedy bot (the golden driver's policy), Arena-style priority
control in three modes (persisted; mode button bottom-right):

- **Full control** — every priority window is a manual pass.
- **Smart** (default) — auto-pass except at *forced* stops (your pending
  choices, a live stack, a block decision) and at phases you've **marked**:
  the phase strip carries two clickable stop-dot columns, gold = your turn
  (default: main1, attackers, main2), red = opponent's turn (default: none —
  mark their end step to hold up Flash/instants). Castability alone does not
  hold an empty-stack window; that's what stops are for.
- **Pass turn** — one-shot button: passes everything (live stack included)
  until the current turn ends or a forced stop appears.

`?autopass=0` boots into Full; `?hotseat=1` switches to two human seats (the
rendered perspective follows whoever must act). Click-first controls, no
animation pump. Every MTG interaction is driven by the seat's
`availableActions`: hand clicks play lands or open cast pickers, permanent
clicks tap/activate (or toggle attackers / stage blocks in combat), the stack
renders as a side panel, and pending choices (London mulligan, scry, picks,
discard, damage assignment, trigger order) render as per-template overlays
that probe answers before submitting.

## Layout: shared core vs. game adapter

```
src/
  core/       game-agnostic, engine-agnostic: tween engine, procedural
              textures/art, particle FX layer
  runtime/    game-agnostic, engine-shaped: targeting arrow, ArtLibrary
              (two-tier assets + procedural fallback), Toast/GameOverOverlay,
              perf runtime, the GameAdapter contract
  games/
    hearthstone/   the Hearthstone adapter: engine bridge, greedy AI,
                   card/minion/hero sprites, board layout, delta animator,
                   mulligan overlay, match controller
```

`games/mtg/` is that second adapter, live: it reuses `core/` + `runtime/`
and supplies its own zones, card faces, offer-driven interactions and choice
overlays. What both adapters share is the protocol (seat views + scrubbed
deltas + availableActions) — what stays per-game is presentation policy, the
same split the engine makes between core and DSL. The `GameAdapter` contract
(`runtime/adapter.ts`) is deliberately tiny (preload/start) while the seams
are still settling.

## e2e — two tiers

`e2e/` holds two populations, run by two npm scripts. **Agent policy lives in
`CLAUDE.md`; the short version: typecheck + `test:headless` on every change,
`test:e2e` (prefer the single relevant script) only when you touch
rendering/interaction code.**

- **Headless** (`e2e/*.ts`, including `*.test.ts`) — in-process
  `LocalMatchSession` proofs and pure coverage guards (shape/choice/action
  reachability). No browser, no build, no server. `npm run test:headless` runs
  them all in parallel via tsx (~6s); `-- <name>` filters.
- **Browser** (`e2e/*.mjs`) — drive the real UI with Playwright + system
  Chromium (software GL). They use two debug hooks on `window.__game`:
  `debugState` (current state), `debugTry`/`debugIntent` (dry-run / inject an
  intent as if the UI produced it). Real-mouse paths (mulligan clicks, hover,
  drag-to-play, end turn) are exercised in `smoke.mjs`. Under SwiftShader the
  app runs at a few FPS, so scripts pass `?fast=6` and poll state rather than
  sleep — each is ~30–90s.

`npm run test:e2e` (`e2e/run-browser.mjs`) **builds once, boots one
`vite preview`, and runs the browser scripts concurrently** against it (up to
`E2E_CONCURRENCY`, default 4; each its own chromium, URL injected as `argv[2]`,
so every script still runs standalone, e.g.
`node e2e/smoke.mjs http://localhost:4611/`). This shares the ~12s build that
booting per script would otherwise repeat. Scripts boot with `?testmode=1`
(zero animation + cheapest render) and await sync signals rather than sleeping,
so the tier stays inside its wall-clock budget (headless ≤ 30s, browser ≤ 4min —
the runner reports RED and exits non-zero if a tier runs over, naming the
slowest scripts). `fullgame.mjs` runs turn-capped in the tier (default 15);
`node e2e/fullgame.mjs <url> --full` is the uncapped nightly variant. See
`CLAUDE.md` for the full test-mode / budget policy. Infra-limited scripts needing
the socket server on :4620 — `mp.mjs` (browser) and `net-disconnect.test.ts`
(headless) — are excluded from the default sweeps; run them via the server
harness.

## Card text & art

Oracle text, race lines and art references live **on the DSL card defs**
(`text` / `race` / `art`) — the client renders them; the engine never reads
them. Assets ship in the engine repo in **two tiers** (fetched by the
engine's `scripts/fetch-*-art.mjs`):

- **Full card renders** (`assets/full/<id>.png`) — used as-is wherever the
  card is a static presentation: hand, mulligan, enemy-play reveals, the
  hover inspector. Stats/cost/text are baked into the render.
- **Art crops** (`assets/<id>.jpg`) — used for LIVE entities (battlefield
  tokens, hero portraits, power buttons) where the client re-renders stats,
  damage, buffs and status dressing around the art.

`games/hearthstone/art.ts` glob-imports both tiers through the `@engine`
alias, preloads + GPU-warms them at boot, and falls back per-key to the
deterministic procedural card face (tokens, new cards), so the game never
depends on assets existing. Caveat for future mechanics: anything LIVE is
invisible on a baked render — in-hand cost modifiers etc. must be overlaid
when they differ from the printed value.

## Controls

One gesture, two grips — they behave identically:
- **Hold & drag**: press a card / ready minion / hero power, drag, release on
  the target (or the board for untargeted plays).
- **Click, move, click**: a quick click arms the same action "sticky" — the
  card follows the cursor (or the arrow aims) with no button held; a second
  click commits. Clicking an invalid spot snaps back / cancels.
- **Right-click or Esc** cancels either grip at any point.
- **Inspect**: hover any battlefield minion, weapon, or hero power (~¼s) to
  see the full card face with oracle text; tapping a non-actionable minion
  shows it immediately.

## Performance

Built for buttery on weak hardware; measure before believing:

- **Perf HUD**: press `` ` `` in-game (or open with `?perf=1`) — FPS, avg/worst
  frame ms, long-frame count, per-frame sparkline, current render resolution.
- **Adaptive resolution**: frame times are watched continuously; the renderer
  sheds resolution in 0.25 steps before it drops frames, and climbs back when
  there's headroom. Pin it with `?res=1` (also disables adaptation);
  `?aa=0` disables MSAA.
- Boot **pre-uploads all textures** to the GPU so a card's first appearance
  never hitches; `powerPreference: 'high-performance'` requests the discrete
  GPU on dual-GPU laptops.
- Rules the codebase follows (keep them when reskinning): scenery lives in
  `eventMode: 'none'` layers (zero hit-test cost); no filters — glows are
  additive sprites; every `ticker.add` has a matching remove on destroy
  (restart leaks animate corpses); transient FX self-destroy.

When the real skin lands, the next levers (deliberately not built yet):
per-template card-face caching to RenderTextures (one quad per card instead
of ~15 objects + 4 texts), a texture atlas for art crops if the pool grows,
and sprite pooling for FX if density increases.
