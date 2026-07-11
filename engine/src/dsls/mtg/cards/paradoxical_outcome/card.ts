import { getCardBehavior } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { moveEntity } from '../../writes.js';

/** Paradoxical Outcome — "any number of target": validateTargets is
         *  card-defined, so a loop covers it (enumeration deliberately stays
         *  single-target, the spree-mode gap). */
export const paradoxical_outcome = {
            id: 'paradoxical_outcome', name: 'Paradoxical Outcome', types: ['instant'], manaCost: '3U',
            targetArity: { max: 'any' }, // "any number of targets" — client composes the multi-target cast
            text: "Return any number of target nonland, nontoken permanents you control to their owners' hands. Draw a card for each card returned to your hand this way.",
            validateTargets: (state, targets, casterId) => {
                if (new Set(targets).size !== targets.length) return 'Duplicate targets.';
                for (const t of targets) {
                    const perm = (state.fields.battlefield[casterId] || []).find(c => c.id === t);
                    if (!perm) return `'${t}' is not a permanent you control.`;
                    if (perm.isToken === true) return `'${perm.name}' is a token.`;
                    if (getCardBehavior(getMtgDsl(), perm).types.includes('land')) return `'${perm.name}' is a land.`;
                }
                return true;
            },
            resolveEffect: (state, _i, controllerId, targets) => {
                const actions: GameAction[] = [];
                // "Draw a card for each card returned to YOUR hand this way" —
                // a permanent you control but don't own (e.g. stolen) goes to
                // its OWNER's hand, not yours, and must NOT count toward the
                // draw (only permanents actually landing in the caster's own
                // hand do).
                let returnedToOwnHand = 0;
                for (const t of targets) {
                    const perm = (state.fields.battlefield[controllerId] || []).find(c => c.id === t);
                    if (!perm) continue;
                    const owner = (perm.owner as string | undefined) ?? controllerId;
                    actions.push(moveEntity({ entityId: t, toField: 'hand', toPlayerId: owner }));
                    if (owner === controllerId) returnedToOwnHand++;
                }
                if (returnedToOwnHand > 0) actions.push({ type: 'DRAW_CARD', payload: { playerId: controllerId, count: returnedToOwnHand } });
                return actions;
            },
        } satisfies MtgCardDef;
