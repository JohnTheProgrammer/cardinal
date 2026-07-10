import { MtgCardDef } from '../../types.js';

/** Hogaak, Arisen Necropolis — casts WITHOUT mana: convoke (each tapped
         *  creature pays {1} or one pip of its own color — beyond delve's
         *  generic-only) + delve must cover the whole {5}{B/G}{B/G}. cantSpendMana
         *  forces quote.mana to {0}. Castable from the graveyard (default cost),
         *  so it recurs on its own convoke fuel. */
export const hogaak_arisen_necropolis = {
            id: 'hogaak_arisen_necropolis', name: 'Hogaak, Arisen Necropolis', types: ['creature'], manaCost: '5(BG)(BG)',
            text: 'You can\'t spend mana to cast this spell.\nConvoke, delve (Each creature you tap while casting this spell pays for {1} or one mana of that creature\'s color. Each card you exile from your graveyard pays for {1}.)\nYou may cast this card from your graveyard.\nTrample',
            supertypes: ['Legendary'], colors: ['B', 'G'], subtypes: ['Avatar'], power: 8, toughness: 8, trample: true,
            convoke: true, delve: true, cantSpendMana: true,
            graveyardCasting: { method: 'default' },
        } satisfies MtgCardDef;
