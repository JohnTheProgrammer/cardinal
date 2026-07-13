/** Bespoke hooks for dauntless_bodyguard (data half in card.json): an
 *  as-enters ward choice (stored as a counter; no other creature -> no
 *  choice, the ward is simply blank) + a sacrifice ability granting the
 *  chosen creature indestructible until end of turn. */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { isCreatureNow, postChoice, registerModifier } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    oath: {
        on: 'PERMANENT_ENTERED',
        handle: (state, self, action, _index) => {
            if ((action.payload?.entityId as string | undefined) !== self.id) return [];
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller) return [];
            const others = (state.fields.battlefield[controller] || []).filter(c => c.id !== self.id && isCreatureNow(state, c));
            if (others.length === 0) return []; // nothing to guard — no choice (totality)
            return postChoice(state, choiceTemplateId('dauntless_bodyguard', 'oath'), controller, { ward: self.id }, self.id);
        },
    },
};

export const choices: NonNullable<MtgCardDef['choices']> = {
    oath: {
        name: 'Dauntless Bodyguard: choose another creature you control to guard',
        validateAnswer: (state, choice, answer, chooserId) => {
            const a = answer as { card?: unknown };
            if (typeof a.card !== 'string') return 'Answer must be { card: <another creature you control> }.';
            const self = choice.counters?.ward as string;
            const c = (state.fields.battlefield[chooserId] || []).find(x => x.id === a.card);
            return c && c.id !== self && isCreatureNow(state, c) ? true : `'${a.card}' is not another creature you control.`;
        },
        enumerateAnswers: (state, choice, chooserId) => {
            const self = choice.counters?.ward as string;
            return (state.fields.battlefield[chooserId] || [])
                .filter(c => c.id !== self && isCreatureNow(state, c))
                .map(c => ({ card: c.id }));
        },
        resolveChoice: (_state, choice, answer, _chooserId) => [
            modifyEntityCounter({ entityId: choice.counters?.ward as string, counterKey: 'guarding', operation: 'set', value: (answer as { card: string }).card }),
        ],
    },
};

export const abilities: NonNullable<MtgCardDef['abilities']> = {
    shield: {
        name: 'Dauntless Bodyguard: sacrifice — the chosen creature gains indestructible until end of turn',
        sacrificeSourceCost: true,
        resolveEffect: (state, instance, _controllerId, _targets) => {
            const source = instance.counters!.source as string;
            const guarded = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.entity.counters?.guarding as string | undefined
                ?? (instance.counters?.guarding as string | undefined);
            if (!guarded || !findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, guarded)) return [];
            return registerModifier(state, { key: 'shielded', sourceTemplateId: 'dauntless_bodyguard', sourceInstanceId: source, targetId: guarded });
        },
    },
};

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
    shielded: {
        untilEndOfTurn: true,
        grantKeywords: ['indestructible'],
    },
};
