/** Bespoke hooks for hidden_strings (data half in card.json) — the deck's
 *  namesake. Two REQUIRED distinct target permanents (CR 601.2c — uncastable
 *  without two legal targets), judged independently at resolution
 *  (independentTargets); the controller then picks tap / untap / none PER
 *  surviving target ("you MAY tap or untap"). CIPHER (CR 702.99): the
 *  resolved card may be encoded on a creature you control (exiled with an
 *  inherited combat-damage trigger; a hit lets its controller cast a free
 *  COPY — mintSpellCopiesOnStack + copy_retarget). Copies aren't encodable
 *  (they cease on resolution, CR 707.10a). */
import { addTrigger, findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { isCreatureNow, mintSpellCopiesOnStack, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

// PER-TARGET legality only — the two-required count is the guard's central
// targetArity check, so the independent resolution re-check (singleton
// calls, CR 608.2b) doesn't false-fizzle.
export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) => {
    if (new Set(targets).size !== targets.length) return 'The two targets must be different permanents.';
    for (const t of targets) {
        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
        if (!loc || loc.fieldName !== 'battlefield') return `'${t}' is not a permanent on the battlefield.`;
    }
    return true;
};

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, targets) => {
    const actions: GameAction[] = [];
    // "You MAY tap or untap" — a per-target mode pick (tap / untap / none)
    // over the targets still legal at resolution.
    const live = targets.filter(t =>
        findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t)?.fieldName === 'battlefield');
    if (live.length > 0) {
        actions.push(...postChoice(state, choiceTemplateId('hidden_strings', 'pull'), controllerId,
            { targets: live.join(',') }, instance.id));
    }
    // Cipher: a real card (not a minted copy) may be encoded — the choice
    // answers AFTER the card lands in the graveyard, which is where the
    // encode picks it up.
    if (instance.isToken !== true
        && (state.fields.battlefield[controllerId] || []).some(c => isCreatureNow(state, c))) {
        actions.push(...postChoice(state, choiceTemplateId('hidden_strings', 'encode'), controllerId, { card: instance.id }, instance.id));
    }
    return actions;
};

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    // Rides the EXILED card (flickerwisp's inherited-lifetime lane): fires
    // when the encoded creature deals combat damage to a player.
    ciphered: {
        on: 'DAMAGE_DEALT',
        inherited: true,
        dynamicOnly: true,
        handle: (state, self, action, index) => {
            const p = action.payload as { targetId?: string; sourceId?: string; combat?: boolean };
            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
            if (!loc || loc.fieldName !== 'exile') return [];
            const encodedOn = (self as MtgCardInstance).counters?.encodedOn as string | undefined;
            if (!encodedOn || p.sourceId !== encodedOn || p.combat !== true || !state.players.includes(p.targetId ?? '')) return [];
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, encodedOn)?.playerId;
            if (!controller) return [];
            return postChoice(state, choiceTemplateId('hidden_strings', 'transmit'), controller, { card: self.id }, index);
        },
    },
};

export const choices: NonNullable<MtgCardDef['choices']> = {
    pull: {
        name: 'Hidden Strings: tap, untap, or leave each target?',
        validateAnswer: (_state, choice, answer) => {
            const n = (choice.counters!.targets as string).split(',').length;
            const m = (answer as { modes?: unknown })?.modes;
            return Array.isArray(m) && m.length === n && m.every(x => x === 'tap' || x === 'untap' || x === 'none')
                ? true : `Answer must be { modes: <${n} of tap/untap/none> }.`;
        },
        enumerateAnswers: (_state, choice) => {
            const n = (choice.counters!.targets as string).split(',').length;
            const arms = ['tap', 'untap', 'none'];
            let combos: string[][] = [[]];
            for (let i = 0; i < n; i++) combos = combos.flatMap(c => arms.map(a => [...c, a]));
            return combos.map(modes => ({ modes }));
        },
        resolveChoice: (state, choice, answer, _chooserId) => {
            const ids = (choice.counters!.targets as string).split(',');
            const modes = (answer as { modes: string[] }).modes;
            const actions: GameAction[] = [];
            ids.forEach((id, i) => {
                if (modes[i] === 'none') return;
                if (findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, id)?.fieldName !== 'battlefield') return;
                actions.push(modifyEntityCounter({ entityId: id, counterKey: 'tapped', operation: 'set', value: modes[i] === 'tap' }));
            });
            return actions;
        },
    },
    encode: {
        name: 'Cipher: encode Hidden Strings on a creature you control? (or decline)',
        validateAnswer: (state, _choice, answer, chooserId) => {
            const c = (answer as { creature?: unknown })?.creature;
            if (c == null) return true; // "may"
            const loc = typeof c === 'string' ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, c) : null;
            return loc && loc.fieldName === 'battlefield' && loc.playerId === chooserId
                && isCreatureNow(state, loc.entity as MtgCardInstance)
                ? true : 'Answer must be { creature: <a creature you control> } or {}.';
        },
        enumerateAnswers: (state, _choice, chooserId) => {
            const out: unknown[] = [{}];
            for (const c of state.fields.battlefield[chooserId] || []) {
                if (isCreatureNow(state, c)) out.push({ creature: c.id });
            }
            return out;
        },
        resolveChoice: (state, choice, answer, chooserId) => {
            const cr = (answer as { creature?: string })?.creature;
            if (!cr) return [];
            const cardId = choice.counters!.card as string;
            // The card resolved to the graveyard (or was rerouted — Rest in
            // Peace sends it to exile); encode from wherever it landed. A
            // MISSING card is a bug, never a rules state (the choice freeze
            // holds the zone still) — throw loud (batch 9 C discipline).
            const cardLoc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, cardId);
            if (!cardLoc) throw new Error(`hidden_strings encode: '${cardId}' vanished before encoding`);
            if (findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, cr)?.fieldName !== 'battlefield') return [];
            return [
                moveEntity({ entityId: cardId, toField: 'exile', toPlayerId: chooserId }),
                modifyEntityCounter({ entityId: cardId, counterKey: 'encodedOn', operation: 'set', value: cr }),
                addTrigger({ trigger: {
                    instanceId: `ciphered_${cardId}`,
                    sourceInstanceId: cardId, sourceTemplateId: 'hidden_strings',
                    triggerKey: 'ciphered', order: 0,
                } }),
            ];
        },
    },
    transmit: {
        name: 'Cipher: cast a free copy of Hidden Strings?',
        validateAnswer: (_s, _choice, answer) =>
            typeof (answer as { cast?: unknown })?.cast === 'boolean' ? true : 'Answer must be { cast: boolean }.',
        enumerateAnswers: () => [{ cast: true }, { cast: false }],
        resolveChoice: (state, choice, answer, chooserId) => {
            if ((answer as { cast: boolean }).cast !== true) return [];
            const cardId = choice.counters!.card as string;
            const card = state.players.flatMap(p => state.fields.exile[p] || []).find(c => c.id === cardId);
            if (!card) return [];
            const { actions, ids } = mintSpellCopiesOnStack(state, card, chooserId, 1, choice.id);
            actions.push(...postChoice(state, 'copy_retarget', chooserId, { copy: ids[0]!, cancelable: true, emitCast: true }, choice.id));
            return actions;
        },
    },
};
