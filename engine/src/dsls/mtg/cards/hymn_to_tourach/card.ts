import { generateRandom } from '../../../../engine/index.js';
import { MtgCardDef } from '../../types.js';

export const hymn_to_tourach = {
            id: 'hymn_to_tourach', name: 'Hymn to Tourach', types: ['sorcery'], manaCost: 'BB',
            text: 'Target player discards two cards at random.',
            validateTargets: (state, targets) =>
                targets.length === 1 && state.players.includes(targets[0]!) ? true : 'Requires one target player.',
            resolveEffect: (state, _i, controllerId, targets) => {
                const n = (state.fields.hand[targets[0]!] || []).length;
                if (n === 0) return [];
                return [generateRandom({
                    spec: { mode: 'int', min: 0, max: Math.max(0, n - 1) }, count: 2,
                    // causer = Hymn's controller → opponent-forced discard (Tamiyo).
                    then: { type: 'DISCARD_AT_RANDOM', payload: { playerId: targets[0]!, causer: controllerId } },
                })];
            },
        } satisfies MtgCardDef;
