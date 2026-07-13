/** Bespoke hooks for extraction_specialist (data half in card.json) — the
 *  metamorphosis_fanatic ETB graveyard-return shape (MV<=2 filter, mandatory
 *  when a legal card exists), plus the hold rider: the returned creature is
 *  stamped extractionHoldBy and an aura modifier grants it defender+cantBlock
 *  while the Specialist lives (presence-derived — no lifecycle; the liveness
 *  sweep retires the aura with the source. Control-change edge ignored). */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enterBattlefield, manaValue, postChoice } from '../../utils.js';

const eligible = (state: Parameters<NonNullable<MtgCardDef['validateAnswer']>>[0], pid: string) =>
    (state.fields.graveyard[pid] || []).filter(c => {
        const b = getCardBehavior(getMtgDsl(), c);
        return b.types.includes('creature') && manaValue(b) <= 2;
    });

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    extract: {
        on: 'PERMANENT_ENTERED',
        handle: (state, self, action, _index) => {
            if ((action.payload?.entityId as string | undefined) !== self.id) return [];
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller) return [];
            if (eligible(state, controller).length === 0) return []; // no legal target — no choice (totality)
            return postChoice(state, choiceTemplateId('extraction_specialist', 'extract'), controller, { holdBy: self.id }, self.id);
        },
    },
};

export const choices: NonNullable<MtgCardDef['choices']> = {
    extract: {
        name: 'Extraction Specialist: return a creature card (mana value 2 or less) from your graveyard',
        validateAnswer: (state, _choice, answer, chooserId) => {
            const a = answer as { card?: unknown };
            if (typeof a.card !== 'string') return 'Answer must be { card: <graveyard creature id, mana value 2 or less> }.';
            return eligible(state, chooserId).some(c => c.id === a.card)
                ? true : `'${a.card}' is not a creature card with mana value 2 or less in your graveyard.`;
        },
        enumerateAnswers: (state, _choice, chooserId) => eligible(state, chooserId).map(c => ({ card: c.id })),
        resolveChoice: (state, choice, answer, chooserId) => {
            const a = answer as { card: string };
            const card = (state.fields.graveyard[chooserId] || []).find(x => x.id === a.card);
            if (!card) return [];
            return [
                ...enterBattlefield(state, card, chooserId),
                modifyEntityCounter({ entityId: card.id, counterKey: 'extractionHoldBy', operation: 'set', value: (choice.counters?.holdBy as string) ?? '' }),
            ];
        },
    },
};

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
    hold: {
        aura: true, layer: '7c',
        grantKeywords: ['defender', 'cantBlock'],
        matchTarget: (_state, source, target) =>
            (target as MtgCardInstance).counters?.extractionHoldBy === source.id,
    },
};
