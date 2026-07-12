/** Bespoke hooks for deferred_trigger — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef } from '../../types.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (_state, instance) => {
                const raw = instance.counters?.deferredActions as string | undefined;
                return raw ? (JSON.parse(raw) as GameAction[]) : [];
            };
