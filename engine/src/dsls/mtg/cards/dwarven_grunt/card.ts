import { MtgCardDef } from '../../types.js';

/** Dwarven Grunt — {R} 1/1 Dwarf with Mountainwalk ("can't be blocked as
         *  long as defending player controls a Mountain"). Enforced via the
         *  `landwalkSubtype` field, checked in DECLARE_BLOCKERS (CR 702.13). */
export const dwarven_grunt = {
            id: 'dwarven_grunt', name: 'Dwarven Grunt', types: ['creature'], manaCost: 'R',
            text: "Mountainwalk (This creature can't be blocked as long as defending player controls a Mountain.)",
            subtypes: ['Dwarf'], power: 1, toughness: 1, landwalkSubtype: 'Mountain',
        } satisfies MtgCardDef;
