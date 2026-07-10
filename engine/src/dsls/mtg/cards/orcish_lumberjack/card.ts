import { MtgCardDef } from '../../types.js';

/** Orcish Lumberjack — the sacrificePermanent mana-ability rider:
         *  {T}, Sacrifice a Forest → three mana in any R/G mix, one ability
         *  key per combination (the Birds many-keys idiom). */
export const orcish_lumberjack = {
            id: 'orcish_lumberjack', name: 'Orcish Lumberjack', types: ['creature'], manaCost: 'R',
            text: '{T}, Sacrifice a Forest: Add three mana in any combination of {R} and/or {G}.',
            subtypes: ['Orc'], power: 1, toughness: 1,
            manaAbilities: {
                rrr: { produces: 'RRR', sacrificePermanent: { subtype: 'Forest' } },
                rrg: { produces: 'RRG', sacrificePermanent: { subtype: 'Forest' } },
                rgg: { produces: 'RGG', sacrificePermanent: { subtype: 'Forest' } },
                ggg: { produces: 'GGG', sacrificePermanent: { subtype: 'Forest' } },
            },
        } satisfies MtgCardDef;
