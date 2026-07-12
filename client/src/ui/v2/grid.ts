// ─── UI v2: the five-column Cockatrice grid (1920×1080 logical) ──────────────
// Columns left→right: phase rail (thin) · player column (medium) · play zone
// (thick; stack renders as a seam cascade inside it, no standing column) ·
// info column (medium). Negative space is deliberate — outer margin 16,
// gutters 12, and zones don't touch.

// ─── Play-column vertical budget — DERIVED, not tuned (batch 10 A) ──────────
// The bands used to be hand-adjusted pixel values; every resize leaked an
// overflow somewhere (batch 4, 8, 9 pitch bugs; batch 10's hand poking above
// its band). Now the geometry is solved once from the card dimensions:
//   column = 1080-tall stage minus 16px outer margins        = 1048
//   hand   = one 210-tall MTG card at 0.74 scale (155.4) + 2×8 inset ≈ 172
//   gaps   = 16 between the fields (the stack seam), 8 field→hand
//   fields = (1048 − 16 − 8 − 172) / 2 = 426 each — EQUAL BY CONSTRUCTION.
// Change a card size or a gap and everything re-derives; nothing can overflow.
const PLAY_X = 400;
const PLAY_W = 1080;
const PLAY_Y0 = 16;
const PLAY_Y1 = 1080 - 16;
const HAND_H = 172;
const SEAM_GAP = 16;
const FIELD_HAND_GAP = 8;
const FIELD_H = (PLAY_Y1 - PLAY_Y0 - SEAM_GAP - FIELD_HAND_GAP - HAND_H) / 2; // 426
const MY_FIELD_Y = PLAY_Y0 + FIELD_H + SEAM_GAP;

export const GRID = {
  margin: 16,

  phaseRail: { x: 16, y: 16, w: 120, h: 1048 },
  playerCol: { x: 148, y: 16, w: 240, h: 1048 },

  play: {
    x: PLAY_X, y: PLAY_Y0, w: PLAY_W, h: PLAY_Y1 - PLAY_Y0,
    oppField: { x: PLAY_X, y: PLAY_Y0, w: PLAY_W, h: FIELD_H },            // 3 card-rows
    seamY: PLAY_Y0 + FIELD_H + SEAM_GAP / 2,                                // stack cascade anchors here
    myField: { x: PLAY_X, y: MY_FIELD_Y, w: PLAY_W, h: FIELD_H },           // 3 card-rows
    hand: { x: PLAY_X, y: MY_FIELD_Y + FIELD_H + FIELD_HAND_GAP, w: PLAY_W, h: HAND_H },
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
