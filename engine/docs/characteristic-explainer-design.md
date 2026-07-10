# Characteristic-Layer Explainer — design (#7 + #12 unified)

Dogfood #7 ("copy shows only the top layer") and #12 ("show keywords / P·T
modifiers and their sources") are the **same feature**: a panel that explains how
a permanent got its *current* characteristics by walking the CR 613 layers, each
line tagged with its source. This is the durable answer to the stress cases
(manifest 2/2 + Imprisoned in the Moon; copy + aura): there is no fixed number of
layers — there is a *stack*, and we render whatever is on it.

## The core decision: derive in the ENGINE, render in the CLIENT

The engine already computes every characteristic as a layered fold:

- `calculatePower` / `calculateToughness` (utils.ts) fold `applicableModifiers`
  (sorted by layer `7a→7b→7c`, then `order`, then registration) over a base,
  then add `plus1` counters. Base is the instance's printed P/T — or `2/2` when
  `counters.faceDown` (CR 708.2), or the copied card's when `becomeCopyOf` ran.
- `hasKeyword` folds layer-6 grant/remove events in timestamp order (+ `abilitiesLost`, `<kw>Counter`).
- `liveTypes` / subtypes do the layer-4 fold (`chosenType` replaces; grants add).

Every `Effect` row already carries its provenance: `sourceInstanceId`,
`sourceTemplateId`, `key`, and (via the behavior) its `layer`. **The client cannot
re-derive this without duplicating CR 613 — and any duplicate WILL drift.** So:

> Add one MTG-facing function `explainCharacteristics(state, instance)` in
> `dsls/mtg` (the same home as `calculatePower`/`hasKeyword`) that runs the exact
> same folds but **records a provenance trace**. The client renders the trace and
> owns zero rules logic.

This keeps a single source of truth: the explainer can never disagree with the
real board, because it *is* the board's own fold, instrumented.

## Engine surface (all within `dsls/mtg` — permitted)

```ts
export type LayerLine = {
  layer: '1-copy' | '4-type' | '6-ability' | '7a' | '7b' | '7c' | '7d-counter';
  sourceInstanceId?: string;      // the permanent/effect responsible (undefined = printed/base)
  sourceName: string;             // "Superior Spider-Man", "Imprisoned in the Moon", "printed", "+1/+1 counters"
  effect: string;                 // human text: "copies Grizzly Bears", "becomes a land", "+2/+2", "gains flying"
  // running characteristic snapshot AFTER this line, so the panel can show the walk:
  power?: number; toughness?: number;
  keywordsGained?: string[]; keywordsLost?: string[];
  typesAfter?: string[];
};

export type CharacteristicExplanation = {
  base: { name: string; power?: number; toughness?: number; types: string[]; faceDown: boolean };
  lines: LayerLine[];             // in CR 613 layer order — the stack, however deep
  final: { power?: number; toughness?: number; types: string[]; keywords: string[] };
};

export function explainCharacteristics(state, instance): CharacteristicExplanation
```

### How it's built (small, mechanical)

1. **Base** — mirror the base selection already in `calculatePower` (faceDown ⇒
   vanilla 2/2 creature; copy ⇒ the copied instance's printed values via the same
   `becomeCopyOf` data; else printed). Emit `1-copy` / face-down as the first line
   when present.
2. **Layer 4 (types)** — walk the same effects `liveTypes` uses; one line per
   type-changing source (`chosenType`, grants). *Imprisoned in the Moon* shows
   here: "becomes a colorless land" → `typesAfter: ['land']`.
3. **Layer 6 (abilities/keywords)** — reuse `hasKeyword`'s event list, but keep
   the per-event `{seq, on, source}` instead of collapsing to a boolean; one line
   per grant/loss. `abilitiesLost` ("loses all abilities") is a line too.
4. **Layer 7 (P/T)** — reuse `applicableModifiers`; for each row call its
   `calculatePower`/`calculateToughness` and record before→after with the source.
   `plus1` counters are the final `7d-counter` line.

Each existing fold gets an optional "trace sink" parameter, or `explainCharacteristics`
re-runs the folds locally accumulating lines — either way **no change to the
numeric results** (golden-safe). Preference: a private `foldWithTrace` the public
`calculate*` functions and the explainer both call, so they can't diverge.

### Worked stress cases

**Manifest 2/2 + Imprisoned in the Moon** (an animated face-down creature that an
aura then turns into a land):
```
base: face-down → 2/2 creature (no name, no abilities)
  1  face-down (manifest)     → 2/2 creature
  4  Imprisoned in the Moon   → becomes a colorless land   [types: land]
  =  final: land, no P/T (not a creature), no abilities
```
The panel shows the animation layer *and* the aura that overrides it — exactly the
"see the base card layers" ask, and it's correct because layer 4's land-conversion
removes the creature type (so P/T drops out) which the fold already models.

**Copy + aura** (Superior Spider-Man copying Grizzly Bears with a +2/+2 aura):
```
base: Superior Spider-Man (printed 4/4)
  1  copies Grizzly Bears (keepName SSM, +Spider/Human/Hero)  → 2/2, name SSM
  7c Giant Growth-style aura (source: <aura>)                 → 4/4  [+2/+2]
  =  final: 4/4 Bear Spider Human Hero
```
Shows the base card *and* the copy layer *and* the aura, ranked — not just the top.

## Client surface (render only)

The inspector already has a large single-card preview (`showInspector`,
InfoColumn). Add a **"Layers" section** beneath it that lists `explanation.lines`,
each row: `[layer chip] source-name — effect  (→ running P/T / keyword)`. The
`final` line is emphasized. `#12`'s "keywords + modifiers + sources" is literally
these rows filtered to layer 6 + 7; `#7`'s "see the copy's base layers" is the
same list with the `1-copy`/`4-type` rows. One panel, one data source.

Trigger: it appears in the existing inspector (hover / pin) — no new modal. For a
copied or face-down or aura'd permanent the section is populated; for a vanilla
creature it collapses to just the base line (or hides).

## Scope / footprint

- **Engine**: one new `explainCharacteristics` + a shared `foldWithTrace` refactor
  of the existing calculate/keyword folds. No numeric behavior change ⇒ goldens
  untouched. ~150 lines, all in `dsls/mtg/utils.ts`. Tests: assert the trace for
  the two stress cases (build the board, check `lines` sources + order).
- **Client**: a "Layers" section in the inspector rendering the trace. ~80 lines.
- **Not in scope**: editing the layer *rules* (they exist and are correct); this
  only surfaces them.
```
```
