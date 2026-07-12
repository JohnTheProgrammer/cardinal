// Unit proofs for the smart-priority behavior. PriorityControl only *type*-imports
// from the engine, so it runs headless under tsx.
//   npx tsx e2e/priority-stop.test.ts
(globalThis as any).localStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const { PriorityControl } = await import('../src/runtime/priorityControl.ts');

const COMBAT_STOPS = ['combat_attackers', 'combat_blockers'];
const MINE = ['main1', ...COMBAT_STOPS, 'main2'];
const THEIRS: string[] = []; // Arena default: opponent-turn stops are reactive, not fixed marks

let failures = 0;
const ok = (c: boolean, l: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) failures++; };
const pass = { type: 'EXCHANGE_PRIORITY', playerId: 'p1', payload: {} };
const castOffer = { type: 'CAST_SPELL', playerId: 'p1', payload: { cardId: 'bolt' } };

/** Build a control where `me` is the perspective, the active player is `active`,
 *  in `phase`, with the given offered `actions`. Returns autoPassArmed after one
 *  decision: true = it auto-passes, false = it holds and asks. */
function decide(opts: {
  active: string; me: string; phase: string; actions: any[]; mode?: 'full'; stack?: number; passTurn?: boolean;
  stopsMine?: string[];
  /** entityId of the top stack object + its controller (defaults: spell shape, opponent's). */
  topEntity?: string; topOurs?: boolean;
}): boolean {
  const control = new (PriorityControl as any)({
    storageKey: 'cgc-mtg-test',
    defaultStopsMine: opts.stopsMine ?? MINE,
    defaultStopsTheirs: THEIRS,
    forcedFull: opts.mode === 'full',
    view: () => ({ turnState: { turnNumber: 3, activePlayerId: opts.active, phaseId: opts.phase }, fields: { pending_choices: [], stack: Array(opts.stack ?? 0).fill({ entityId: opts.topEntity ?? 'lightning_bolt', counters: { controller: opts.topOurs ? opts.me : 'someone_else' } }) } }),
    actions: () => opts.actions,
    perspective: () => opts.me,
    passOffer: (acts: any[]) => acts.find(a => a.type === 'EXCHANGE_PRIORITY'),
    extraHold: () => false,
    isDisposed: () => false,
    isGameOver: () => false,
    submit: () => {},
    setInput: () => {},
    onHold: () => {},
    onControlsChanged: () => {},
    // mirror the MTG controller's wiring exactly
    hasReactivePlay: () => opts.actions.some((a: any) => a.type === 'CAST_SPELL' || a.type === 'ACTIVATE_ABILITY'),
    reactivePhases: new Set(['combat_attackers', 'combat_blockers', 'combat_damage']),
  });
  if (opts.passTurn) control.togglePassTurn(); // one-shot "pass turn" engaged (stamps turn 3)
  control.maybeAutoPass();
  return control.autoPassArmed; // true = auto-passed, false = held
}

// ── opponent-turn combat is REACTIVE now (Arena default THEIRS=[]): stop only
//    when you actually hold a play, not on a fixed phase mark ──
ok(decide({ active: 'p2', me: 'p1', phase: 'combat_attackers', actions: [pass] }) === true,
  'defender AUTO-PASSES opponent combat_attackers with no play (Arena reactive default)');
// batch 6 E — REACTIVE COMBAT WINDOWS: a declared combat step is the last
// chance to act before blocks/damage, so a real play HOLDS it even unmarked.
ok(decide({ active: 'p2', me: 'p1', phase: 'combat_attackers', actions: [pass, castOffer] }) === false,
  'defender HOLDS opponent combat_attackers with an instant (reactive combat window, batch 6 E)');
const manaOffer = { type: 'ACTIVATE_MANA_ABILITY', playerId: 'p1', payload: { cardId: 'island' } };
ok(decide({ active: 'p2', me: 'p1', phase: 'combat_attackers', actions: [pass, manaOffer] }) === true,
  'defender AUTO-PASSES opponent combat_attackers with ONLY mana abilities (mana-only sweeps on)');
ok(decide({ active: 'p1', me: 'p1', phase: 'combat_attackers', actions: [pass, castOffer], stopsMine: ['main1', 'main2'] }) === false,
  "attacker HOLDS their own UNMARKED combat_attackers when holding a trick (the batch-6 report: stops toggled off must not blind-pass into blockers)");
ok(decide({ active: 'p1', me: 'p1', phase: 'combat_attackers', actions: [pass], stopsMine: ['main1', 'main2'] }) === true,
  'attacker with no play AUTO-PASSES their own unmarked combat_attackers (no dead click)');
ok(decide({ active: 'p1', me: 'p1', phase: 'combat_damage', actions: [pass, castOffer], stopsMine: ['main1', 'main2'] }) === false,
  'combat_damage is reactive too (first-strike/pump windows)');
ok(decide({ active: 'p2', me: 'p1', phase: 'combat_blockers', actions: [pass] }) === true,
  'defender AUTO-PASSES opponent combat_blockers with no play (real block declaration is a pending choice / extraHold)');
// ── your OWN combat still stops by default (MINE keeps the combat marks) ──
ok(decide({ active: 'p1', me: 'p1', phase: 'combat_attackers', actions: [pass] }) === false,
  'attacker holds at their own combat_attackers');
ok(decide({ active: 'p1', me: 'p1', phase: 'combat_blockers', actions: [pass] }) === false,
  'attacker holds at their own combat_blockers (respond to blocks)');

// ── the OLD castability hold is GONE: an unmarked empty opponent window never
//    stops the sweep just because you HOLD an instant. You stop there only by
//    MARKING the phase or with a live stack (see the stack-stop block below). ──
ok(decide({ active: 'p2', me: 'p1', phase: 'main1', actions: [pass, castOffer] }) === true,
  'defender AUTO-PASSES opponent main1 even holding an instant/flash (empty stack, unmarked — no castability stop)');
ok(decide({ active: 'p2', me: 'p1', phase: 'main1', actions: [pass] }) === true,
  'defender AUTO-PASSES opponent main1 with an empty hand — stays fluid');

// ── an available ACTIVATED ABILITY (fetchland / man-land) likewise does NOT
//    hold an empty opponent window ──
const fetchOffer = { type: 'ACTIVATE_ABILITY', playerId: 'p1', payload: { source: 'bloodstained_mire' } };
ok(decide({ active: 'p2', me: 'p1', phase: 'main1', actions: [pass, fetchOffer] }) === true,
  'defender AUTO-PASSES opponent main1 with only a fetchland ability available (empty window is not a hold)');
ok(decide({ active: 'p2', me: 'p1', phase: 'combat_start', actions: [pass, fetchOffer] }) === true,
  'defender AUTO-PASSES combat_start holding only a fetchland (combat_start is NOT a declared-combat window)');
ok(decide({ active: 'p2', me: 'p1', phase: 'combat_attackers', actions: [pass, fetchOffer] }) === false,
  'defender HOLDS opponent combat_attackers with a non-mana ability (Arena counts any real action)');
// but on a LIVE stack an ability IS a real response and still holds
ok(decide({ active: 'p2', me: 'p1', phase: 'main1', actions: [pass, fetchOffer], stack: 1 }) === false,
  'defender HOLDS on a live stack with a non-mana ability response (fetch/pump can respond to the stack)');

// ── an unmarked own phase with an instant likewise auto-passes (own-turn fluid) ──
ok(decide({ active: 'p1', me: 'p1', phase: 'combat_start', actions: [pass, castOffer] }) === true,
  'active player auto-passes their own unmarked phase even holding an instant (own-turn stays fluid)');

// ── smart stack-stop: a live stack only holds you if you can respond ──
ok(decide({ active: 'p2', me: 'p1', phase: 'combat_start', actions: [pass], stack: 1 }) === true,
  'live stack on an UNMARKED phase with no response auto-resolves (no dead pass click)');
ok(decide({ active: 'p2', me: 'p1', phase: 'combat_start', actions: [pass, castOffer], stack: 1 }) === false,
  'live stack HOLDS when you have an instant/flash response');
const abilityOffer = { type: 'ACTIVATE_ABILITY', playerId: 'p1', payload: {} };
ok(decide({ active: 'p2', me: 'p1', phase: 'combat_start', actions: [pass, abilityOffer], stack: 1 }) === false,
  'live stack HOLDS when you have a non-mana ability response');
// a live OPPONENT stack object with a response in hand holds (the classic case)
ok(decide({ active: 'p1', me: 'p1', phase: 'combat_start', actions: [pass, castOffer], stack: 1 }) === false,
  'opponent stack object + response in hand holds');
// ── OWN-TOP rule (batch 4 E): your own fresh top-of-stack auto-passes ──
ok(decide({ active: 'p1', me: 'p1', phase: 'main1', actions: [pass, castOffer], stack: 1, topOurs: true, topEntity: 'lightning_bolt', stopsMine: [] }) === true,
  'your own fresh SPELL auto-passes even holding another instant (batch 4 — no per-cast click)');
ok(decide({ active: 'p1', me: 'p1', phase: 'main1', actions: [pass, castOffer], stack: 1, topOurs: true, topEntity: 'agathas_soul_cauldron_ability', stopsMine: [] }) === true,
  'your own ABILITY likewise auto-passes (batch 4; a batch-7 hold here was built on a misread report and reverted)');
// an opponent ABILITY on the stack holds when you can respond — the ACTUAL
// batch-7 scenario (the cast-availability half lives in the engine suites)
ok(decide({ active: 'p1', me: 'p1', phase: 'main1', actions: [pass, castOffer], stack: 1, topEntity: 'agathas_soul_cauldron_ability', stopsMine: [] }) === false,
  "an OPPONENT's ability + a response in hand HOLDS the window (batch 7 E true scenario)");
// a MARKED stop still holds even with a stack you cannot respond to
ok(decide({ active: 'p1', me: 'p1', phase: 'main1', actions: [pass], stack: 1 }) === false,
  "marked stop (your main1) still holds an OPPONENT'S unanswerable stack");
// batch 8 J: your own fresh cast auto-passes EVEN AT the marked main — the
// default main1/main2 marks made batch 4's rule unreachable where most casts
// happen (every main-phase cast demanded a manual RESOLVE).
ok(decide({ active: 'p1', me: 'p1', phase: 'main1', actions: [pass, castOffer], stack: 1, topOurs: true }) === true,
  'your own fresh cast at your OWN MARKED main still auto-passes (batch 8 J)');

// ── PASS-TURN (one-shot) is Arena "auto-pass until something happens" ──
ok(decide({ active: 'p2', me: 'p1', phase: 'main1', actions: [pass], passTurn: true }) === true,
  'PASS-TURN skips empty opponent windows');
ok(decide({ active: 'p2', me: 'p1', phase: 'combat_start', actions: [pass], stack: 1, passTurn: true }) === true,
  'PASS-TURN skips a stack spell you CANNOT respond to (keeps flowing)');
ok(decide({ active: 'p2', me: 'p1', phase: 'combat_start', actions: [pass, castOffer], stack: 1, passTurn: true }) === false,
  'PASS-TURN disengages on a stack spell you CAN respond to (does not blind-skip a removal spell)');
ok(decide({ active: 'p2', me: 'p1', phase: 'combat_attackers', actions: [pass, castOffer], passTurn: true }) === true,
  'PASS-TURN sweeps a reactive combat window (explicit "to end of turn" outranks the combat hold)');

// ── PASS-TURN survives an OPPONENT's pending choice (their declare-attackers) ──
// but still disengages on OUR OWN pending decision.
function passTurnSurvives(ownChoice: boolean): boolean {
  const control = new (PriorityControl as any)({
    storageKey: 'cgc-mtg-test', defaultStopsMine: MINE, defaultStopsTheirs: THEIRS, forcedFull: false,
    view: () => ({ turnState: { turnNumber: 3, activePlayerId: 'p2', phaseId: 'combat_attackers' }, fields: { pending_choices: [{}], stack: [] } }),
    actions: () => [pass], perspective: () => 'p1',
    passOffer: (acts: any[]) => acts.find(a => a.type === 'EXCHANGE_PRIORITY'),
    extraHold: () => false, isDisposed: () => false, isGameOver: () => false,
    submit: () => {}, setInput: () => {}, onHold: () => {}, onControlsChanged: () => {},
    hasReactivePlay: () => false,
    ownChoicePending: () => ownChoice,
  });
  control.togglePassTurn(); // stamps turn 3
  control.maybeAutoPass();
  return control.passingTurn;
}
ok(passTurnSurvives(false) === true,
  "PASS-TURN STAYS engaged through the OPPONENT's pending choice (their declare-attackers — defender not dumped into a manual pass)");
ok(passTurnSurvives(true) === false,
  'PASS-TURN disengages on OUR OWN pending choice (a real decision for us)');

// ── FULL control ignores all of it (never auto-passes) ──
ok(decide({ active: 'p2', me: 'p1', phase: 'main1', actions: [pass], mode: 'full' }) === false,
  'FULL mode never auto-passes (castability irrelevant)');
ok(decide({ active: 'p2', me: 'p1', phase: 'combat_start', actions: [pass], stack: 1, mode: 'full' }) === false,
  'FULL mode never auto-passes a live stack either');

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
