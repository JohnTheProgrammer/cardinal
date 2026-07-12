/** Bespoke hooks for hymn_to_tourach — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { generateRandom } from '@cardinal/engine/engine/index.js';
import { MtgCardDef } from '../../types.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) =>
                targets.length === 1 && state.players.includes(targets[0]!) ? true : 'Requires one target player.';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, controllerId, targets) => {
                const n = (state.fields.hand[targets[0]!] || []).length;
                if (n === 0) return [];
                return [generateRandom({
                    spec: { mode: 'int', min: 0, max: Math.max(0, n - 1) }, count: 2,
                    // causer = Hymn's controller → opponent-forced discard (Tamiyo).
                    then: { type: 'DISCARD_AT_RANDOM', payload: { playerId: targets[0]!, causer: controllerId } },
                })];
            };
