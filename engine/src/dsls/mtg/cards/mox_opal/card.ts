import { findEntity } from '../../../../engine/index.js';
import { GameState } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes } from '../../utils.js';

export const mox_opal = {
            id: 'mox_opal', name: 'Mox Opal', types: ['artifact'], supertypes: ['Legendary'], manaCost: '0',
            text: 'Metalcraft — {T}: Add one mana of any color. Activate only if you control three or more artifacts.',
            manaAbilities: (() => {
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
            })(),
        } satisfies MtgCardDef;
