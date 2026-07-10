import { findEntity, generateRandom } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield } from '../../utils.js';

export const mana_crypt = {
            id: 'mana_crypt', name: 'Mana Crypt', types: ['artifact'], manaCost: '0',
            text: 'At the beginning of your upkeep, flip a coin. If you lose the flip, this artifact deals 3 damage to you. {T}: Add {C}{C}.',
            producesMana: 'CC',
            manaAbilities: { cc: { produces: 'CC' } },
            triggers: {
                gamble: {
                    on: 'UPKEEP_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        // Seeded flip: 0 = lost → 3 damage (COIN_FLIP_DAMAGE).
                        return [generateRandom({
                            spec: { mode: 'int', min: 0, max: 1 },
                            then: { type: 'COIN_FLIP_DAMAGE', payload: { playerId: controller, amount: 3, sourceId: self.id } },
                        })];
                    },
                },
            },
        } satisfies MtgCardDef;
