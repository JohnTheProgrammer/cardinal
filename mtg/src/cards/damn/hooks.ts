/** Bespoke hooks for damn — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { chosenMethod, destroyPermanent, isCreatureNow, targetCreature } from '../../utils.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets, casterId, self) => {
                if (self?.method === 'overload') return true; // no targets overloaded
                return targetCreature('a creature on the battlefield')(state, targets, casterId);
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _c, targets) =>
                chosenMethod(instance) === 'overload'
                    ? state.players.flatMap(pid =>
                        (state.fields.battlefield[pid] || [])
                            .filter(c => isCreatureNow(state, c))
                            .flatMap(c => destroyPermanent(state, c.id)))
                    : destroyPermanent(state, targets[0]!);
