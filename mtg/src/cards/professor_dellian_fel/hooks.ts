/** Bespoke hooks for professor_dellian_fel (data half in card.json) — the
 *  jace/gideon loyalty-suite shape. The +2 goes through gainLife (the
 *  chokepoint), which is what makes the −6 emblem's LIFE_GAINED listener
 *  see it. */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { destroyPermanent, gainLife, isCreatureNow, mintEmblem } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
    sustain: {
        name: 'Dellian Fel +2: you gain 3 life', loyaltyCost: 2,
        resolveEffect: (state, _instance, controllerId, _targets) => gainLife(state, controllerId, 3),
    },
    tuition: {
        name: 'Dellian Fel 0: draw a card and lose 1 life', loyaltyCost: 0,
        resolveEffect: (_state, _instance, controllerId, _targets) => [
            { type: 'DRAW_CARD', payload: { playerId: controllerId } },
            modifyCounter({ counterId: 'health', playerId: controllerId, operation: 'add', value: -1 }),
        ],
    },
    expel: {
        name: 'Dellian Fel −3: destroy target creature', loyaltyCost: -3,
        validateTargets: (state, targets) => {
            const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
            return loc && loc.fieldName === 'battlefield' && isCreatureNow(state, loc.entity as MtgCardInstance)
                ? true : 'Requires one target creature.';
        },
        resolveEffect: (state, _instance, _c, targets) =>
            targets[0] ? destroyPermanent(state, targets[0]) : [],
    },
    legacy: {
        name: 'Dellian Fel −6: the life-drain emblem', loyaltyCost: -6,
        resolveEffect: (state, _instance, controllerId, _targets) =>
            mintEmblem(state, controllerId, 'dellian_fel_emblem'),
    },
};
