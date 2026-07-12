// ─── UI v2: the five-column Cockatrice grid (1920×1080 logical) ──────────────
// Columns left→right: phase rail (thin) · player column (medium) · play zone
// (thick; stack renders as a seam cascade inside it, no standing column) ·
// info column (medium). Negative space is deliberate — outer margin 16,
// gutters 12, and zones don't touch.

export const GRID = {
  margin: 16,

  phaseRail: { x: 16, y: 16, w: 120, h: 1048 },
  playerCol: { x: 148, y: 16, w: 240, h: 1048 },

  play: {
    x: 400, y: 16, w: 1080, h: 1048,
    // Fields enlarged batch 9 B ("battlefield bigger, again"): each band must
    // hold THREE sprite rows including edge insets; the hand gives up the
    // difference (its sprites always poked above their band anyway).
    oppField: { x: 400, y: 16, w: 1080, h: 418 },   // 3 card-rows
    seamY: 442,                                       // stack cascade anchors here
    myField: { x: 400, y: 450, w: 1080, h: 434 },    // 3 card-rows
    hand: { x: 400, y: 892, w: 1080, h: 172 },       // 1 card-row, hugs the bottom
  },

  info: {
    x: 1492, y: 16, w: 412,
    preview: { x: 1492, y: 16, w: 412, h: 430 },
    log: { x: 1492, y: 458, w: 412, h: 546 },
    session: { x: 1492, y: 1016, w: 412, h: 48 },
  },

  /** Center x of the play zone (row layout + drop zones key off this). */
  playCenterX: 940,
} as const;

/** Battlefield ROW CENTERS, DERIVED from the field bands above (batch 9 B:
 *  rows and bands lived in two files and diverged twice — batch 4's pitch and
 *  batch 8's pitch both overflowed the drawn bands. One source now: change a
 *  band, the rows follow). Outer rows sit one sprite-half (+2 air) inside the
 *  band edge; the middle row halves the remainder. PERM sprites are 118 tall. */
const SPRITE_HALF = 61; // 118/2 + 2 air
function threeRows(top: number, h: number): [number, number, number] {
  const pitch = (h - 2 * SPRITE_HALF) / 2;
  return [top + SPRITE_HALF, top + SPRITE_HALF + pitch, top + SPRITE_HALF + 2 * pitch];
}
const OPP = threeRows(GRID.play.oppField.y, GRID.play.oppField.h);
const OWN = threeRows(GRID.play.myField.y, GRID.play.myField.h);
export const BF_ROWS = {
  oppLands: OPP[0], oppPerms: OPP[1], oppCreatures: OPP[2],
  ownCreatures: OWN[0], ownPerms: OWN[1], ownLands: OWN[2],
} as const;
