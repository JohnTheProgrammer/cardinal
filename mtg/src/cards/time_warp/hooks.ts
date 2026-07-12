/** Bespoke hooks for time_warp — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { modifyCounter } from '../../writes.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) =>
                targets.length === 1 && state.players.includes(targets[0]!)
                    ? true : 'Requires one target player.';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, _c, targets) => [
                modifyCounter({ counterId: 'extra_turns', playerId: targets[0]!, operation: 'add', value: 1 }),
            ];
