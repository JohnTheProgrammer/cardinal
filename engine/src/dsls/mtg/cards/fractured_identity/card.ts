import { findEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes, mintCreatureTokens } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Fractured Identity — exile target nonland permanent; each player
         *  other than its controller creates a token copy (the Esika/Three
         *  Steps copy-token overrides; 2-player → the opponent gets the copy). */
export const fractured_identity = {
            id: 'fractured_identity', name: 'Fractured Identity', types: ['sorcery'], manaCost: '3WU',
            text: "Exile target nonland permanent. Each player other than its controller creates a token that's a copy of it.",
            colors: ['W', 'U'],
            validateTargets: (state, targets) => {
                const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                if (!loc || loc.fieldName !== 'battlefield') return 'Target a nonland permanent on the battlefield.';
                return !currentTypes(state, loc.entity as MtgCardInstance).includes('land') ? true : 'Target must be a nonland permanent.';
            },
            resolveEffect: (state, _i, _c, targets) => {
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
            },
        } satisfies MtgCardDef;
