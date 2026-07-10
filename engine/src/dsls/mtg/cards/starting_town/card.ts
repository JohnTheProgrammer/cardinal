import { MtgCardDef } from '../../types.js';

export const starting_town = {
            id: 'starting_town', name: 'Starting Town', types: ['land'], subtypes: ['Town'],
            text: "This land enters tapped unless it's your first, second, or third turn of the game. {T}: Add {C}. {T}, Pay 1 life: Add one mana of any color.",
            // "Your first, second, or third turn of the game": playerTurnCounts
            // tracks turns THIS player has already completed (incremented at
            // their turn's end), so it reads correctly regardless of turn order
            // or extra turns — unlike a global-turnNumber parity guess, which
            // breaks the moment either player takes an extra turn.
            entersTappedIf: (state, controllerId) =>
                (state.turnState.playerTurnCounts[controllerId] ?? 0) >= 3,
            manaAbilities: {
                c: { produces: 'C' },
                w: { produces: 'W', lifeCost: 1 }, u: { produces: 'U', lifeCost: 1 }, b: { produces: 'B', lifeCost: 1 },
                r: { produces: 'R', lifeCost: 1 }, g: { produces: 'G', lifeCost: 1 },
            },
        } satisfies MtgCardDef;
