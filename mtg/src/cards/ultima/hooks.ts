/** Bespoke hooks for ultima (data half in card.json) — the FIRST "end the
 *  turn" (CR 728): destroy all artifacts and creatures, exile everything
 *  else on the stack (728.1a), raise end_turn_requested (every step
 *  fast-forwards to cleanup, which resets it), and exile itself via the
 *  stackDestination stamp. */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { destroyPermanent, isCreatureNow } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _c, _targets) => {
    const actions: GameAction[] = [];
    for (const pid of state.players) {
        for (const perm of state.fields.battlefield[pid] || []) {
            const b = getCardBehavior(getMtgDsl(), perm);
            if (b.types.includes('artifact') || isCreatureNow(state, perm)) {
                actions.push(...destroyPermanent(state, perm.id));
            }
        }
    }
    actions.push(
        // CR 728.1a via THE chokepoint (the state lint forbids a card-level
        // counter set): exile the rest of the stack + raise the fast-forward.
        { type: 'END_THE_TURN', payload: { exceptId: instance.id } },
    );
    return actions;
};

// "End the turn" includes THIS card (CR 728.1a): the terminal-zone override
// must be a resolveSpell — a stackDestination counter written in
// resolveEffect is read too late (the time_spiral lesson, verbatim).
export const resolveSpell: NonNullable<MtgCardDef['resolveSpell']> = (_state, instance, controllerId, _t) => [
    moveEntity({ entityId: instance.id, toField: 'exile', toPlayerId: controllerId }),
];
