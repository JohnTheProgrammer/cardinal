/** Bespoke hooks for miracle_reveal — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { revealEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef } from '../../types.js';
import { mintAbilityOnStack } from '../../utils.js';

export const resolveChoice: NonNullable<MtgCardDef['resolveChoice']> = (state, instance, answer) => {
                if (!(answer as any).reveal) return [];
                const sourceId = instance.counters?.source as string;
                if (!sourceId) return [];
                const pid = instance.counters?.chooser as string;
                return [
                    revealEntity({ entityIds: [sourceId], toPlayers: 'all' }),
                    ...mintAbilityOnStack(state, 'miracle_trigger', sourceId, pid, [], sourceId)
                ];
            };
