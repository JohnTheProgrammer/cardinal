/** Bespoke hooks for thespians_stage (data half in card.json) — the
 *  shifting_woodland transformTo shape, PERMANENT (no revertTo stamp).
 *  DIVERGENCE: "except it has this ability" is dropped — once copied, the
 *  Stage is fully the copied land and cannot re-copy. The deck's line
 *  (copy Lotus Field once) never re-copies. transformTo preserves the
 *  instance id, so the copy does NOT re-trigger ETBs (CR 707.9 — a copy
 *  effect isn't an entry; Lotus Field's sacrifice-two does not re-fire). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { transformTo } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
    perform: {
        name: "Thespian's Stage: become a copy of target land", manaCost: '2', tapCost: true,
        validateTargets: (state, targets, _casterId, instance) => {
            const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
            if (!loc || loc.fieldName !== 'battlefield'
                || !getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance).types.includes('land')) {
                return 'Requires one target land.';
            }
            return targets[0] === instance?.sourceId ? "The Stage can't copy itself." : true;
        },
        resolveEffect: (state, instance, _c, targets) => {
            const source = instance.counters!.source as string;
            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source);
            const targetLoc = targets[0] ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]) : null;
            if (!loc || loc.fieldName !== 'battlefield' || !targetLoc || targetLoc.fieldName !== 'battlefield') return [];
            return transformTo(state, source, (targetLoc.entity as MtgCardInstance).entityId);
        },
    },
};
