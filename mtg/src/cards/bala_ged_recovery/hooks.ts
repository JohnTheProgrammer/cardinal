/** Bespoke hooks for bala_ged_recovery (data half in card.json — the Sink
 *  into Stupor MDFC shape; the land half is bala_ged_sanctuary). */
import { MtgCardDef } from '../../types.js';
import { moveEntity } from '../../writes.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets, casterId) =>
    targets.length === 1 && (state.fields.graveyard[casterId] || []).some(c => c.id === targets[0])
        ? true : 'Requires one target card in your graveyard.';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, controllerId, targets) =>
    targets[0] && (state.fields.graveyard[controllerId] || []).some(c => c.id === targets[0])
        ? [moveEntity({ entityId: targets[0], toField: 'hand', toPlayerId: controllerId })] : [];
