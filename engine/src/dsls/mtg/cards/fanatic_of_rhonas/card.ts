import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { calculatePower, isCreatureNow, mintCreatureTokens } from '../../utils.js';

/** Fanatic of Rhonas — the eternalize variant of the graveyard-activation
         *  seam: exile-self cost mints a MODIFIED token copy (4/4 black Zombie
         *  Snake Druid). The ferocious mana ability uses `availableIf` to gate
         *  {G}{G}{G}{G} on controlling a power-4+ creature. */
export const fanatic_of_rhonas = {
            id: 'fanatic_of_rhonas', name: 'Fanatic of Rhonas', types: ['creature'], manaCost: '1G',
            text: '{T}: Add {G}.\nFerocious — {T}: Add {G}{G}{G}{G}. Activate only if you control a creature with power 4 or greater.\nEternalize {2}{G}{G} ({2}{G}{G}, Exile this card from your graveyard: Create a token that\'s a copy of it, except it\'s a 4/4 black Zombie Snake Druid with no mana cost. Eternalize only as a sorcery.)',
            subtypes: ['Snake', 'Druid'], power: 1, toughness: 4,
            manaAbilities: {
                g: { produces: 'G' },
                ferocious: {
                    produces: 'GGGG',
                    availableIf: (state, perm) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, perm.id)?.playerId;
                        return !!controller && (state.fields.battlefield[controller] || []).some(c =>
                            isCreatureNow(state, c) && calculatePower(state, c) >= 4);
                    },
                },
            },
            abilities: {
                eternalize: {
                    name: 'Eternalize {2}{G}{G}', manaCost: '2GG',
                    activateFromGraveyard: true, exileSourceFromGraveyard: true, sorceryOnly: true,
                    resolveEffect: (state, _instance, controllerId, _t) =>
                        mintCreatureTokens(state, 'fanatic_of_rhonas', controllerId, 1, {
                            overrides: { power: 4, toughness: 4, colors: ['B'], subtypes: ['Zombie', 'Snake', 'Druid'] },
                        }),
                },
            },
        } satisfies MtgCardDef;
