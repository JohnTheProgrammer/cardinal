/** Bespoke hooks for reprieve — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { moveEntity } from '../../writes.js';

            // NOT the shared targetStackSpell() — that helper is built for the
            // COUNTERSPELL suite and rejects "can't be countered" spells
            // (uncounterable / cantBeCountered / grantsUncounterable). Reprieve
            // is a RETURN, not a counter (see resolveEffect below), so per CR
            // it works right through "this spell can't be countered" — only
            // "an ability, not a spell" is actually illegal here.
export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) => {
                if (targets.length !== 1) return 'Requires exactly one target spell.';
                const target = state.fields.stack.find(c => c.id === targets[0]);
                if (!target) return `'${targets[0]}' is not a spell on the stack.`;
                const b = getCardBehavior(getMtgDsl(), target);
                if (b.types.includes('ability')) return `'${target.name}' is an ability, not a spell — Reprieve can't target it.`;
                return true;
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, _i, controllerId, targets) => {
                const spell = state.fields.stack.find(c => c.id === targets[0]);
                const actions: GameAction[] = [];
                if (spell) {
                    // A RETURN, not a counter (works through "can't be countered").
                    actions.push(moveEntity({ entityId: spell.id, toField: 'hand', toPlayerId: (spell.owner as string | undefined) ?? (spell.counters?.controller as string) }));
                }
                actions.push({ type: 'DRAW_CARD', payload: { playerId: controllerId } });
                return actions;
            };
