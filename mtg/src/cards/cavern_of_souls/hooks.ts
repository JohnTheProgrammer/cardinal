/** Bespoke hooks for cavern_of_souls (data half in card.json): the as-enters
 *  type choice (entry-posted — the shockland atomicity model) storing
 *  counters.chosenType; five 'chosenType'-restricted any-color mana keys
 *  gated on the choice. The typed pool (floating_mana_typed, a Type:symbols
 *  CSV) is spendable ONLY on creature spells of the chosen type, and ANY
 *  spend — floated or plan-tapped — stamps cantBeCountered (the payment
 *  executor's typed-pool arm). Strict per the printed card. */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { postChoice, allKnownCreatureTypes } from '../../utils.js';

/** The pickable type universe: EVERY creature type the registry knows
 *  (batch 13 — the old own-cards scan hid legal picks; CR 601.2b allows any
 *  creature type, and naming outside your deck is a real play against
 *  Meddling-Mage-class effects). The chooser's OWN types sort first so the
 *  common pick is one tap; the client's name-family search bar covers the
 *  rest, and the validator's grammar still accepts free text beyond the
 *  registry. */
function typeUniverse(state: Parameters<NonNullable<MtgCardDef['validateAnswer']>>[0], pid: string): string[] {
    const own = new Set<string>();
    for (const zone of ['hand', 'battlefield', 'graveyard', 'deck'] as const) {
        for (const c of state.fields[zone]?.[pid] || []) {
            const b = getCardBehavior(getMtgDsl(), c);
            if (b.types.includes('creature')) for (const st of b.subtypes ?? []) own.add(st);
        }
    }
    const all = allKnownCreatureTypes().filter(t => t !== '*');
    return [...[...own].sort(), ...all.filter(t => !own.has(t))];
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
            typeUniverse(state, choice.counters?.chooser as string).map(type => ({ type })),
        resolveChoice: (state, choice, answer, _chooserId) => {
            const cavern = choice.counters?.cavern as string;
            if (!findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, cavern)) return [];
            return [modifyEntityCounter({ entityId: cavern, counterKey: 'chosenType', operation: 'set', value: (answer as { type: string }).type })];
        },
    },
};

import type { MtgCardInstance } from '../../types.js';
const gated = {
    restriction: 'chosenType' as const,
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
