/** Bespoke hooks for swords_to_plowshares — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { calculatePower, gainLife } from '../../utils.js';
import { moveEntity } from '../../writes.js';

    // EXILE, not destroy: no death event, no dies-triggers, ignores
    // indestructible. Life uses the creature's power as it last
    // existed (this snapshot — LKI).
export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, _c, targets) => {
        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!)!;
        const perm = loc.entity as MtgCardInstance;
        return [
            ...gainLife(state, loc.playerId!, calculatePower(state, perm)),
            moveEntity({ entityId: perm.id, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! }),
        ];
    };
