import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentSubtypes, enterBattlefield, isCreatureNow } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Skycoach Conductor — flash flyer that enters prepared; the back face
         *  All Aboard blinks a non-Pilot creature you control. */
export const skycoach_conductor = {
            id: 'skycoach_conductor', name: 'Skycoach Conductor', types: ['creature'], manaCost: '2U',
            text: 'Flash\nFlying, vigilance\nThis creature enters prepared. (While it\'s prepared, you may cast a copy of its spell. Doing so unprepares it.)',
            subtypes: ['Bird', 'Pilot'], power: 2, toughness: 3, flying: true, vigilance: true,
            validateCast: () => true, // Flash
            entersPrepared: true,
            spellFace: {
                name: 'All Aboard', types: ['instant'], manaCost: 'U',
                text: 'Exile target non-Pilot creature you control, then return that card to the battlefield under its owner\'s control.',
                validateTargets: (state, targets, casterId) => {
                    if (targets.length !== 1) return 'All Aboard requires one target creature you control.';
                    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                    if (!loc || loc.fieldName !== 'battlefield' || loc.playerId !== casterId
                        || !isCreatureNow(state, loc.entity as MtgCardInstance)
                        || currentSubtypes(state, loc.entity as MtgCardInstance).includes('Pilot')) {
                        return `'${targets[0]}' is not a non-Pilot creature you control.`;
                    }
                    return true;
                },
                resolveEffect: (state, _instance, _controllerId, targets) => {
                    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                    if (!loc || loc.fieldName !== 'battlefield') return [];
                    const perm = loc.entity as MtgCardInstance;
                    const owner = (perm.owner as string | undefined) ?? loc.playerId!;
                    return [
                        moveEntity({ entityId: perm.id, toField: 'exile', toPlayerId: owner }),
                        ...enterBattlefield(state, perm, owner),
                    ];
                },
            },
        } satisfies MtgCardDef;
