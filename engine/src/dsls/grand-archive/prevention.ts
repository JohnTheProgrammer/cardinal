import { GameState, GameAction, Effect } from '../../engine/types.js';
import { addEffect, removeEffect, modifyEntityCounter, getBehaviorByTemplateId } from '../../engine/index.js';
import { ReplacementBehavior } from '../shared.js';
import { GACounters, GAFields, GACardDef, GAEntityDef } from './types.js';
import { getGrandArchiveDsl } from './dsl-ref.js';

type GAState = GameState<GACounters, GAFields, GACardDef, GAEntityDef>;

// ─── Damage prevention (replacement effects) ─────────────────────────────────────
//
// GA's prevention shields are `kind: 'replacement'` effects that intercept the
// DAMAGE_TARGET *request* (spec §7) and prevent some/all of it. Two keys cover the
// whole suite, dispatched generically by the replaceAction hook (resolveReplacements)
// — no per-card branching:
//   - prevent_1        prevents ONE point of matching damage, then removes itself.
//                      A "prevent the next N" shield is just N of these (they chain:
//                      each reduces the hit by 1 and re-emits, the next one catches
//                      the remainder), so a 5-damage hit against three prevent_1s
//                      lands as 2. Deflecting Edge = 3, Clarent = 1 per unit.
//   - prevent_instance prevents the WHOLE next matching hit once, then removes itself
//                      (Spellshield: Arcane, Barrier Servant). Optional side-effect.
// The static parameters (which damage it filters, the enlighten side-effect) live on
// the SOURCE card's `prevention` config, read via sourceTemplateId — nothing
// mutable is stored on the effect, so the fixed Effect shape suffices.

/** Does a shield with `filter` catch a hit whose combat-ness is `combat`? A combat
 *  DAMAGE_TARGET carries `combat: true`; anything else is non-combat. */
function filterMatches(filter: 'combat' | 'noncombat' | 'any', combat: boolean | undefined): boolean {
    if (filter === 'any') return true;
    return filter === 'combat' ? combat === true : combat !== true;
}

/** The shared matching prelude for both behaviors: a DAMAGE_TARGET at this shield's
 *  target, positive amount, passing the source card's damage-type filter. Returns the
 *  amount + config on a match, or null. */
function match(action: GameAction, effect: Effect): { amount: number; config: NonNullable<GACardDef['prevention']> } | null {
    if (action.type !== 'DAMAGE_TARGET') return null;
    const targetId = action.payload?.targetId as string | undefined;
    const amount = action.payload?.amount as number | undefined;
    if (targetId !== effect.targetId || typeof amount !== 'number' || amount <= 0) return null;
    const config = getBehaviorByTemplateId(getGrandArchiveDsl(), effect.sourceTemplateId).prevention;
    if (!config || !filterMatches(config.filter, action.payload?.combat as boolean | undefined)) return null;
    return { amount, config };
}

export const GA_REPLACEMENTS: Record<string, ReplacementBehavior<GACounters, GAFields, GACardDef, GAEntityDef>> = {
    // Prevent one point: remove self, and re-emit the hit minus 1 (which re-enters
    // the replacement pass and meets the next prevent_1, if any).
    prevent_1: {
        replace: (_state, action, effect) => {
            const m = match(action, effect);
            if (!m) return null;
            const out: GameAction[] = [removeEffect({ instanceId: effect.instanceId })];
            if (m.amount - 1 > 0) out.push({ type: 'DAMAGE_TARGET', payload: { ...action.payload, amount: m.amount - 1 } });
            return out;
        },
    },
    // Prevent the whole hit: remove self; optionally put enlighten on the shielded
    // champion equal to the damage prevented (Spellshield: Arcane).
    prevent_instance: {
        replace: (_state, action, effect) => {
            const m = match(action, effect);
            if (!m) return null;
            const out: GameAction[] = [removeEffect({ instanceId: effect.instanceId })];
            if (m.config.gainEnlighten) {
                out.push(modifyEntityCounter({ entityId: effect.targetId!, counterKey: 'enlighten', operation: 'add', value: m.amount }));
            }
            return out;
        },
    },
};

/** One prevention-shield ADD_EFFECT of the given `key`, on `targetId`, attributed to
 *  `sourceTemplateId` (for its `prevention` config) and disambiguated by `uniq`. */
function shield(key: 'prevent_1' | 'prevent_instance', targetId: string, sourceTemplateId: string, uniq: string): GameAction {
    return addEffect({ effect: {
        instanceId: `${key}_${sourceTemplateId}_${targetId}_${uniq}`,
        sourceInstanceId: targetId,
        sourceTemplateId,
        kind: 'replacement',
        key,
        order: 0,
        targetId,
    } });
}

/** "Prevent the next `points` [filtered] damage to `targetId` this turn" — `points`
 *  chained prevent_1 shields. */
export function grantPreventPoints(targetId: string, points: number, sourceTemplateId: string, uniq: string): GameAction[] {
    return Array.from({ length: points }, (_, i) => shield('prevent_1', targetId, sourceTemplateId, `${uniq}_${i}`));
}

/** "The next time damage would be dealt to `targetId` this turn, prevent it" — one
 *  whole-instance shield. */
export function grantPreventInstance(targetId: string, sourceTemplateId: string, uniq: string): GameAction[] {
    return [shield('prevent_instance', targetId, sourceTemplateId, uniq)];
}

/** End-of-turn cleanup: remove any prevention shield whose source card flags its
 *  prevention `untilEndOfTurn` (all of them today). Called from the End phase. */
export function expireEndOfTurnShields(state: GAState): GameAction[] {
    return (state.effects ?? [])
        .filter(e => e.kind === 'replacement'
            && getBehaviorByTemplateId(getGrandArchiveDsl(), e.sourceTemplateId).prevention?.untilEndOfTurn === true)
        .map(e => removeEffect({ instanceId: e.instanceId }));
}
