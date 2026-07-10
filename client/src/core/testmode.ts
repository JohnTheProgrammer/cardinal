// ─── Test-mode detection (structural e2e pacing guarantee) ───────────────────
// `?testmode=1` is the explicit e2e speed switch (zero-animation pacing + the
// cheapest render path + the affordance introspection hook). But the browser
// tier must run at testmode pacing ALWAYS — a script that forgets the param, or
// a boot path that never reads it, must not silently run the tier at human
// (animated, supersampled) speed and blow the 4-min budget.
//
// So testmode is ALSO on structurally whenever the page is driven by an
// automation tool: Playwright (and every WebDriver-based runner) sets
// `navigator.webdriver === true` on the page. That makes zero-animation pacing
// the ENFORCED default for the whole e2e tier, independent of the URL — it
// cannot be regressed by a new script omitting `?testmode=1`. A real human's
// browser never sets `navigator.webdriver`, so interactive play is unaffected.
//
// `?testmode=0` is an explicit escape hatch (rare pixel/animation-timing test
// that must run un-collapsed even under automation).
export function isTestMode(
  params: URLSearchParams = new URLSearchParams(location.search),
): boolean {
  const explicit = params.get('testmode');
  if (explicit === '0') return false;       // explicit opt-out wins
  if (explicit === '1') return true;         // explicit opt-in
  return typeof navigator !== 'undefined' && navigator.webdriver === true;
}
