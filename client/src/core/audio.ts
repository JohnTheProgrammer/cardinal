// ─── Prompt chime (game-agnostic) ────────────────────────────────────────────
// A short WebAudio alert the client plays when the local player must ACT —
// resolve a pending choice, or a reactive priority stop on the opponent's turn.
// Deliberately self-contained: the tone is SYNTHESIZED (no audio assets to ship
// or lazy-load), so this module drops into any client unchanged.
//
// Browser autoplay policy blocks sound until a user gesture, so the AudioContext
// is created lazily and resumed on the first pointer/key event (installAudioUnlock).
// Before that unlock, playPromptChime() is a silent no-op — never an error.

const MUTE_KEY = 'cgc-audio-muted';

let ctx: AudioContext | null = null;
let installed = false;
let muted = ((): boolean => {
  try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; }
})();

function ensureCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  if (!ctx) ctx = new AC();
  return ctx;
}

/** Resume the AudioContext on the first user gesture (autoplay policy). Safe to
 *  call more than once; only the first installs the listeners. */
export function installAudioUnlock(): void {
  if (installed) return;
  installed = true;
  const resume = (): void => {
    const c = ensureCtx();
    if (c && c.state === 'suspended') void c.resume();
  };
  window.addEventListener('pointerdown', resume, { passive: true });
  window.addEventListener('keydown', resume, { passive: true });
}

export function isAudioMuted(): boolean { return muted; }

export function setAudioMuted(m: boolean): boolean {
  muted = m;
  try { localStorage.setItem(MUTE_KEY, m ? '1' : '0'); } catch { /* private-mode storage */ }
  return muted;
}

export function toggleAudioMuted(): boolean { return setAudioMuted(!muted); }

/** A soft two-note prompt (a rising perfect fourth, ~200ms) with a gentle
 *  attack/decay so it alerts without jarring. No-op while muted or not yet
 *  unlocked by a user gesture. */
export function playPromptChime(): void {
  if (muted) return;
  const c = ensureCtx();
  if (!c || c.state !== 'running') return; // not unlocked yet — stay silent
  const now = c.currentTime;
  for (const n of [{ f: 659.25, t: 0 }, { f: 880, t: 0.09 }]) { // E5 → A5
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = 'sine';
    osc.frequency.value = n.f;
    const t0 = now + n.t;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.16, t0 + 0.012); // fast soft attack
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.13); // short decay
    osc.connect(g);
    g.connect(c.destination);
    osc.start(t0);
    osc.stop(t0 + 0.15);
  }
}
