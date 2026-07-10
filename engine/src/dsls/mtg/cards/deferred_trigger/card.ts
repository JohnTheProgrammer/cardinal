import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef } from '../../types.js';

/**
         * The generic DEFERRED-TRIGGER stack object (CR 603.3). A triggered
         * ability whose handle produces DIRECT effects (not already a stack
         * mint) is wrapped by `apnapTriggerActions` into one of these — a
         * respondable stack object carrying the handle's already-computed
         * actions (`deferredActions`, JSON; computed at fire time so look-back
         * and simultaneity hold). When it resolves off the stack, it replays
         * exactly those actions — so EVERY triggered ability now gets its
         * priority/response window instead of applying inside the settle pass.
         * Mint-only; the ~40 handles that already mint their own stack object
         * (prowess, Blood Artist, targeted riders) pass through unwrapped.
         */
export const deferred_trigger = {
            id: 'deferred_trigger', name: 'Triggered ability', types: ['ability'],
            text: '',
            resolveEffect: (_state, instance) => {
                const raw = instance.counters?.deferredActions as string | undefined;
                return raw ? (JSON.parse(raw) as GameAction[]) : [];
            },
        } satisfies MtgCardDef;
