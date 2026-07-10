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

const RESUME_KEY = 'cgc-resume';
let failures = 0;
const ok = (c: boolean, l: string) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${l}`); if (!c) failures++; };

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

  console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(e => { console.error(e); process.exit(1); });
