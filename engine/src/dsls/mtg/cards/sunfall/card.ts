import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef } from '../../types.js';
import { isCreatureNow, mintCreatureTokens } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const sunfall = {
            id: 'sunfall', name: 'Sunfall', types: ['sorcery'], manaCost: '3WW',
            text: 'Exile all creatures. Incubate X, where X is the number of creatures exiled this way.',
            resolveEffect: (state, instance, controllerId, _t) => {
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
            },
        } satisfies MtgCardDef;
