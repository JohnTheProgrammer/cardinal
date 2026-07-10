import { MtgCardDef } from '../../types.js';

/** The 1/1 blue flying Faerie that Faebloom Trick creates. Never in a
         *  deck — exists only to be minted (and to make Spell Stutter's Faerie
         *  clause finally satisfiable when the cost system lands). */
export const faerie_token = {
            id: 'faerie_token', name: 'Faerie', types: ['creature'], isToken: true,
            art: 'faebloom_trick', // tokens borrow their creator's art
            text: 'Flying',
            subtypes: ['Faerie'], colors: ['U'], power: 1, toughness: 1, flying: true,
        } satisfies MtgCardDef;
