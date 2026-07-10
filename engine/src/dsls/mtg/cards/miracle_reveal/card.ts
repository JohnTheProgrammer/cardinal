import { revealEntity } from '../../../../engine/index.js';
import { MtgCardDef } from '../../types.js';
import { mintAbilityOnStack } from '../../utils.js';

export const miracle_reveal = {
            id: 'miracle_reveal', name: 'Reveal for Miracle', types: ['choice'], text: 'Reveal this card to trigger Miracle?',
            resolveChoice: (state, instance, answer) => {
                if (!(answer as any).reveal) return [];
                const sourceId = instance.counters?.source as string;
                if (!sourceId) return [];
                const pid = instance.counters?.chooser as string;
                return [
                    revealEntity({ entityIds: [sourceId], toPlayers: 'all' }),
                    ...mintAbilityOnStack(state, 'miracle_trigger', sourceId, pid, [], sourceId)
                ];
            },
        } satisfies MtgCardDef;
