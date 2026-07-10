import { MtgCardDef } from '../../types.js';
import { chosenMethod, destroyPermanent, isCreatureNow, targetCreature } from '../../utils.js';

export const damn = {
            id: 'damn', name: 'Damn', types: ['sorcery'], manaCost: 'BB',
            text: 'Destroy target creature. It can\'t be regenerated. Overload {2}{W}{W} (destroy EACH creature instead).',
            alternateCosts: {
                overload: { name: 'Overload {2}{W}{W} — destroy each creature', cost: { mana: '2WW' } },
            },
            validateTargets: (state, targets, casterId, self) => {
                if (self?.method === 'overload') return true; // no targets overloaded
                return targetCreature('a creature on the battlefield')(state, targets, casterId);
            },
            resolveEffect: (state, instance, _c, targets) =>
                chosenMethod(instance) === 'overload'
                    ? state.players.flatMap(pid =>
                        (state.fields.battlefield[pid] || [])
                            .filter(c => isCreatureNow(state, c))
                            .flatMap(c => destroyPermanent(state, c.id)))
                    : destroyPermanent(state, targets[0]!),
        } satisfies MtgCardDef;
