/** Bespoke hooks for declare_attackers — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { modifierAppliesTo } from '@cardinal/engine/dsls/shared.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { hasKeyword, isCreatureNow } from '../../utils.js';

export const enumerateAnswers: NonNullable<MtgCardDef['enumerateAnswers']> = (state, _choice, chooserId) => [
                { attackerIds: [] as string[] },
                ...(state.fields.battlefield[chooserId] || [])
                    .filter(c => isCreatureNow(state, c))
                    .map(c => ({ attackerIds: [c.id] })),
            ];

export const validateAnswer: NonNullable<MtgCardDef['validateAnswer']> = (state, _choice, answer, chooserId) => {
                const ids = (answer as { attackerIds?: unknown })?.attackerIds;
                if (!Array.isArray(ids) || ids.some(i => typeof i !== 'string')) {
                    return 'Answer must be { attackerIds: string[] } (may be empty).';
                }
                if (new Set(ids).size !== ids.length) return 'Duplicate attacker ids.';
                const board = state.fields.battlefield[chooserId] || [];
                // Optional per-attacker objectives: an attacker hits the
                // defending player unless attackTargets names a planeswalker the
                // defender controls (CR 508.1).
                const attackTargets = ((answer as { attackTargets?: unknown }).attackTargets ?? {}) as Record<string, unknown>;
                const defenderId = state.players.find(p => p !== chooserId);
                for (const [attackerId, targetId] of Object.entries(attackTargets)) {
                    if (!(ids as string[]).includes(attackerId)) return `attackTargets names '${attackerId}', which is not attacking.`;
                    if (typeof targetId !== 'string') return 'attackTargets values must be planeswalker or battle ids.';
                    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targetId);
                    const tb = loc ? getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance) : undefined;
                    // Planeswalkers: the defender's. Battles (CR 310): the
                    // ATTACKER's own — its protector is the defender, so the
                    // attack lane is the same, only the controller differs.
                    const legalPw = !!loc && loc.fieldName === 'battlefield' && loc.playerId === defenderId && !!tb && tb.types.includes('planeswalker');
                    const legalBattle = !!loc && loc.fieldName === 'battlefield' && loc.playerId === chooserId && !!tb && tb.types.includes('battle');
                    if (!legalPw && !legalBattle) {
                        return `'${targetId}' is not a planeswalker the defending player controls or a battle you're assaulting.`;
                    }
                }
                for (const id of ids as string[]) {
                    const creature = board.find(c => c.id === id);
                    if (!creature) return `'${id}' is not a permanent you control.`;
                    if (!isCreatureNow(state, creature)) return `'${creature.name}' is not a creature.`;
                    if (creature.counters?.tapped) return `'${creature.name}' is tapped and can't attack.`;
                    if (creature.counters?.summoningSickness && !hasKeyword(state, creature, 'haste')) {
                        return `'${creature.name}' has summoning sickness and can't attack.`;
                    }
                    if (hasKeyword(state, creature, 'defender')) {
                        return `'${creature.name}' has defender and can't attack.`;
                    }
                }
                // Forced attack OBJECTIVES (Gideon's +2 "attacks Gideon if
                // able"): a mustAttack row carrying forcedAttackTarget pins
                // the attacker's objective while that permanent is still
                // attackable; if it left the battlefield the requirement is
                // impossible and ignored (CR 508.1d).
                for (const c of board) {
                    if (!(ids as string[]).includes(c.id)) continue;
                    for (const eff of state.effects ?? []) {
                        if (!modifierAppliesTo(getMtgDsl(), state, eff, c)) continue;
                        const forced = eff.counters?.forcedAttackTarget as string | undefined;
                        if (!forced) continue;
                        const floc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, forced);
                        if (!floc || floc.fieldName !== 'battlefield') continue; // objective gone — free
                        if (attackTargets[c.id] !== forced) {
                            return `'${c.name}' must attack '${(floc.entity as MtgCardInstance).name}' this combat (declare it via attackTargets).`;
                        }
                    }
                }
                // "Attacks each combat if able" (Anje's Ravager, or a granted
                // mustAttack — Dragon's Rage Channeler's delirium): an able
                // must-attacker may not be omitted.
                for (const c of board) {
                    if (!getCardBehavior(getMtgDsl(), c).mustAttack && !hasKeyword(state, c, 'mustAttack')) continue;
                    if ((ids as string[]).includes(c.id)) continue;
                    const able = !c.counters?.tapped
                        && (!c.counters?.summoningSickness || hasKeyword(state, c, 'haste'))
                        && !hasKeyword(state, c, 'defender');
                    if (able) return `'${c.name}' attacks each combat if able — it must be declared.`;
                }
                return true;
            };

export const resolveChoice: NonNullable<MtgCardDef['resolveChoice']> = (_state, _choice, answer, chooserId) => {
                const ids = (answer as { attackerIds: string[] }).attackerIds;
                if (ids.length === 0) return [];
                const attackTargets = (answer as { attackTargets?: Record<string, string> }).attackTargets ?? {};
                return [{ type: 'DECLARE_ATTACKERS', playerId: chooserId, payload: { attackerIds: ids, attackTargets } }];
            };
