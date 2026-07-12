/** Bespoke hooks for sunfall — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef } from '../../types.js';
import { isCreatureNow, mintCreatureTokens } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _t) => {
                const actions: GameAction[] = [];
                let x = 0;
                for (const pid of state.players) {
                    for (const perm of state.fields.battlefield[pid] || []) {
                        if (!isCreatureNow(state, perm)) continue;
                        x++;
                        actions.push(moveEntity({ entityId: perm.id, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? pid }));
                    }
                }
                if (x > 0) actions.push(...mintCreatureTokens(state, 'incubator_token', controllerId, 1, { enterCounters: { plus1: x } }));
                return actions;
            };
