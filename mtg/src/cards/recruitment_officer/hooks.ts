/** Bespoke hooks for recruitment_officer (data half in card.json) — the
 *  flow_state dig shape on the dig_hand_bottom template, using its new
 *  filter/optional params. DIVERGENCE: the printed "random order" bottoming
 *  is player-ordered (the template's contract); text states implemented
 *  behavior. */
import { revealEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef } from '../../types.js';
import { postChoice } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
    recruit: {
        name: 'Recruitment Officer: dig 4 for a cheap creature', manaCost: '3W',
        resolveEffect: (state, instance, controllerId, _targets) => {
            const top = (state.fields.deck[controllerId] || []).slice(0, 4);
            if (top.length === 0) return [];
            return [
                revealEntity({ field: 'deck', fieldPlayerId: controllerId, index: 0, amount: top.length, toPlayers: [controllerId] }),
                ...postChoice(state, 'dig_hand_bottom', controllerId, {
                    ids: top.map(c => c.id).join(','), take: 1,
                    filter: JSON.stringify({ creature: true, maxManaValue: 3 }), optional: true,
                }, instance.id),
            ];
        },
    },
};
