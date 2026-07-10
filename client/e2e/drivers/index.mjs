// ─── Affordance kind-drivers (closed vocabulary) ─────────────────────────────
// One driver per AFFORDANCE KIND (affordances.ts `AffordanceKind`), NOT per card
// — the affordance vocabulary is closed, so a fixed dozen drivers cover every
// current and future card. Each driver takes a page + an affordance entry (from
// window.__affordances()) and drives it to a host verdict through window.__drive,
// which composes the SAME action the gesture's confirm submits (probe by default;
// submit:true actually plays it). The per-kind split is the contract surface: a
// new kind added to the model without a driver here is an explicit gap.

/** Drive one entry through the hook. `submit` false = dry-run probe (acceptance
 *  without mutating the game — the sweep's fast path); true = play it. */
async function viaHook(page, entry, opts = {}) {
  const submit = opts.submit === true;
  const res = await page.evaluate(
    ({ i, submit }) => window.__drive(i, { submit }),
    { i: entry.index, submit },
  );
  return { kind: entry.kind, ...res };
}

/** The registry — exhaustive over AffordanceKind. Every kind drives via the hook
 *  (the composition lives host-side in driveAffordance); the per-kind entries
 *  document the vocabulary and give each a place to grow bespoke pre-steps. */
export const DRIVERS = {
  // a fixed on-screen button: pass priority / channel mana.
  'button': viaHook,
  // a glowing hand / browsable-zone card: play land, cast, cycle/channel/plot/foretell, ninjutsu.
  'hand-card': viaHook,
  // the battlefield permanent tap menu: activate ability, turn face up, cast prepared.
  'permanent-menu': viaHook,
  // a glowing mana source: tap a land / rock for mana.
  'mana-source': viaHook,
  // the choice overlay's shape widget (13 interaction-shape kinds).
  'choice-widget': viaHook,
  // battlefield attacker/blocker staging (declare_* pending choices).
  'combat-stage': viaHook,
  // the generic fallback panel/badge for an unclaimed offer.
  'fallback': viaHook,
};

export const DRIVER_KINDS = Object.keys(DRIVERS);

/** Drive an affordance entry by its kind. Throws if the kind has no driver
 *  (a vocabulary gap — the model grew a kind the drivers don't cover). */
export async function driveByKind(page, entry, opts) {
  const driver = DRIVERS[entry.kind];
  if (!driver) throw new Error(`no driver for affordance kind '${entry.kind}'`);
  return driver(page, entry, opts);
}
