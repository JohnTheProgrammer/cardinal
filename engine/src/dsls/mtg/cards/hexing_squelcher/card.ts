import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { isCreatureNow } from '../../utils.js';

export const hexing_squelcher = {
            id: 'hexing_squelcher', name: 'Hexing Squelcher', types: ['creature'], manaCost: '1R',
            text: 'This spell can\'t be countered.\nWard—Pay 2 life.\nSpells you control can\'t be countered.\nOther creatures you control have "Ward—Pay 2 life."',
            subtypes: ['Goblin', 'Sorcerer'], power: 2, toughness: 2,
            uncounterable: true, wardLife: 2, grantsUncounterable: true,
            staticAbilities: ['team_ward'],
            modifiers: {
                team_ward: {
                    aura: true, grantWardLife: 2,
                    matchTarget: (state, source, target) => {
                        if (target.id === source.id) return false;
                        const ctrl = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.playerId;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id);
                        if (!ctrl || !loc || loc.fieldName !== 'battlefield' || loc.playerId !== ctrl) return false;
                        // EFFECTIVE types — isCreatureNow is reentrancy-guarded, so an
                        // animated creature-land you control also gains the ward.
                        return isCreatureNow(state, loc.entity as MtgCardInstance);
                    },
                },
            },
        } satisfies MtgCardDef;
