/** Bespoke hooks for ancestral_recall (see card.json for the data half).
 *  Why hooks: target-a-PLAYER validation has no registry helper yet — promote
 *  to `targetPlayer` in the registry once a second card needs it. */
import { MtgCardDef } from '../../types.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) =>
    targets.length === 1 && state.players.includes(targets[0]!) ? true : 'Requires one target player.';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (_s, _i, _c, targets) =>
    [{ type: 'DRAW_CARD', payload: { playerId: targets[0]!, count: 3 } }];
