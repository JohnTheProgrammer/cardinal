import { MtgCardDef } from '../../types.js';
import { currentSubtypes } from '../../utils.js';

/**
         * Arena of Glory — Land: enters tapped unless you control a Mountain.
         *   "{T}: Add {R}.
         *    {R}, {T}, Exert Arena of Glory: Add {R}{R}. If that mana is spent
         *    on a creature spell, it gains haste until end of turn."
         *
         * The exert ability is a MANA ability (no stack) with three cost seams:
         *  - `manaCost: 'R'` — paid from ELSEWHERE (the executor excludes the
         *    source, since {T} taps Arena itself);
         *  - the default {T} tap;
         *  - `exertSource` — a stun counter keeps it tapped through its next
         *    untap step (the engine's faithful model of exert).
         * `hasteRider` routes the {R}{R} into the `floating_mana_haste` pool:
         * ungated mana that pays for anything, but any of it spent on a creature
         * spell stamps that spell `gainsHaste`, and enterBattlefield grants the
         * creature haste until end of turn as it resolves.
         */
export const arena_of_glory = {
            id: 'arena_of_glory', name: 'Arena of Glory', types: ['land'],
            text: 'Arena of Glory enters tapped unless you control a Mountain.\n{T}: Add {R}.\n{R}, {T}, Exert Arena of Glory: Add {R}{R}. If that mana is spent on a creature spell, it gains haste until end of turn. (An exerted permanent won\'t untap during your next untap step.)',
            entersTappedIf: (state, controllerId) =>
                !(state.fields.battlefield[controllerId] || []).some(c =>
                    currentSubtypes(state, c).includes('Mountain')),
            producesMana: 'R',
            manaAbilities: {
                exert: { produces: 'RR', manaCost: 'R', exertSource: true, hasteRider: true },
            },
            modifiers: {
                arena_haste: { grantKeywords: ['haste'], untilEndOfTurn: true },
            },
        } satisfies MtgCardDef;
