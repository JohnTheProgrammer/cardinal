/** Bespoke hooks for restless_cottage — the animationLand shape can't take
 *  the Restless attack trigger (factory cards have no trigger slot), so the
 *  animate ability/modifier pair is cloned here beside it. The exile pick is
 *  the territorial_kavu "up to one from a graveyard" choice shape. */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens, postChoice, registerModifier } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
    animate: {
        name: 'Restless Cottage: become a 4/4 Horror until end of turn', manaCost: '2BG',
        resolveEffect: (state, instance, _c, _targets) => {
            const source = instance.counters!.source as string;
            return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName === 'battlefield'
                ? registerModifier(state, { key: 'animate_land', sourceTemplateId: 'restless_cottage', sourceInstanceId: source, targetId: source })
                : [];
        },
    },
};

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
    animate_land: {
        untilEndOfTurn: true, layer: '7b',
        modifyTypes: (types) => types.includes('creature') ? types : [...types, 'creature'],
        modifySubtypes: (subtypes) => [...subtypes, 'Horror'],
        calculatePower: () => 4,
        calculateToughness: () => 4,
    },
};

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    restless_raid: {
        on: 'DECLARE_ATTACKERS',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, index) => {
            if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller) return [];
            return [
                ...mintCreatureTokens(state, 'food_token', controller, 1, { uniq: index }),
                ...postChoice(state, choiceTemplateId('restless_cottage', 'raid'), controller, {}, index),
            ];
        },
    },
};

export const choices: NonNullable<MtgCardDef['choices']> = {
    raid: {
        name: 'Restless Cottage attacks: exile up to one card from a graveyard',
        validateAnswer: (state, _choice, answer) => {
            const c = (answer as { card?: unknown })?.card;
            if (c == null) return true; // "up to one" — may exile none
            return typeof c === 'string'
                && state.players.some(p => (state.fields.graveyard[p] || []).some(x => x.id === c))
                ? true : `'${String(c)}' is not a card in a graveyard.`;
        },
        enumerateAnswers: (state) => {
            const out: unknown[] = [{}];
            for (const pid of state.players) {
                for (const c of state.fields.graveyard[pid] || []) out.push({ card: c.id });
            }
            return out;
        },
        resolveChoice: (state, _choice, answer) => {
            const c = (answer as { card?: string })?.card;
            if (!c) return [];
            const owner = state.players.find(p => (state.fields.graveyard[p] || []).some(x => x.id === c));
            return owner ? [moveEntity({ entityId: c, toField: 'exile', toPlayerId: owner })] : [];
        },
    },
};
