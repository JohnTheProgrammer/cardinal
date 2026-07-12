/** Bespoke hooks for mox_opal — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { GameState } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes } from '../../utils.js';

export const manaAbilities: NonNullable<MtgCardDef['manaAbilities']> = (() => {
                const metalcraft = (state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>, perm: MtgCardInstance) => {
                    const ctrl = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, perm.id)?.playerId;
                    if (!ctrl) return false;
                    return (state.fields.battlefield[ctrl] || []).filter(c => currentTypes(state, c).includes('artifact')).length >= 3;
                };
                return {
                    w: { produces: 'W', availableIf: metalcraft }, u: { produces: 'U', availableIf: metalcraft },
                    b: { produces: 'B', availableIf: metalcraft }, r: { produces: 'R', availableIf: metalcraft },
                    g: { produces: 'G', availableIf: metalcraft },
                };
            })();
