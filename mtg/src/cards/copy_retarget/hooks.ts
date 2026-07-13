/** Bespoke hooks for copy_retarget — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior, modifyEntityCounter, removeEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { targetingRestrictionError } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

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
                    // Declared arity holds for a copy's new targets too (the
                    // CAST guard's central check doesn't see this lane).
                    if (behavior.targetArity) {
                        const { min, max } = behavior.targetArity;
                        if (min !== undefined && (ts as string[]).length < min) return `Requires at least ${min} target(s).`;
                        if (typeof max === 'number' && (ts as string[]).length > max) return `Takes at most ${max} target(s).`;
                    }
                    const r = behavior.validateTargets(state, ts as string[], chooserId, { id: copyId });
                    if (r !== true) return r;
                }
                const restricted = targetingRestrictionError(state, ts as string[], chooserId);
                return restricted ?? true;
            };

export const resolveChoice: NonNullable<MtgCardDef['resolveChoice']> = (state, choice, answer, chooserId) => {
                const a = answer as { targets?: string[] | null; cancel?: boolean };
                const copyId = choice.counters!.copy as string;
                const copy = state.fields.stack.find(c => c.id === copyId);
                if (!copy) return [];
                if (a.cancel === true) return [removeEntity({ entityId: copyId })];
                // Cipher CASTS its copy (CR 702.99c) — when the poster flags
                // emitCast, the copy counts as a cast: storm/magecraft tallies
                // + the SPELL_CAST event, with the FINAL targets. Lutri-class
                // resolution copies (not cast, CR 707.10) don't set the flag.
                const castEmissions: GameAction[] = choice.counters?.emitCast === true ? [
                    modifyCounter({ counterId: 'spells_cast_this_turn', playerId: chooserId, operation: 'add', value: 1 }),
                    modifyCounter({ counterId: 'spells_cast_this_game', playerId: chooserId, operation: 'add', value: 1 }),
                    { type: 'SPELL_CAST', playerId: chooserId, payload: { playerId: chooserId, cardId: copyId, targets: Array.isArray(a.targets) ? a.targets : ((copy.counters?.targets as string | undefined) ?? '').split(',').filter(Boolean) } },
                ] : [];
                if (!Array.isArray(a.targets)) return castEmissions; // keep inherited targets
                return [
                    modifyEntityCounter({ entityId: copyId, counterKey: 'targets', operation: 'set', value: a.targets.join(',') }),
                    ...castEmissions,
                ];
            };
