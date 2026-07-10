import { getCardBehavior, modifyEntityCounter, removeEntity } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { targetingRestrictionError } from '../../utils.js';

/**
         * "You may choose new targets for the copy" (CR 707.10c): posted per
         * minted stack copy. Answers: { target: null } keeps the inherited
         * targets; { targets: [...] } re-validates through the copied card's
         * own validateTargets + the universal restrictions; { cancel: true }
         * (only when the counters flag it cancelable — an optional copy)
         * removes the copy from the stack.
         */
export const copy_retarget = {
            id: 'copy_retarget', name: 'Copy: choose new targets? (or keep the originals)', types: ['choice'],
            validateAnswer: (state, choice, answer, chooserId) => {
                const a = answer as { target?: unknown; targets?: unknown; cancel?: unknown };
                if (a.cancel === true) {
                    return choice.counters?.cancelable === true ? true : 'This copy is not optional.';
                }
                if (a.target === null || a.targets === null || (a.target === undefined && a.targets === undefined)) return true;
                const ts = a.targets;
                if (!Array.isArray(ts) || ts.some(t => typeof t !== 'string')) {
                    return 'Answer must be { targets: string[] }, { target: null }, or { cancel: true }.';
                }
                const copyId = choice.counters!.copy as string;
                const copy = state.fields.stack.find(c => c.id === copyId);
                if (!copy) return 'The copy is no longer on the stack.';
                const behavior = getCardBehavior(getMtgDsl(), copy);
                if (behavior.validateTargets) {
                    const r = behavior.validateTargets(state, ts as string[], chooserId, { id: copyId });
                    if (r !== true) return r;
                }
                const restricted = targetingRestrictionError(state, ts as string[], chooserId);
                return restricted ?? true;
            },
            resolveChoice: (state, choice, answer, _chooserId) => {
                const a = answer as { targets?: string[] | null; cancel?: boolean };
                const copyId = choice.counters!.copy as string;
                const copy = state.fields.stack.find(c => c.id === copyId);
                if (!copy) return [];
                if (a.cancel === true) return [removeEntity({ entityId: copyId })];
                if (!Array.isArray(a.targets)) return []; // keep inherited targets
                return [modifyEntityCounter({ entityId: copyId, counterKey: 'targets', operation: 'set', value: a.targets.join(',') })];
            },
        } satisfies MtgCardDef;
