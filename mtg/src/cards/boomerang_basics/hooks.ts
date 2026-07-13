/** Bespoke hooks for boomerang_basics (data half in card.json): bounce a
 *  nonland permanent; the you-controlled-it rider draws. */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { moveEntity } from '../../writes.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) => {
    const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
    if (!loc || loc.fieldName !== 'battlefield') return 'Requires one target nonland permanent.';
    return !getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance).types.includes('land')
        ? true : `'${(loc.entity as MtgCardInstance).name}' is a land.`;
};

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, controllerId, targets) => {
    const loc = targets[0] ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]) : null;
    if (!loc || loc.fieldName !== 'battlefield') return [];
    const inst = loc.entity as MtgCardInstance;
    const owner = (inst.owner as string | undefined) ?? loc.playerId!;
    const actions: GameAction[] = [moveEntity({ entityId: inst.id, toField: 'hand', toPlayerId: owner })];
    if (loc.playerId === controllerId) actions.push({ type: 'DRAW_CARD', payload: { playerId: controllerId } });
    return actions;
};
