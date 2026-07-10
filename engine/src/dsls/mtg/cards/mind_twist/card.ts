import { generateRandom } from '../../../../engine/index.js';
import { MtgCardDef } from '../../types.js';

export const mind_twist = {
            id: 'mind_twist', name: 'Mind Twist', types: ['sorcery'], manaCost: 'XB',
            text: 'Target player discards X cards at random.',
            validateTargets: (state, targets) =>
                targets.length === 1 && state.players.includes(targets[0]!) ? true : 'Requires one target player.',
            resolveEffect: (state, instance, controllerId, targets) => {
                const x = (instance.counters?.x as number | undefined) ?? 0;
                const hand = (state.fields.hand[targets[0]!] || []).length;
                const n = Math.min(x, hand);
                if (n === 0) return [];
                return [generateRandom({
                    spec: { mode: 'int', min: 0, max: Math.max(0, hand - 1) }, count: n,
                    // causer = Mind Twist's controller → opponent-forced (Tamiyo).
                    then: { type: 'DISCARD_AT_RANDOM', payload: { playerId: targets[0]!, causer: controllerId } },
                })];
            },
        } satisfies MtgCardDef;
