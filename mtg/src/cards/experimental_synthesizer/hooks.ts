/** Bespoke hooks for experimental_synthesizer (data half in card.json):
 *  twin impulse triggers (entry + LEFT_BATTLEFIELD — the ragavan impulse
 *  stamps) and a sorcery-only sacrifice mint. */
import { findEntity, revealEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { mintCreatureTokens, sorcerySpeed } from '../../utils.js';
import { moveEntity } from '../../writes.js';

const impulseTop = (state: Parameters<NonNullable<MtgCardDef['resolveEffect']>>[0], controller: string): GameAction[] => {
    const top = (state.fields.deck[controller] || [])[0];
    if (!top) return [];
    return [
        revealEntity({ entityIds: [top.id], toPlayers: 'all' }),
        modifyEntityCounter({ entityId: top.id, counterKey: 'impulsePlayableBy', operation: 'set', value: controller }),
        modifyEntityCounter({ entityId: top.id, counterKey: 'impulseTurn', operation: 'set', value: state.turnState.turnNumber }),
        moveEntity({ entityId: top.id, toField: 'exile', toPlayerId: controller }),
    ];
};

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    synth_in: {
        on: 'PERMANENT_ENTERED',
        handle: (state, self, action, _index) => {
            if ((action.payload?.entityId as string | undefined) !== self.id) return [];
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            return controller ? impulseTop(state, controller) : [];
        },
    },
    synth_out: {
        on: 'LEFT_BATTLEFIELD',
        looksBack: true, // the chromatic_star own-leave idiom
        handle: (state, self, action, _index) => {
            const p = action.payload as { entityId?: string; fromPlayerId?: string };
            if (p.entityId !== self.id) return [];
            return p.fromPlayerId ? impulseTop(state, p.fromPlayerId) : [];
        },
    },
};

export const abilities: NonNullable<MtgCardDef['abilities']> = {
    synthesize: {
        name: 'Experimental Synthesizer: sacrifice — make a 2/2 Samurai', manaCost: '2R',
        sacrificeSourceCost: true,
        activationCondition: (state, source) =>
            sorcerySpeed(state, source as never, findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)!.playerId!),
        resolveEffect: (state, instance, controllerId, _targets) =>
            mintCreatureTokens(state, 'samurai_token', controllerId, 1, { uniq: instance.id }),
    },
};
