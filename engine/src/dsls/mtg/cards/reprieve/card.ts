import { getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef } from '../../types.js';
import { moveEntity } from '../../writes.js';

export const reprieve = {
            id: 'reprieve', name: 'Reprieve', types: ['instant'], manaCost: '1W',
            text: "Return target spell to its owner's hand. Draw a card.",
            // NOT the shared targetStackSpell() — that helper is built for the
            // COUNTERSPELL suite and rejects "can't be countered" spells
            // (uncounterable / cantBeCountered / grantsUncounterable). Reprieve
            // is a RETURN, not a counter (see resolveEffect below), so per CR
            // it works right through "this spell can't be countered" — only
            // "an ability, not a spell" is actually illegal here.
            validateTargets: (state, targets) => {
                if (targets.length !== 1) return 'Requires exactly one target spell.';
                const target = state.fields.stack.find(c => c.id === targets[0]);
                if (!target) return `'${targets[0]}' is not a spell on the stack.`;
                const b = getCardBehavior(getMtgDsl(), target);
                if (b.types.includes('ability')) return `'${target.name}' is an ability, not a spell — Reprieve can't target it.`;
                return true;
            },
            resolveEffect: (state, _i, controllerId, targets) => {
                const spell = state.fields.stack.find(c => c.id === targets[0]);
                const actions: GameAction[] = [];
                if (spell) {
                    // A RETURN, not a counter (works through "can't be countered").
                    actions.push(moveEntity({ entityId: spell.id, toField: 'hand', toPlayerId: (spell.owner as string | undefined) ?? (spell.counters?.controller as string) }));
                }
                actions.push({ type: 'DRAW_CARD', payload: { playerId: controllerId } });
                return actions;
            },
        } satisfies MtgCardDef;
