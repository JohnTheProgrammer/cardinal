/** Bespoke hooks for vizier_of_tumbling_sands (data half in card.json).
 *  The tap ability untaps ANOTHER permanent; the cycle trigger (the FIRST
 *  cycleTrigger consumer — minted by the CYCLE_CARD chokepoint) untaps any
 *  permanent, aimed through the targeted-trigger pattern. */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { stampTriggerTargets } from '../../utils.js';

const untapTarget = (state: Parameters<NonNullable<MtgCardDef['resolveEffect']>>[0], id: string | undefined) =>
    id && findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, id)?.fieldName === 'battlefield'
        ? [modifyEntityCounter({ entityId: id, counterKey: 'tapped', operation: 'set', value: false })]
        : [];

export const abilities: NonNullable<MtgCardDef['abilities']> = {
    turn: {
        name: 'Vizier: untap another target permanent', tapCost: true,
        validateTargets: (state, targets, _casterId, instance) => {
            const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
            if (!loc || loc.fieldName !== 'battlefield') return 'Requires one target permanent.';
            return targets[0] === instance?.sourceId
                ? 'Vizier must untap ANOTHER permanent.' : true;
        },
        resolveEffect: (state, _instance, _c, targets) => untapTarget(state, targets[0]),
    },
    windfall: {
        activated: false,
        name: 'Vizier (cycled): untap target permanent',
        resolveEffect: (state, _instance, _c, targets) => untapTarget(state, targets[0]),
    },
};

export const choices: NonNullable<MtgCardDef['choices']> = {
    aim: {
        name: 'Vizier cycled: untap which permanent?',
        targeted: true, // stamp-family: CR 115 shroud/hexproof layering
        validateAnswer: (state, _choice, answer) => {
            const t = (answer as { target?: unknown })?.target;
            const loc = typeof t === 'string' ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t) : null;
            return loc && loc.fieldName === 'battlefield' ? true : 'Answer must be { target: <permanent id> }.';
        },
        enumerateAnswers: (state) => {
            const out: unknown[] = [];
            for (const pid of state.players) {
                for (const c of state.fields.battlefield[pid] || []) out.push({ target: c.id });
            }
            return out;
        },
        resolveChoice: (state, _choice, answer) =>
            stampTriggerTargets(state, abilityTemplateId('vizier_of_tumbling_sands', 'windfall'),
                [(answer as { target: string }).target]),
    },
};
