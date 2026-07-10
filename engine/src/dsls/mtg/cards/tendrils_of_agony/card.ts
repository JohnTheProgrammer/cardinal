import { MtgCardDef } from '../../types.js';
import { gainLife } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const tendrils_of_agony = {
            id: 'tendrils_of_agony', name: 'Tendrils of Agony', types: ['sorcery'], manaCost: '2BB',
            text: 'Target player loses 2 life and you gain 2 life. Storm (When you cast this spell, copy it for each spell cast before it this turn. You may choose new targets for the copies.)',
            storm: true,
            validateTargets: (state, targets) =>
                targets.length === 1 && state.players.includes(targets[0]!)
                    ? true : 'Requires one target player.',
            resolveEffect: (state, instance, _c, targets) => {
                const controller = (instance.counters?.controller as string | undefined) ?? state.turnState.activePlayerId!;
                return [
                    modifyCounter({ counterId: 'health', playerId: targets[0]!, operation: 'add', value: -2 }),
                    ...gainLife(state, controller, 2),
                ];
            },
        } satisfies MtgCardDef;
