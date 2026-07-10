// ─── Design constants: one place for the table's look ───────────────────────

/** Fixed design resolution; the stage letterboxes into the window. */
// Logical design space: the v2 grid's 1920×1080 (v1 and its 1600×900 stage
// were deleted in the consolidation pass — see ui/v2/grid.ts for the columns).
export const STAGE_W = 1920;
export const STAGE_H = 1080;

// Cockatrice pivot (user decision 2026-07-04): pure utility, no aesthetic.
// System sans everywhere, like a desktop app.
export const FONT_DISPLAY = '"Segoe UI", Roboto, "DejaVu Sans", system-ui, sans-serif';
export const FONT_NUMBER = '"Segoe UI", Roboto, "DejaVu Sans", system-ui, sans-serif';
export const FONT_BODY = '"Segoe UI", Roboto, "DejaVu Sans", system-ui, sans-serif';

// Flat desktop-app palette (Qt-ish), Cockatrice zone colors.
export const FLAT = {
  appBg: 0x262629,        // window background
  paneBg: 0x1e1e22,       // log / info panes
  paneBorder: 0x5a5a60,
  panelBg: 0x2e2e33,      // player info blocks
  button: 0x3b3b41,
  buttonBorder: 0x77777d,
  buttonText: 0xe4e4e6,
  oppHalf: 0x40282a,      // opponent battlefield half (maroon)
  mineHalf: 0x2b2a40,     // your battlefield half (purple)
  handBand: 0x27391f,     // hand strip (green felt)
  text: 0xd8d8da,
  textDim: 0x9a9aa0,
  logTime: 0x8a8a92,
};

export const COLORS = {
  // table
  feltDeepBlue: 0x0c1a24,
  feltGlow: 0x14344a,
  boardFrame: 0x241407,
  boardFrameHighlight: 0x5a3b16,
  boardSurface: 0x1a2c33,
  boardMidline: 0x0b161c,

  // gold trim / text
  gold: 0xd9b45b,
  goldBright: 0xf5dd8f,
  goldDark: 0x8a6a2a,
  parchment: 0xe8dcc0,

  // gems
  manaBlue: 0x2e7fe0,
  manaBlueBright: 0x7fc4ff,
  manaEmpty: 0x14273b,
  attackYellow: 0xf0b429,
  healthRed: 0xd63c31,
  healthGreen: 0x57d654,
  armorGray: 0xb9c4cc,

  // affordances
  playableGlow: 0x54e06a,
  attackGlow: 0x4ce03f,
  targetGlow: 0xff3d2e,
  hoverGlow: 0xffe89a,
  /** The outline affordance language (user rulings 2026-07-04 / -07-10). See the
   *  "UI language" section in client/CLAUDE.md for the canonical spec:
   *    GREEN         = actionable / playable / activatable NOW (hand playables,
   *                    graveyard playables, activatable permanents, a creature
   *                    that may still attack).
   *    ORANGE-RED    = targeted / part of a staged target set.
   *    DULL/desat    = WAS actionable, now spent (a tapped-out attacker, a card
   *                    already used this turn). Soft glows are retired (too subtle). */
  selectableOutline: 0x58e06a,
  selectedOutline: 0xff8c2a,
  /** Spent: an affordance that WAS green but is now used up. Desaturated so the
   *  eye reads "was mine, gone now" — never fully invisible (still a permanent). */
  spentDull: 0x6b6860,

  // ── Confirm / Cancel / Decline button language (user ruling 2026-07-10) ──
  // Three verbs, three colors, used with EXACTLY these words on every confirm
  // bar / choice overlay / combat commit:
  //   CONFIRM  (commit the staged action)        = GREEN
  //   CANCEL   (an UNDO — reversible, back out)   = DULL red
  //   DECLINE  (a real, IRREVERSIBLE game choice) = BRIGHT red
  confirmGreen: 0x9ef29b,       // CONFIRM label
  confirmGreenBg: 0x2e4a2e,     // CONFIRM enabled fill
  confirmGreenBorder: 0x58e06a, // CONFIRM enabled border
  cancelDullRed: 0xc27d72,      // CANCEL (reversible undo)
  declineBrightRed: 0xff5b47,   // DECLINE (irreversible choice)

  // fx
  damage: 0xe33b2d,
  heal: 0x4fd64a,
  frost: 0x7fd4ff,
  shieldGold: 0xffdf6b,
  smoke: 0x1c1c22,

  // card frames by type
  frameMinion: 0x3a2c1c,
  frameSpell: 0x22304a,
  frameWeapon: 0x40301f,
  frameCoin: 0x3c3312,
  cardBack: 0x1d2a3f,
  cardBackRune: 0x30507a,

  uiPanel: 0x0d1418,
  uiText: 0xd7cdb4,
  bad: 0xe05548,
} as const;

// ─── Layout (stage coordinates) ──────────────────────────────────────────────

export const LAYOUT = {
  // HS play-zone geometry on the v2 grid (see ui/v2/grid.ts)
  board: { x: 400, y: 16, w: 1080, h: 810 },

  enemyRowY: 216,
  playerRowY: 636,
  minionGap: 128,

  // hero plates live INSIDE the player panels (player column)
  playerHeroPos: { x: 268, y: 758 },
  enemyHeroPos: { x: 268, y: 90 },

  handCenter: { x: 940, y: 986 }, // band center 960 after the -26 row lift
  handRadius: 900,
  handMaxSpread: 0.42,

  // draw animation origin — drawn cards fly in from off the right edge
  drawSpawnPos: { x: 1950, y: 962 },

  endTurnPos: { x: 76, y: 214 }, // in the phase rail
  manaBarPos: { x: 208, y: 934 },
  enemyManaPos: { x: 208, y: 250 },

  heroPowerOffset: { x: 0, y: 84 },
  weaponOffset: { x: -118, y: 12 },

  card: { w: 168, h: 238 },
  cardHand: { w: 148, h: 210 },
  minion: { w: 110, h: 138 },
} as const;

/** Z indices for the root layers. */
export const Z = {
  background: 0,
  board: 10,
  heroes: 20,
  minions: 30,
  hud: 40,
  hand: 50,
  drag: 60,
  fx: 70,
  overlay: 80,
  toast: 90,
} as const;
