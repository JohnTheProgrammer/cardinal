/** Bespoke hooks for sink_into_stupor — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets, casterId) => {
                if (targets.length !== 1) return 'Requires one target: a spell, or a nonland permanent an opponent controls.';
                const t = targets[0]!;
                if (state.fields.stack.some(c => c.id === t)) return true;
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                if (loc && loc.fieldName === 'battlefield' && loc.playerId !== casterId
                    && !currentTypes(state, loc.entity as MtgCardInstance).includes('land')) return true;
                return `'${t}' is not a legal Sink into Stupor target.`;
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, _c, targets) => {
                const t = targets[0]!;
                const onStack = state.fields.stack.find(c => c.id === t);
                if (onStack) {
                    return [moveEntity({ entityId: t, toField: 'hand', toPlayerId: (onStack.owner as string | undefined) ?? (onStack.counters?.controller as string) })];
                }
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                if (!loc || loc.fieldName !== 'battlefield') return [];
                const perm = loc.entity as MtgCardInstance;
                return [moveEntity({ entityId: perm.id, toField: 'hand', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! })];
            };
