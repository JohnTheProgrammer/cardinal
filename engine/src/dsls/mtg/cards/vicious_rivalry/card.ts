import { getCardBehavior } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { destroyPermanent, manaValue } from '../../utils.js';

/** Vicious Rivalry — "pay X life" additional cost (Toxic Deluge) then a
         *  mana-value-gated board wipe. Both creatures and noncreature
         *  artifacts route through destroyPermanent — it already picks the
         *  right zone-change action per permanent type (CREATURE_DIED for
         *  creatures/planeswalkers, a plain graveyard move otherwise) AND
         *  enforces CR 702.12 (destroy does nothing to indestructible) —
         *  hand-rolling CREATURE_DIED here would silently kill indestructible
         *  creatures this "Destroy" effect must not touch. */
export const vicious_rivalry = {
            id: 'vicious_rivalry', name: 'Vicious Rivalry', types: ['sorcery'], manaCost: '2BG',
            text: 'As an additional cost to cast this spell, pay X life. Destroy all artifacts and creatures with mana value X or less.',
            colors: ['B', 'G'],
            additionalCost: { life: 'X' },
            resolveEffect: (state, instance, _c, _t) => {
                const x = (instance.counters?.x as number | undefined) ?? 0;
                const out: GameAction[] = [];
                for (const pid of state.players) {
                    for (const perm of state.fields.battlefield[pid] || []) {
                        const types = getCardBehavior(getMtgDsl(), perm).types;
                        if ((!types.includes('creature') && !types.includes('artifact')) || manaValue(perm) > x) continue;
                        out.push(...destroyPermanent(state, perm.id));
                    }
                }
                return out;
            },
        } satisfies MtgCardDef;
