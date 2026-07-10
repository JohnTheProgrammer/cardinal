import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes } from '../../utils.js';

export const krang_utrom_warlord = {
            id: 'krang_utrom_warlord', name: 'Krang, Utrom Warlord', types: ['artifact', 'creature'], supertypes: ['Legendary'], manaCost: '9',
            text: 'Flying, trample, indestructible, haste. Other artifact creatures you control have flying, trample, indestructible, and haste.',
            subtypes: ['Utrom', 'Robot'], power: 9, toughness: 9, flying: true, trample: true, indestructible: true, haste: true,
            staticAbilities: ['warlord'],
            modifiers: {
                warlord: {
                    aura: true, grantKeywords: ['flying', 'trample', 'indestructible', 'haste'],
                    matchTarget: (state, source, target) => {
                        if (target.id === source.id) return false;
                        const ctrl = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.playerId;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id);
                        if (!ctrl || !loc || loc.fieldName !== 'battlefield' || loc.playerId !== ctrl) return false;
                        // EFFECTIVE types — currentTypes is reentrancy-guarded, so an
                        // animated artifact creature you control is covered too.
                        const t = currentTypes(state, loc.entity as MtgCardInstance);
                        return t.includes('artifact') && t.includes('creature');
                    },
                },
            },
        } satisfies MtgCardDef;
