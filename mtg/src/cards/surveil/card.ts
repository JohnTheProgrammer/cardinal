import { concealEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef } from '../../types.js';
import { moveEntity } from '../../writes.js';

/** Shared surveil-1 (boolean bin-or-keep, N=1) — the `{toGraveyard}` yes/no
 *  form, distinct from `surveil_bin` (the surveil-2+ `{bin, top}` partition
 *  that also reorders the kept cards). Surveil 1 has no ordering to do, so it
 *  stays a boolean. Clients: the ten surveil lands, and Consider (whose lifted
 *  choice delegates to this def's validateAnswer/resolveChoice, appending its
 *  draw rider). */
export const surveil = {
            id: 'surveil', name: 'Surveil 1: graveyard the top card, or leave it', types: ['choice'],
            validateAnswer: (_state, _choice, answer) =>
                typeof (answer as { toGraveyard?: unknown })?.toGraveyard === 'boolean'
                    ? true : 'Answer must be { toGraveyard: boolean }.',
            resolveChoice: (state, _choice, answer, chooserId) => {
                const top = (state.fields.deck[chooserId] || [])[0];
                if (!top) return [];
                // Retract the surveil-time reveal either way: binned makes it moot
                // (graveyard is public) but KEPT leaves it on top of the (private)
                // library — an un-concealed reveal there is a standing leak (the
                // surveiller would keep seeing their own library top forever).
                const actions: GameAction[] = [concealEntity({ entityIds: [top.id] })];
                if ((answer as { toGraveyard: boolean }).toGraveyard) {
                    actions.push(moveEntity({ entityId: top.id, toField: 'graveyard', toPlayerId: chooserId }));
                }
                return actions;
            },
        } satisfies MtgCardDef;
