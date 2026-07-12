/** Bespoke hooks for fractured_identity — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes, mintCreatureTokens } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) => {
                const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                if (!loc || loc.fieldName !== 'battlefield') return 'Target a nonland permanent on the battlefield.';
                return !currentTypes(state, loc.entity as MtgCardInstance).includes('land') ? true : 'Target must be a nonland permanent.';
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, _c, targets) => {
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                if (!loc || loc.fieldName !== 'battlefield') return [];
                const perm = loc.entity as MtgCardInstance;
                const owner = loc.playerId!;
                // Copiable printed-value overrides (Esika precedent).
                const overrides: Record<string, unknown> = {};
                for (const key of ['power', 'toughness', 'subtypes', 'name', 'colors'] as const) {
                    const own = (perm as unknown as Record<string, unknown>)[key];
                    if (own !== undefined) overrides[key] = own;
                }
                const actions: GameAction[] = [];
                for (const p of state.players) {
                    if (p === owner) continue;
                    actions.push(...mintCreatureTokens(state, perm.entityId, p, 1, { overrides }));
                }
                actions.push(moveEntity({ entityId: perm.id, toField: 'exile', toPlayerId: owner }));
                return actions;
            };
