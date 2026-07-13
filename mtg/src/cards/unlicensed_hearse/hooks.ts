/** Bespoke hooks for unlicensed_hearse (data half in card.json): the
 *  esikas_chariot crew shape + a barrowgoyf-style CDA, except the count is a
 *  monotone instance counter stamped by its own exile ability ("exiled with
 *  it" is provenance, not a graveyard census). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enumerateIdCombinations, postChoice, registerModifier } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
    collect: {
        name: 'Unlicensed Hearse: exile up to two cards from a single graveyard', tapCost: true,
        resolveEffect: (state, instance, controllerId, _targets) => {
            const source = instance.counters!.source as string;
            return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName === 'battlefield'
                ? postChoice(state, choiceTemplateId('unlicensed_hearse', 'load'), controllerId, { source }, instance.id)
                : [];
        },
    },
    crew: {
        name: 'Crew 2', costComponents: { tapCreatures: { totalPower: 2 } },
        resolveEffect: (state, instance, _c, _targets) => {
            const source = instance.counters!.source as string;
            return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName === 'battlefield'
                ? registerModifier(state, { key: 'crewed', sourceTemplateId: 'unlicensed_hearse', sourceInstanceId: source, targetId: source })
                : [];
        },
    },
};

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
    crewed: { untilEndOfTurn: true, modifyTypes: (types) => types.includes('creature') ? types : [...types, 'creature'] },
    hearse_cda: {
        layer: '7a',
        calculatePower: (_b, _state, target) => (target.counters?.hearse_exiled as number | undefined) ?? 0,
        calculateToughness: (_b, _state, target) => (target.counters?.hearse_exiled as number | undefined) ?? 0,
    },
};

export const choices: NonNullable<MtgCardDef['choices']> = {
    load: {
        name: 'Unlicensed Hearse: exile up to two cards from a single graveyard',
        validateAnswer: (state, _choice, answer) => {
            const cards = (answer as { cards?: unknown })?.cards;
            if (cards == null) return true; // "up to two" — may exile none
            if (!Array.isArray(cards) || cards.some(x => typeof x !== 'string') || cards.length > 2
                || new Set(cards).size !== cards.length) return 'Answer must be { cards: <up to two card ids> }.';
            // A SINGLE graveyard: every picked card in the same player's bin.
            return state.players.some(p => (cards as string[]).every(id =>
                (state.fields.graveyard[p] || []).some(c => c.id === id)))
                ? true : 'All exiled cards must come from a single graveyard.';
        },
        enumerateAnswers: (state) => {
            const out: unknown[] = [{}];
            for (const pid of state.players) {
                const ids = (state.fields.graveyard[pid] || []).map(c => c.id);
                for (const id of ids) out.push({ cards: [id] });
                for (const pair of enumerateIdCombinations(ids, 2, 25)) out.push({ cards: pair });
            }
            return out;
        },
        resolveChoice: (state, choice, answer) => {
            const cards = ((answer as { cards?: string[] })?.cards ?? []).filter(id =>
                state.players.some(p => (state.fields.graveyard[p] || []).some(c => c.id === id)));
            if (cards.length === 0) return [];
            const source = choice.counters!.source as string;
            return [
                ...cards.map(id => {
                    const owner = state.players.find(p => (state.fields.graveyard[p] || []).some(c => c.id === id))!;
                    return moveEntity({ entityId: id, toField: 'exile', toPlayerId: owner });
                }),
                ...(findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName === 'battlefield'
                    ? [modifyEntityCounter({ entityId: source, counterKey: 'hearse_exiled', operation: 'add', value: cards.length })]
                    : []),
            ];
        },
    },
};
