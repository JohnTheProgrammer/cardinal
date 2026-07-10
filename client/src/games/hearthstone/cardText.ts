// ─── Client-only presentation metadata ──────────────────────────────────────
// Card oracle text and race now live ON the DSL card defs (HSCardDef.text /
// .race / .art). What remains here is presentation the DSL has no entity for:
// hero power blurbs (powers are counter strings, not cards) and hero flavor names.

export const HERO_POWER_INFO: Record<string, { name: string; text: string }> = {
  fireblast: { name: 'Fireblast', text: 'Deal 1 damage.' },
  reinforce: { name: 'Reinforce', text: 'Summon a 1/1 Silver Hand Recruit.' },
};

export const HERO_NAMES: Record<string, string> = {
  player_1: 'Jaina Frostweaver',
  player_2: 'Uther the Vigilant',
};
