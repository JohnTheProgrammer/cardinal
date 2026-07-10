// ─── Persisted UI preferences ────────────────────────────────────────────────
// Small localStorage-backed knobs the player controls at runtime (no settings
// panel yet — adjusted via keybinds, read at render time by the modal surfaces).
//
// modalCardScale: a multiplier applied to card faces shown in the dim-backdrop
// modals (zone browser, choice overlays) so cards can be made bigger/more
// readable. 1 = the tuned default; clamped to a sane range.

const SCALE_KEY = 'cgc-modal-card-scale';
const SCALE_MIN = 0.7;
const SCALE_MAX = 2.0;

const clampScale = (n: number): number =>
  Math.max(SCALE_MIN, Math.min(SCALE_MAX, Number.isFinite(n) ? n : 1));

let scale = ((): number => {
  try {
    const raw = localStorage.getItem(SCALE_KEY);
    return raw ? clampScale(Number(raw)) : 1;
  } catch {
    return 1;
  }
})();

/** Current modal card-size multiplier (1 = default). */
export function modalCardScale(): number {
  return scale;
}

/** Set the multiplier (clamped + persisted); returns the applied value. */
export function setModalCardScale(n: number): number {
  scale = clampScale(n);
  try {
    localStorage.setItem(SCALE_KEY, String(scale));
  } catch {
    /* private-mode / disabled storage: keep the in-memory value */
  }
  return scale;
}

/** Nudge the multiplier by a step (e.g. +0.15 / −0.15); returns the applied value. */
export function bumpModalCardScale(delta: number): number {
  return setModalCardScale(scale + delta);
}
