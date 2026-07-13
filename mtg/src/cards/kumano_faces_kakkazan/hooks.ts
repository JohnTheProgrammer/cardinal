/** Bespoke hooks for kumano_faces_kakkazan (data half in card.json) — the
 *  first TRANSFORM saga: sagaTriggers' transformInto + the shared
 *  pending_creature_entry_counters stamp (chapter II). Back face:
 *  etching_of_kumano. */
import { getCardBehavior, modifyCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { sagaTriggers } from '../../utils.js';
import { findEntity } from '@cardinal/engine/engine/index.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = sagaTriggers({
    finalChapter: 3,
    transformInto: 'etching_of_kumano',
    chapters: {
        // I — 1 damage to each opponent and each planeswalker they control.
        1: (state, self, _index) => {
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller) return [];
            const actions: GameAction[] = [];
            for (const pid of state.players) {
                if (pid === controller) continue;
                actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: pid, amount: 1, sourceId: self.id } });
                for (const perm of state.fields.battlefield[pid] || []) {
                    if (getCardBehavior(getMtgDsl(), perm).types.includes('planeswalker')) {
                        actions.push({ type: 'DAMAGE_TARGET', payload: { targetId: perm.id, amount: 1, sourceId: self.id } });
                    }
                }
            }
            return actions;
        },
        // II — stamp "next creature spell this turn enters with +1/+1".
        2: (state, self, _index) => {
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller) return [];
            return [modifyCounter({ counterId: 'pending_creature_entry_counters', playerId: controller, operation: 'add', value: 1 })];
        },
        // III — handled by transformInto (exile & return transformed).
        3: () => [],
    },
});
