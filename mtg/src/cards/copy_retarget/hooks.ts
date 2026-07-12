/** Bespoke hooks for copy_retarget — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior, modifyEntityCounter, removeEntity } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { targetingRestrictionError } from '../../utils.js';

export const validateAnswer: NonNullable<MtgCardDef['validateAnswer']> = (state, choice, answer, chooserId) => {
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
            };

export const resolveChoice: NonNullable<MtgCardDef['resolveChoice']> = (state, choice, answer, _chooserId) => {
                const a = answer as { targets?: string[] | null; cancel?: boolean };
                const copyId = choice.counters!.copy as string;
                const copy = state.fields.stack.find(c => c.id === copyId);
                if (!copy) return [];
                if (a.cancel === true) return [removeEntity({ entityId: copyId })];
                if (!Array.isArray(a.targets)) return []; // keep inherited targets
                return [modifyEntityCounter({ entityId: copyId, counterKey: 'targets', operation: 'set', value: a.targets.join(',') })];
            };
