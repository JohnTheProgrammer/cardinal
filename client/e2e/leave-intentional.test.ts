// D — "leave must beat auto-reconnect" (user decision 2026-07-10).
// An INTENTIONAL user exit (LEAVE GAME / game-over MAIN MENU) must invalidate
// the sessionStorage resume ticket BEFORE navigating, so main.ts's boot-time
// auto-resume can never rejoin a match the user chose to leave. Accidental
// refresh does NOT go through leaveToMainMenu, so it stays the only resuming
// path — the asymmetry the fix exists to create.
//
// Headless + no server: we drive the resume-ticket lifecycle directly. sessionStorage
// and window.location are stubbed, then connection.ts is imported dynamically so
// its module-load capture of `typeof sessionStorage` sees the stub.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const RESUME_KEY = 'cgc-resume';
let failures = 0;
const ok = (c: boolean, l: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) failures++; };

// ── Per-game affordance guard (class fix, 2026-07-10) ────────────────────────
// The live bug: MTG shipped without routing its LEAVE GAME control through
// leaveToMainMenu (it did a raw window.location nav), so leaving a networked
// match left the resume ticket valid and the next load auto-resumed into it.
// HS/GA routed correctly. This guard FAILS if ANY of the three game tables lacks
// an intentional-leave affordance wired to the chokepoint — so the class can't
// silently recur. Structural (source-level) check: instantiating a pixi Table
// headless is far too heavy, and the wiring is a one-line static fact, so we
// assert on the tables' source the way the codebase already reasons about them.
const GAME_TABLES: { game: string; file: string }[] = [
  { game: 'mtg', file: 'src/games/mtg/table.ts' },
  { game: 'hearthstone', file: 'src/games/hearthstone/table.ts' },
  { game: 'grand-archive', file: 'src/games/grand-archive/table.ts' },
];

function guardPerGameLeave(): void {
  // The shared session bar must actually RENDER a leave affordance that calls
  // the table-supplied onLeave — otherwise wiring onLeave routes nothing.
  const info = readFileSync(resolve(HERE, '../src/ui/v2/infoColumn.ts'), 'utf8');
  ok(/['"]LEAVE GAME['"]/.test(info) && /this\.onLeave\?\.\(\)/.test(info),
    'shared session bar renders a LEAVE GAME affordance that fires onLeave');

  for (const { game, file } of GAME_TABLES) {
    const src = readFileSync(resolve(HERE, '..', file), 'utf8');
    const idx = src.indexOf('.onLeave');
    // 1) the table wires an onLeave handler at all (the affordance is live)
    ok(idx !== -1, `${game}: table wires an intentional-leave handler (.onLeave)`);
    // 2) that handler routes through the single chokepoint, not a bespoke nav —
    //    scan the assignment statement (covers a one-line arrow or a short body)
    const stmt = idx === -1 ? '' : src.slice(idx, idx + 160);
    ok(/onLeave\s*=/.test(stmt) && stmt.includes('leaveToMainMenu'),
      `${game}: LEAVE affordance routes through leaveToMainMenu (the resume-ticket chokepoint)`);
    // 3) and the symbol is actually imported (not a stray token)
    ok(/import\s+\{[^}]*\bleaveToMainMenu\b[^}]*\}\s+from/.test(src),
      `${game}: table imports leaveToMainMenu`);
  }
}

class MemStorage {
  private m = new Map<string, string>();
  getItem(k: string): string | null { return this.m.has(k) ? this.m.get(k)! : null; }
  setItem(k: string, v: string): void { this.m.set(k, v); }
  removeItem(k: string): void { this.m.delete(k); }
}

async function main() {
  const store = new MemStorage();
  (globalThis as any).sessionStorage = store;
  (globalThis as any).window = { location: { href: '', pathname: '/' } };

  const { loadResumeTicket, clearResumeTicket, leaveToMainMenu } = await import('../src/net/connection');

  const ticket = { url: 'ws://x', name: 'Alice', matchId: 'm1', seatToken: 'tok' };
  store.setItem(RESUME_KEY, JSON.stringify(ticket));
  ok(!!loadResumeTicket(), 'a live match ticket is present before leaving');

  // Intentional leave: assert clearing happens BEFORE navigation (the invariant).
  let ticketAtNavTime: unknown = 'unset';
  leaveToMainMenu(() => { ticketAtNavTime = loadResumeTicket(); });
  ok(ticketAtNavTime === undefined, 'ticket is already invalidated at the moment navigation fires (cleared BEFORE nav)');
  ok(!loadResumeTicket(), 'ticket stays cleared after an intentional leave — auto-resume cannot fire on reload');

  // Default navigation path (no arg) reloads the bare path and still clears.
  store.setItem(RESUME_KEY, JSON.stringify(ticket));
  (globalThis as any).window.location.href = '/game?x';
  leaveToMainMenu();
  ok(!loadResumeTicket(), 'default leaveToMainMenu() also invalidates the ticket');
  ok((globalThis as any).window.location.href === '/', 'default navigation returns to the bare path (shell boots)');

  // clearResumeTicket is idempotent / safe when nothing is stored.
  clearResumeTicket();
  ok(!loadResumeTicket(), 'clearing an already-empty ticket is a no-op, not a throw');

  // Per-game structural guard: every game table has a leave affordance wired to
  // the chokepoint (would have caught today's MTG bug — see guardPerGameLeave).
  guardPerGameLeave();

  console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
