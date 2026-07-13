/** Bespoke hooks for invoke_despair (data half in card.json): three
 *  SEQUENTIAL arms ("…, THEN repeat this process for…") — each arm's
 *  "if they can't" is evaluated when that arm happens, not upfront. The
 *  chain lives in one recursive evaluator: a satisfiable arm posts this
 *  card's own pick (the promoted sacrificeModeError law) whose resolver
 *  sacrifices and evaluates the NEXT arm; empty arms fall back (-2 life,
 *  caster draws) and evaluation continues in the same batch. Between arms
 *  nothing can enter or leave the battlefield except the sacrifice itself
 *  (the choice freeze holds; dies-triggers mint but don't resolve), so the
 *  already-sacrificed ids are threaded as an exclusion list instead of
 *  re-reading a stale snapshot. */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction, GameState } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId, primaryType } from '../../types.js';
import { canForceSacrifice, postChoice, sacrificeModeError } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

const ARMS = ['nontoken_or_token', 'enchantment', 'planeswalker'] as const;

const armCandidates = (
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    victim: string,
    mode: string,
    exclude: string[]
): MtgCardInstance[] =>
    (state.fields.battlefield[victim] || []).filter(c =>
        !exclude.includes(c.id) && sacrificeModeError(state, c, mode) === true);

/** Evaluate arms from `armIndex` on: post the first satisfiable arm's pick
 *  (the chain continues from its resolver), folding every empty arm before
 *  it into ONE batched fallback (identical DRAW_CARDs in a batch collapse —
 *  the simultaneity law — so the draw carries a count). */
const evaluateArms = (
    state: GameState<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>,
    victim: string,
    caster: string,
    armIndex: number,
    exclude: string[],
    uniq: string
): GameAction[] => {
    const actions: GameAction[] = [];
    let missed = 0;
    for (let i = armIndex; i < ARMS.length; i++) {
        const mode = ARMS[i]!;
        if (canForceSacrifice(state, victim, caster) && armCandidates(state, victim, mode, exclude).length > 0) {
            if (missed > 0) {
                actions.push(
                    modifyCounter({ counterId: 'health', playerId: victim, operation: 'add', value: -2 * missed }),
                    { type: 'DRAW_CARD', payload: { playerId: caster, count: missed } },
                );
            }
            actions.push(...postChoice(state, choiceTemplateId('invoke_despair', 'arm'), victim, {
                mode, arm: i, caster, exclude: exclude.join(','),
            }, `${uniq}_${i}`));
            return actions;
        }
        missed += 1;
    }
    if (missed > 0) {
        actions.push(
            modifyCounter({ counterId: 'health', playerId: victim, operation: 'add', value: -2 * missed }),
            { type: 'DRAW_CARD', payload: { playerId: caster, count: missed } },
        );
    }
    return actions;
};

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets, casterId) =>
    targets.length === 1 && state.players.includes(targets[0]!) && targets[0] !== casterId
        ? true : 'Requires one target opponent.';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, targets) => {
    const victim = targets[0];
    if (!victim || !state.players.includes(victim)) return [];
    return evaluateArms(state, victim, controllerId, 0, [], instance.id);
};

export const choices: NonNullable<MtgCardDef['choices']> = {
    arm: {
        name: 'Invoke Despair: choose a permanent to sacrifice',
        enumerateAnswers: (state, choice, chooserId) =>
            armCandidates(state, chooserId, choice.counters!.mode as string,
                ((choice.counters!.exclude as string) || '').split(',').filter(Boolean))
                .map(c => ({ sacrifice: c.id })),
        validateAnswer: (state, choice, answer, chooserId) => {
            const t = (answer as { sacrifice?: unknown })?.sacrifice;
            if (typeof t !== 'string') return 'Answer must be { sacrifice: <permanent id> }.';
            if (((choice.counters!.exclude as string) || '').split(',').includes(t)) {
                return 'That permanent was already sacrificed to an earlier arm.';
            }
            const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === t);
            if (!perm) return `'${t}' is not a permanent you control.`;
            return sacrificeModeError(state, perm, choice.counters!.mode as string);
        },
        resolveChoice: (state, choice, answer, chooserId) => {
            const id = (answer as { sacrifice: string }).sacrifice;
            const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === id);
            const permanentType = perm ? primaryType(getCardBehavior(getMtgDsl(), perm)) : 'creature';
            const exclude = [...((choice.counters!.exclude as string) || '').split(',').filter(Boolean), id];
            return [
                { type: 'CREATURE_DIED', payload: { entityId: id, toZone: 'graveyard', controllerId: chooserId, permanentType } },
                // THEN the next arm — evaluated with the fresh exclusion, so
                // sacrificing an enchantment creature to arm 1 empties arm 2.
                ...evaluateArms(state, chooserId, choice.counters!.caster as string,
                    (choice.counters!.arm as number) + 1, exclude, choice.id),
            ];
        },
    },
};
