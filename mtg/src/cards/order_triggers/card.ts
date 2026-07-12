import { createOrderTriggersChoice } from '@cardinal/engine/dsls/shared.js';
import { MtgCardDef } from '../../types.js';
import { mtgApnapPolicy } from '../../utils.js';

/**
         * The trigger-stacking order choice (CR 603.3b): when two or more of
         * YOUR triggered abilities fire simultaneously, you choose the order
         * they go on the stack (first-listed stacks first, so it resolves
         * LAST). Params carry the firings' pre-computed actions as JSON; the
         * continuation also emits the remaining players' steps (APNAP).
         */
export const order_triggers = {
            id: 'order_triggers', name: 'Order your simultaneous triggered abilities', types: ['choice'],
            ...createOrderTriggersChoice(mtgApnapPolicy),
        } satisfies MtgCardDef;
