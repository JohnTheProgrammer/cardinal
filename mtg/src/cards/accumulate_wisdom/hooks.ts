/** Bespoke hooks for accumulate_wisdom (data half in card.json) — the
 *  flow_state dig shape; the threshold ("three or more Lessons in your
 *  graveyard") simply raises the template's take. */
import { getCardBehavior, revealEntity } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { postChoice } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) => {
    const top = (state.fields.deck[controllerId] || []).slice(0, 3);
    if (top.length === 0) return [];
    const lessons = (state.fields.graveyard[controllerId] || [])
        .filter(c => (getCardBehavior(getMtgDsl(), c).subtypes ?? []).includes('Lesson')).length;
    const take = lessons >= 3 ? top.length : 1;
    return [
        revealEntity({ field: 'deck', fieldPlayerId: controllerId, index: 0, amount: top.length, toPlayers: [controllerId] }),
        ...postChoice(state, 'dig_hand_bottom', controllerId, { ids: top.map(c => c.id).join(','), take }, instance.id),
    ];
};
