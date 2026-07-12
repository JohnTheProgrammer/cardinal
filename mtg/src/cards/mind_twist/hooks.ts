/** Bespoke hooks for mind_twist — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { generateRandom } from '@cardinal/engine/engine/index.js';
import { MtgCardDef } from '../../types.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) =>
                targets.length === 1 && state.players.includes(targets[0]!) ? true : 'Requires one target player.';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, targets) => {
                const x = (instance.counters?.x as number | undefined) ?? 0;
                const hand = (state.fields.hand[targets[0]!] || []).length;
                const n = Math.min(x, hand);
                if (n === 0) return [];
                return [generateRandom({
                    spec: { mode: 'int', min: 0, max: Math.max(0, hand - 1) }, count: n,
                    // causer = Mind Twist's controller → opponent-forced (Tamiyo).
                    then: { type: 'DISCARD_AT_RANDOM', payload: { playerId: targets[0]!, causer: controllerId } },
                })];
            };
