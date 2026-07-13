/** Bespoke hooks for cavern_of_souls (data half in card.json): the as-enters
 *  type choice (entry-posted — the shockland atomicity model) storing
 *  counters.chosenType; five creature-restricted any-color mana keys gated on
 *  the choice. DIVERGENCES (text states implemented behavior): the colored
 *  mana is restricted to CREATURE spells (existing creature pool), not
 *  chosen-type spells only; pre-floated cavern mana loses the uncounterable
 *  rider (pools carry no provenance) — the auto-payment plan path, i.e. the
 *  normal way to cast, carries it (payAndTap's typedUncounterableMana scan). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';

/** Creature subtypes visible in the chooser's own cards (hand, battlefield,
 *  graveyard, library — you know your decklist), deduped and sorted. */
function typeUniverse(state: Parameters<NonNullable<MtgCardDef['validateAnswer']>>[0], pid: string): string[] {
    const out = new Set<string>();
    for (const zone of ['hand', 'battlefield', 'graveyard', 'deck'] as const) {
        for (const c of state.fields[zone]?.[pid] || []) {
            const b = getCardBehavior(getMtgDsl(), c);
            if (b.types.includes('creature')) for (const st of b.subtypes ?? []) out.add(st);
        }
    }
    return out.size ? [...out].sort() : ['Human'];
}

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    attune: {
        on: 'PERMANENT_ENTERED',
        handle: (state, self, action, _index) => {
            if ((action.payload?.entityId as string | undefined) !== self.id) return [];
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller) return [];
            return postChoice(state, choiceTemplateId('cavern_of_souls', 'attune'), controller, { cavern: self.id }, self.id);
        },
    },
};

export const choices: NonNullable<MtgCardDef['choices']> = {
    attune: {
        name: 'Cavern of Souls: choose a creature type',
        validateAnswer: (_state, _choice, answer) => {
            const t = (answer as { type?: unknown })?.type;
            return typeof t === 'string' && /^[A-Z][A-Za-z'-]+$/.test(t)
                ? true : 'Answer must be { type: <a creature type, e.g. "Human"> }.';
        },
        enumerateAnswers: (state, choice) =>
            typeUniverse(state, choice.counters?.chooser as string).slice(0, 30).map(type => ({ type })),
        resolveChoice: (state, choice, answer, _chooserId) => {
            const cavern = choice.counters?.cavern as string;
            if (!findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, cavern)) return [];
            return [modifyEntityCounter({ entityId: cavern, counterKey: 'chosenType', operation: 'set', value: (answer as { type: string }).type })];
        },
    },
};

import type { MtgCardInstance } from '../../types.js';
const gated = {
    restriction: 'creature' as const,
    availableIf: (_s: unknown, perm: MtgCardInstance) => typeof perm.counters?.chosenType === 'string',
};

export const manaAbilities: NonNullable<MtgCardDef['manaAbilities']> = {
    c: { produces: 'C' },
    w: { produces: 'W', ...gated },
    u: { produces: 'U', ...gated },
    b: { produces: 'B', ...gated },
    r: { produces: 'R', ...gated },
    g: { produces: 'G', ...gated },
};
