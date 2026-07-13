/** Bespoke hooks for culling_ritual (data half in card.json): the sweep
 *  counts only permanents destroyRitual actually moved (indestructible
 *  survivors add no mana), then a manamorphose-style palette choice picks
 *  the B/G split — enumerated as counts-of-B since floating mana is a bag,
 *  not a sequence. */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { addFloatingMana, destroyPermanent, manaValue, postChoice } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) => {
    const actions: GameAction[] = [];
    let destroyed = 0;
    for (const pid of state.players) {
        for (const perm of state.fields.battlefield[pid] || []) {
            const b = getCardBehavior(getMtgDsl(), perm);
            if (b.types.includes('land') || manaValue(b) > 2) continue;
            const kill = destroyPermanent(state, perm.id);
            if (kill.length === 0) continue; // indestructible — not "destroyed this way"
            destroyed += 1;
            actions.push(...kill);
        }
    }
    if (destroyed > 0) {
        actions.push(...postChoice(state, choiceTemplateId('culling_ritual', 'harvest'), controllerId,
            { n: destroyed }, instance.id));
    }
    return actions;
};

export const choices: NonNullable<MtgCardDef['choices']> = {
    harvest: {
        name: 'Culling Ritual: add {B} or {G} for each permanent destroyed',
        validateAnswer: (_state, choice, answer) => {
            const m = (answer as { mana?: unknown })?.mana;
            const n = choice.counters!.n as number;
            return typeof m === 'string' && m.length === n && [...m].every(ch => 'BG'.includes(ch))
                ? true : `Answer must be { mana: <${n} of B/G> }.`;
        },
        enumerateAnswers: (_state, choice) => {
            const n = choice.counters!.n as number;
            const out: unknown[] = [];
            for (let k = 0; k <= n; k++) out.push({ mana: 'B'.repeat(k) + 'G'.repeat(n - k) });
            return out;
        },
        resolveChoice: (_state, _choice, answer, chooserId) =>
            [addFloatingMana(chooserId, (answer as { mana: string }).mana)],
    },
};
