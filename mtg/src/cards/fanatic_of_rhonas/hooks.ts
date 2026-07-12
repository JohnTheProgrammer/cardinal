/** Bespoke hooks for fanatic_of_rhonas — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { calculatePower, isCreatureNow, mintCreatureTokens } from '../../utils.js';

export const manaAbilities: NonNullable<MtgCardDef['manaAbilities']> = {
                g: { produces: 'G' },
                ferocious: {
                    produces: 'GGGG',
                    availableIf: (state, perm) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, perm.id)?.playerId;
                        return !!controller && (state.fields.battlefield[controller] || []).some(c =>
                            isCreatureNow(state, c) && calculatePower(state, c) >= 4);
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                eternalize: {
                    name: 'Eternalize {2}{G}{G}', manaCost: '2GG',
                    activateFromGraveyard: true, exileSourceFromGraveyard: true, sorceryOnly: true,
                    resolveEffect: (state, _instance, controllerId, _t) =>
                        mintCreatureTokens(state, 'fanatic_of_rhonas', controllerId, 1, {
                            overrides: { power: 4, toughness: 4, colors: ['B'], subtypes: ['Zombie', 'Snake', 'Druid'] },
                        }),
                },
            };
