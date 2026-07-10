// ─── e2e: decision-information rendering (Issue A + B guards) ─────────────────
// The Affordance-Completeness suite proves offers are REACHABLE and HOST-ACCEPTED
// — not that the human can SEE what they're deciding. These are the cheap guards
// for that gap (client CLAUDE.md; the engine's DECISION-INFORMATION rule is the
// mirror on the DSL side):
//
//   A. A choice about specific cards the chooser can see MUST render those cards.
//      Driven on the two dogfood cases: a shockland's `shockland_entry` (the land
//      the choice's params name) and a surveil land's `surveil` (the deck-top
//      revealed TO the chooser in state.reveals). The overlay must contain ≥1
//      rendered card sprite. (Generic headless assertion isn't feasible — the
//      choice overlay pulls in pixi — so this is the sanctioned browser check.)
//
//   B. A stack ability/trigger pseudo-entity (no art of its own) MUST resolve its
//      SOURCE card's art, never the procedural frame, when the source ships art.
//      Driven on an own-minted activated ability (Agatha's Soul Cauldron harvest).
//
// Run: node e2e/mtg-decision-render.mjs [baseUrl]
import { chromium } from 'playwright-core';

const base = process.argv[2] ?? 'http://localhost:4611/';
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
page.on('pageerror', (e) => console.log('  pageerror:', e.message));
const fails = [];
const check = (ok, label, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? ' — ' + extra : ''}`); if (!ok) fails.push(label); };

// Set a debug scenario and boot into it (no phase advance — a seeded pending
// choice or a seeded stack must survive untouched for the render assertion).
async function loadScenario(name, scenario) {
  await page.addInitScript(({ name, scenario }) => localStorage.setItem(`cgc-scenario-${name}`, JSON.stringify(scenario)), { name, scenario });
  await page.goto(`${base}?game=mtg&scenario=${name}&seed=${name}&testmode=1&autopass=0`);
  await page.waitForFunction(() => window.__game && window.__game.debugActions?.length > 0, null, { timeout: 40000 });
}
// Boot, then advance to our main1 (for scenarios that play a card into a choice).
async function boot(name, scenario) {
  await loadScenario(name, scenario);
  for (let i = 0; i < 14; i++) {
    const ph = await page.evaluate(() => window.__game.debugState.turnState.phaseId);
    if (ph === 'main1') return true;
    await page.evaluate(() => { const p = window.__game.debugActions.find((a) => a.type === 'EXCHANGE_PRIORITY'); if (p) window.__game.debugIntent(p); });
    await page.waitForTimeout(280);
  }
  return false;
}
// pass priority until a pending choice appears (deferred triggers resolve first)
async function resolveToChoice() {
  for (let i = 0; i < 10; i++) {
    const s = await page.evaluate(() => {
      const g = window.__game;
      if ((g.debugState.fields.pending_choices || []).length > 0) return 'choice';
      const p = g.debugActions.find((a) => a.type === 'EXCHANGE_PRIORITY');
      if (p) { g.debugIntent(p); return 'pass'; }
      return 'idle';
    });
    await page.waitForTimeout(320);
    if (s !== 'pass') return s;
  }
  return 'timeout';
}
const overlayCards = () => page.evaluate(() => {
  const ov = window.__game.choices;
  if (!ov?.visible) return { visible: false, cards: [] };
  const ids = []; const visit = (n) => { if (typeof n.instanceId === 'string' && n.instanceId) ids.push(n.instanceId); (n.children || []).forEach(visit); };
  visit(ov); return { visible: true, cards: ids };
});
const playLand = (ent) => page.evaluate((ent) => {
  const c = window.__game.debugState.fields.hand.player_1.find((c) => c.entityId === ent);
  const o = window.__game.debugActions.find((a) => a.type === 'PLAY_LAND' && a.payload?.cardId === c?.id);
  if (o) { window.__game.debugIntent(o); return true; } return false;
}, ent);
// Hover a stack object and read what the Card Info panel RESOLVED — the shared
// pseudo-entity presentation on the HOVER-INFO path (name/text from the meta,
// art from the face sprite). This is the surface the last batch's stack-only
// guard missed (Tishana-hover blank).
const hoverMeta = (stackEntityId) => page.evaluate(async (eid) => {
  const t = window.__game.table;
  const obj = (window.__game.debugState.fields.stack || []).find((o) => o.entityId === eid);
  if (!obj) return { missing: true };
  t.queueInspect([obj], 0, 0);
  await new Promise((r) => setTimeout(r, 130)); // queueInspect fires showInspector at 50ms
  const pg = (t.v2Info?.pages || [])[0];
  let sprite = null; const visit = (n) => { if (n && typeof n.artKey === 'string' && !sprite) sprite = n; (n?.children || []).forEach(visit); };
  if (pg?.face) visit(pg.face);
  return { name: pg?.meta?.name, text: pg?.meta?.text, artKey: sprite?.artKey, procedural: sprite?.artProcedural };
}, stackEntityId);

// ── A1: shockland renders the land the choice names ──────────────────────────
await boot('shockrender', {
  fields: { hand: { player_1: ['steam_vents'] }, deck: { player_1: [{ id: 'd1', entityId: 'mountain' }] }, battlefield: { player_1: [], player_2: [] } },
  counters: { health: { player_1: 20, player_2: 20 } },
});
await playLand('steam_vents');
await resolveToChoice();
{
  const ov = await overlayCards();
  const info = await page.evaluate(() => {
    const ch = window.__game.debugState.fields.pending_choices[0];
    return { head: ch?.entityId, named: ch?.counters?.land };
  });
  // EXACTNESS: the subject row equals EXACTLY the params-named land (no phantoms).
  check(info.head === 'shockland_entry' && ov.visible && ov.cards.length === 1 && ov.cards[0] === info.named,
    'shockland_entry dialog renders EXACTLY its named land', `named=${info.named} cards=${JSON.stringify(ov.cards)}`);
  // PHANTOM-ABSENCE: a stale unrelated reveal must NOT leak into the subject set —
  // contextCards is now params-only, so a visible-but-unnamed reveal is ignored.
  const phantom = await page.evaluate(() => {
    const g = window.__game, st = g.debugState;
    const ch = st.fields.pending_choices[0];
    const chooser = ch.counters.chooser;
    const deckCard = (st.fields.deck[chooser] || []).find((c) => c.entityId !== '');
    const stale = { ...st, reveals: [...(st.reveals || []), { entityId: deckCard?.id, toPlayers: [chooser] }] };
    const ids = g.choices.contextCards(stale, ch, chooser).map((c) => c.id);
    return { ids, staleId: deckCard?.id, named: ch.counters.land };
  });
  check(phantom.ids.length === 1 && phantom.ids[0] === phantom.named && !phantom.ids.includes(phantom.staleId),
    'stale unrelated reveal does NOT leak into contextCards (phantom-absence)', JSON.stringify(phantom));
}

// ── A2: surveil renders the revealed deck-top ────────────────────────────────
await boot('survrender', {
  fields: { hand: { player_1: ['elegant_parlor'] }, deck: { player_1: [{ id: 't1', entityId: 'lightning_strike' }, { id: 't2', entityId: 'shock' }] }, battlefield: { player_1: [], player_2: [] } },
  counters: { health: { player_1: 20, player_2: 20 } },
});
await playLand('elegant_parlor');
await resolveToChoice();
{
  const ov = await overlayCards();
  const info = await page.evaluate(() => {
    const ch = window.__game.debugState.fields.pending_choices[0];
    return { head: ch?.entityId, named: ch?.counters?.cardId };
  });
  // EXACTNESS: the deck-top is now named in the surveil params (postChoice
  // {cardId}), so the row equals exactly it — NOT scraped from state.reveals.
  check(info.head === 'surveil' && ov.visible && ov.cards.length === 1 && ov.cards[0] === info.named,
    'surveil dialog renders EXACTLY the params-named deck-top card', `named=${info.named} cards=${JSON.stringify(ov.cards)}`);
}

// ── B: stack ability resolves SOURCE art (not procedural) ────────────────────
await boot('stackart', {
  fields: {
    battlefield: { player_1: [
      { id: 'cauldron1', entityId: 'agathas_soul_cauldron', counters: { source: 'cauldron1', tapped: false } },
      { id: 'recip1', entityId: 'heartfire_hero', counters: { enteredOnTurn: -5, summoningSickness: false } },
    ], player_2: [] },
    graveyard: { player_1: [{ id: 'gy1', entityId: 'heartfire_hero', owner: 'player_1' }], player_2: [] },
  },
  counters: { health: { player_1: 20, player_2: 20 } },
});
await page.evaluate(() => { const o = window.__game.debugActions.find((a) => a.type === 'ACTIVATE_ABILITY' && a.payload?.abilityKey === 'harvest'); if (o) window.__game.debugIntent(o); });
await page.waitForFunction(() => window.__game.debugState.fields.stack.length > 0, null, { timeout: 4000 }).catch(() => {});
await page.waitForTimeout(700); // let the scoped-preload lazy crop land + re-render
{
  const info = await page.evaluate(() => {
    const t = window.__game.table;
    return window.__game.debugState.fields.stack.map((obj) => {
      const sp = t.stackSprites.find((s) => s.instanceId === obj.id);
      return { entityId: obj.entityId, source: obj.counters?.source, artKey: sp?.artKey, procedural: sp?.artProcedural };
    });
  });
  const abil = info.find((x) => x.entityId === 'agathas_soul_cauldron_harvest');
  check(!!abil && abil.artKey === 'agathas_soul_cauldron' && abil.procedural === false,
    'stack ability resolves source-card art (not procedural)', JSON.stringify(info));
}
// B-hover: the SAME activated ability, asserted on the HOVER-INFO path (shared
// resolver returns non-empty name + text + source art — not the blank frame).
{
  const m = await hoverMeta('agathas_soul_cauldron_harvest');
  check(!m.missing && !!m.name && m.name !== 'Triggered ability' && !!m.text && m.artKey === 'agathas_soul_cauldron' && m.procedural === false,
    'hover-info resolves an ACTIVATED ability (name+text+source art)', JSON.stringify(m));
}

// ── C: hover-info resolves a TRIGGERED ability (deferred_trigger → source) ────
// The generic `deferred_trigger` wrap has an empty name/text and no source in
// its id — everything must come from counters.source through the shared resolver.
await loadScenario('trigrender', {
  fields: {
    battlefield: { player_1: [{ id: 'cauldron2', entityId: 'agathas_soul_cauldron', counters: { source: 'cauldron2', tapped: false } }], player_2: [] },
    stack: [{ id: 'dt1', entityId: 'deferred_trigger', counters: { source: 'cauldron2', triggerKey: 'enters_the_battlefield', triggerLabel: '' } }],
  },
  counters: { health: { player_1: 20, player_2: 20 } },
});
await page.waitForFunction(() => (window.__game?.debugState?.fields?.stack || []).length > 0, null, { timeout: 4000 }).catch(() => {});
await page.waitForTimeout(700); // scoped-preload crop for the source card
{
  const m = await hoverMeta('deferred_trigger');
  check(!m.missing && !!m.name && m.name !== 'Triggered ability' && !!m.text && m.artKey === 'agathas_soul_cauldron' && m.procedural === false,
    'hover-info resolves a TRIGGERED ability (deferred_trigger → source name+text+art)', JSON.stringify(m));
}

// ── D: library-search pile == the deck field contents (no decklist/gy leak) ──
// The modal must render from the chooser's CURRENT deck field — filtered to the
// legal finds — never a static decklist or a graveyard card the player merely
// knows. Seed a forest-tutor choice over a deck of 2 Forests + 1 Island plus a
// Forest in the graveyard; the pile must be exactly the 2 deck Forests.
await loadScenario('searchrender', {
  fields: {
    deck: { player_1: [{ id: 'f1', entityId: 'forest' }, { id: 'f2', entityId: 'forest' }, { id: 'i1', entityId: 'island' }], player_2: [] },
    graveyard: { player_1: [{ id: 'gyf', entityId: 'forest' }], player_2: [] },
    battlefield: { player_1: [], player_2: [] },
    pending_choices: [{ id: 'srch1', entityId: 'nissa_who_shakes_the_world_fetch_forests', counters: { chooser: 'player_1' } }],
  },
  // A real search reveals the library to the chooser; mirror that so the seat
  // view shows the deck cards instead of face-down stubs.
  reveals: [
    { entityId: 'f1', toPlayers: ['player_1'] },
    { entityId: 'f2', toPlayers: ['player_1'] },
    { entityId: 'i1', toPlayers: ['player_1'] },
  ],
  counters: { health: { player_1: 20, player_2: 20 } },
});
await page.waitForFunction(() => window.__game?.choices?.visible === true, null, { timeout: 6000 }).catch(() => {});
await page.waitForTimeout(300);
{
  const ov = await overlayCards();
  const info = await page.evaluate(() => {
    const st = window.__game.debugState;
    return {
      deckForests: (st.fields.deck.player_1 || []).filter((c) => c.entityId === 'forest').map((c) => c.id),
      gy: (st.fields.graveyard.player_1 || []).map((c) => c.id),
    };
  });
  const pileMatchesDeck = ov.cards.length === info.deckForests.length && info.deckForests.every((id) => ov.cards.includes(id));
  check(ov.visible && pileMatchesDeck && !info.gy.some((id) => ov.cards.includes(id)),
    'library-search pile equals the deck field contents (no graveyard/decklist leak)', `pile=${JSON.stringify(ov.cards)} deckForests=${JSON.stringify(info.deckForests)} gy=${JSON.stringify(info.gy)}`);
}

await browser.close();
if (fails.length) { console.log(`\n${fails.length} FAILURE(S): ${fails.join('; ')}`); process.exit(1); }
console.log('\nALL PASS — decision-information rendering guards green.');
