import { MtgCardDef } from '../../types.js';
import { targetCreature } from '../../utils.js';

/**
         * Witchstalker Frenzy — "costs {1} less to cast for each creature that
         * ATTACKED this turn" (the tracker counts attackers even after they die
         * or combat ends — oracle says attacked, not attacking). 5 damage to
         * target creature.
         */
export const witchstalker_frenzy = {
            id: 'witchstalker_frenzy', name: 'Witchstalker Frenzy', types: ['instant'], manaCost: '3R',
            text: 'This spell costs {1} less to cast for each creature that attacked this turn. Witchstalker Frenzy deals 5 damage to target creature.',
            reduceCost: (state) => state.counters.creatures_attacked_this_turn ?? 0,
            validateTargets: targetCreature('a creature on the battlefield'),
            resolveEffect: (_state, instance, _controller, targets) => [
                { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 5, sourceId: instance.id } },
            ],
        } satisfies MtgCardDef;
