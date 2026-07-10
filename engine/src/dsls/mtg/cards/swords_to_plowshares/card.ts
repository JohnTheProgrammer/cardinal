import { MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance } from '../../types.js';
import { findEntity } from '../../../../engine/index.js';
import { targetCreature, calculatePower, gainLife } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const swords_to_plowshares = {
    id: 'swords_to_plowshares', name: 'Swords to Plowshares', types: ['instant'], manaCost: 'W',
    text: 'Exile target creature. Its controller gains life equal to its power.',
    validateTargets: targetCreature('a creature on the battlefield'),
    // EXILE, not destroy: no death event, no dies-triggers, ignores
    // indestructible. Life uses the creature's power as it last
    // existed (this snapshot — LKI).
    resolveEffect: (state, _i, _c, targets) => {
        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!)!;
        const perm = loc.entity as MtgCardInstance;
        return [
            ...gainLife(state, loc.playerId!, calculatePower(state, perm)),
            moveEntity({ entityId: perm.id, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! }),
        ];
    },
} satisfies MtgCardDef;
