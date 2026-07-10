// The two real decklists the golden simulation plays (docs/oracle-texts.md
// pools) as plain card-id arrays — exported for hosts/clients. The golden
// test keeps its own inline copies on purpose (goldens are self-contained).

export const BLUE_TEMPO: string[] = [
    ...Array(3).fill('faebloom_trick'), ...Array(2).fill('phantom_interference'), 'three_steps_ahead',
    ...Array(20).fill('island'), ...Array(2).fill('tempest_djinn'), ...Array(4).fill('opt'),
    ...Array(4).fill('haughty_djinn'), ...Array(4).fill('brineborn_cutthroat'), ...Array(4).fill('spectral_sailor'),
    ...Array(4).fill('sleight_of_hand'), ...Array(4).fill('faerie_mastermind'), ...Array(2).fill('unsummon'),
    ...Array(4).fill('spell_stutter'), ...Array(2).fill('shore_up'),
];

export const RED_AGGRO: string[] = [
    ...Array(4).fill('heartfire_hero'), ...Array(4).fill('screaming_nemesis'), ...Array(4).fill('monstrous_rage'),
    ...Array(3).fill('witchstalker_frenzy'), ...Array(4).fill('rockface_village'), ...Array(4).fill('manifold_mouse'),
    ...Array(4).fill('emberheart_challenger'), ...Array(17).fill('mountain'), ...Array(4).fill('hired_claw'),
    ...Array(2).fill('lightning_strike'), ...Array(4).fill('monastery_swiftspear'), ...Array(2).fill('shock'),
    ...Array(4).fill('burst_lightning'),
];

/** Named builtin decks — shells/servers list these. */
export const MTG_DECKS: { name: string; cards: string[] }[] = [
    { name: 'Blue Tempo', cards: [...BLUE_TEMPO] },
    { name: 'Red Aggro', cards: [...RED_AGGRO] },
];
