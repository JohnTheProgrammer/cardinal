// Sample constructed decks as plain card-id arrays. These mirror the Basic Mage
// and Basic Paladin decks; each card id appears twice (a 2-of deck).

/** Repeats each id twice — decks run 2 copies of every card. */
const two = (...ids: string[]): string[] => ids.flatMap(id => [id, id]);

export const MAGE_DECK: string[] = two(
    'arcane_missile', 'murloc_raider', 'arcane_explosion', 'bloodfen_raptor', 'novice_engineer',
    'river_crocolisk', 'arcane_intellect', 'raid_leader', 'wolfrider', 'fireball',
    'oasis_snapjaw', 'polymorph', 'senjin_shieldmasta', 'nightblade', 'boulderfist_ogre',
);

export const PALADIN_DECK: string[] = two(
    'blessing_of_might', 'goldshire_footman', 'hand_of_protection', 'lights_justice', 'stonetusk_boar',
    'holy_light', 'ironforge_rifleman', 'raid_leader', 'gnomish_inventor', 'hammer_of_wrath',
    'stormwind_knight', 'nightblade', 'stormpike_commando', 'lord_of_the_arena', 'stormwind_champion',
);

/** Named builtin decks with their hero powers — shells/servers list these. */
export const HEARTHSTONE_DECKS: { name: string; cards: string[]; heroPower: string }[] = [
    { name: 'Basic Mage', cards: [...MAGE_DECK], heroPower: 'fireblast' },
    { name: 'Basic Paladin', cards: [...PALADIN_DECK], heroPower: 'reinforce' },
];

/** The hero powers a deck may carry (deck-builder options). */
export const HS_HERO_POWERS: { id: string; name: string }[] = [
    { id: 'fireblast', name: 'Fireblast (Mage)' },
    { id: 'reinforce', name: 'Reinforce (Paladin)' },
];
