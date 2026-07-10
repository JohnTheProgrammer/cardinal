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
    oppField: { x: 400, y: 16, w: 1080, h: 400 },   // 3 card-rows
    seamY: 426,                                       // stack cascade anchors here
    myField: { x: 400, y: 436, w: 1080, h: 400 },    // 3 card-rows
    hand: { x: 400, y: 856, w: 1080, h: 208 },       // 1 card-row, hugs the bottom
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
