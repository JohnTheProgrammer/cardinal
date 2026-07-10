import { MtgCardDef } from '../../types.js';

/** Delighted Halfling — the fourth restricted mana pool. Its any-color
         *  mode carries restriction:'legendary'; that pool is the NARROWEST in
         *  payPools (legendary → creature → artifact → general), and any spend
         *  of it on the (necessarily legendary) spell stamps cantBeCountered on
         *  the spell instance (CAST_SPELL execute), enforced in targetStackSpell.
         *  Not itself Legendary. */
export const delighted_halfling = {
            id: 'delighted_halfling', name: 'Delighted Halfling', types: ['creature'], manaCost: 'G',
            text: '{T}: Add {C}.\n{T}: Add one mana of any color. Spend this mana only to cast a legendary spell, and that spell can\'t be countered.',
            colors: ['G'], subtypes: ['Halfling', 'Citizen'], power: 1, toughness: 2,
            manaAbilities: {
                colorless: { produces: 'C' },
                legendary_w: { produces: 'W', restriction: 'legendary' },
                legendary_u: { produces: 'U', restriction: 'legendary' },
                legendary_b: { produces: 'B', restriction: 'legendary' },
                legendary_r: { produces: 'R', restriction: 'legendary' },
                legendary_g: { produces: 'G', restriction: 'legendary' },
            },
        } satisfies MtgCardDef;
