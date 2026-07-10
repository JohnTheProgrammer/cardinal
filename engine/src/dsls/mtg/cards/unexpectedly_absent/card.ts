import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const unexpectedly_absent = {
            id: 'unexpectedly_absent', name: 'Unexpectedly Absent', types: ['instant'], manaCost: 'XWW',
            text: "Put target nonland permanent into its owner's library just beneath the top X cards of that library.",
            validateTargets: (state, targets) => {
                const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                return loc && loc.fieldName === 'battlefield' && !currentTypes(state, loc.entity as MtgCardInstance).includes('land')
                    ? true : 'Target a nonland permanent.';
            },
            resolveEffect: (state, instance, _c, targets) => {
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                if (!loc || loc.fieldName !== 'battlefield') return [];
                const perm = loc.entity as MtgCardInstance;
                const owner = (perm.owner as string | undefined) ?? loc.playerId!;
                const x = Math.min((instance.counters?.x as number | undefined) ?? 0, (state.fields.deck[owner] || []).length);
                return [moveEntity({ entityId: perm.id, toField: 'deck', toPlayerId: owner, index: x })];
            },
        } satisfies MtgCardDef;
