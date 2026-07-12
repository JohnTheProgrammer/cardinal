/** Bespoke hooks for paradoxical_outcome — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { moveEntity } from '../../writes.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets, casterId) => {
                if (new Set(targets).size !== targets.length) return 'Duplicate targets.';
                for (const t of targets) {
                    const perm = (state.fields.battlefield[casterId] || []).find(c => c.id === t);
                    if (!perm) return `'${t}' is not a permanent you control.`;
                    if (perm.isToken === true) return `'${perm.name}' is a token.`;
                    if (getCardBehavior(getMtgDsl(), perm).types.includes('land')) return `'${perm.name}' is a land.`;
                }
                return true;
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, controllerId, targets) => {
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
            };
