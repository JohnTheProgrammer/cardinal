/** Bespoke hooks for vicious_rivalry — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { destroyPermanent, manaValue } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _c, _t) => {
                const x = (instance.counters?.x as number | undefined) ?? 0;
                const out: GameAction[] = [];
                for (const pid of state.players) {
                    for (const perm of state.fields.battlefield[pid] || []) {
                        const types = getCardBehavior(getMtgDsl(), perm).types;
                        if ((!types.includes('creature') && !types.includes('artifact')) || manaValue(perm) > x) continue;
                        out.push(...destroyPermanent(state, perm.id));
                    }
                }
                return out;
            };
