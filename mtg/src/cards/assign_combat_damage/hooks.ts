/** Bespoke hooks for assign_combat_damage — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { assignCombatDamage, attackersNeedingDivision, calculatePower, hasKeyword, lethalRemaining } from '../../utils.js';

export const validateAnswer: NonNullable<MtgCardDef['validateAnswer']> = (state, choice, answer) => {
                const assignments = (answer as { assignments?: unknown })?.assignments;
                if (typeof assignments !== 'object' || assignments === null) {
                    return 'Answer must be { assignments: Record<attackerId, Record<blockerOrPlayerId, number>> }.';
                }
                const step = (choice.counters?.step as 'first' | 'regular' | undefined) ?? 'regular';
                const needed = attackersNeedingDivision(state, step);
                for (const key of Object.keys(assignments)) {
                    if (!needed.includes(key)) return `'${key}' does not divide damage this step.`;
                }
                const active = state.turnState.activePlayerId!;
                const defender = state.players.find(p => p !== active)!;
                const defenderBoard = state.fields.battlefield[defender] || [];
                for (const attackerId of needed) {
                    const division = (assignments as Record<string, unknown>)[attackerId];
                    if (typeof division !== 'object' || division === null) {
                        return `Missing damage division for '${attackerId}'.`;
                    }
                    const attacker = (state.fields.battlefield[active] || []).find(c => c.id === attackerId)!;
                    const trample = hasKeyword(state, attacker, 'trample');
                    const blockers = defenderBoard.filter(b => b.counters?.blocking === attackerId);
                    const blockerIds = new Set(blockers.map(b => b.id));
                    // Trample excess goes to the attack's OBJECTIVE — the
                    // declared planeswalker, or the defending player.
                    const declared = (attacker.counters?.attackTarget as string | undefined) || '';
                    const objective = declared || defender;
                    let total = 0;
                    let playerShare = 0;
                    for (const [targetId, dmg] of Object.entries(division as Record<string, unknown>)) {
                        if (typeof dmg !== 'number' || !Number.isInteger(dmg) || dmg < 0) {
                            return 'Damage assignments must be non-negative integers.';
                        }
                        if (targetId === objective && !blockerIds.has(targetId)) {
                            if (!trample) return `'${attacker.name}' has no trample — it can't assign damage past its blockers.`;
                            playerShare = dmg;
                        } else if (!blockerIds.has(targetId)) {
                            return `'${targetId}' is not blocking '${attackerId}' (excess goes to '${objective}').`;
                        }
                        total += dmg;
                    }
                    const power = Math.max(0, calculatePower(state, attacker)); // negative assigns 0 (CR 107.1b)
                    if (total !== power) {
                        return `'${attacker.name}' must assign exactly ${power} damage (assigned ${total}).`;
                    }
                    if (playerShare > 0) {
                        // Trample's one rule: every blocker gets LETHAL before
                        // any excess tramples through (CR 510.1c-d, 702.19e).
                        for (const blocker of blockers) {
                            const assigned = ((division as Record<string, number>)[blocker.id] ?? 0);
                            if (assigned < lethalRemaining(state, blocker)) {
                                return `Trample requires lethal damage to '${blocker.name}' (${lethalRemaining(state, blocker)}) before excess hits the player.`;
                            }
                        }
                    }
                }
                return true;
            };

            // `{assignments: Record<attackerId, Record<targetId, number>>}` is a
            // nested-number compound the generic candidate soup can't brew — so a
            // seat-blind client hard-stalls in trample / multi-block combat unless
            // this hook offers a legal default. Enumerate ONE deterministic, valid
            // division: dump the attacker's full power onto its first blocker, or —
            // for a trampler — assign each blocker exactly its lethal and trample the
            // excess to the attack's objective (CR 510.1c-e). The client composes any
            // other legal split; validateAnswer stays the authority.
export const enumerateAnswers: NonNullable<MtgCardDef['enumerateAnswers']> = (state, choice) => {
                const step = (choice.counters?.step as 'first' | 'regular' | undefined) ?? 'regular';
                const needed = attackersNeedingDivision(state, step);
                if (needed.length === 0) return [{ assignments: {} }];
                const active = state.turnState.activePlayerId!;
                const defender = state.players.find(p => p !== active)!;
                const defenderBoard = state.fields.battlefield[defender] || [];
                const activeBoard = state.fields.battlefield[active] || [];
                const assignments: Record<string, Record<string, number>> = {};
                for (const attackerId of needed) {
                    const attacker = activeBoard.find(c => c.id === attackerId);
                    if (!attacker) continue;
                    const blockers = defenderBoard.filter(b => b.counters?.blocking === attackerId);
                    if (blockers.length === 0) continue;
                    const power = Math.max(0, calculatePower(state, attacker)); // negative assigns 0 (CR 107.1b)
                    const division: Record<string, number> = {};
                    if (hasKeyword(state, attacker, 'trample')) {
                        const lethals = blockers.map(b => lethalRemaining(state, b, attacker));
                        const sum = lethals.reduce((a, b) => a + b, 0);
                        if (power >= sum) {
                            blockers.forEach((b, i) => { division[b.id] = lethals[i]!; });
                            const excess = power - sum;
                            if (excess > 0) {
                                const objective = (attacker.counters?.attackTarget as string | undefined) || defender;
                                division[objective] = excess;
                            }
                        } else {
                            division[blockers[0]!.id] = power; // can't get everyone to lethal → no trample-through
                        }
                    } else {
                        division[blockers[0]!.id] = power; // dump full power on the first blocker
                    }
                    assignments[attackerId] = division;
                }
                return [{ assignments }];
            };

export const resolveChoice: NonNullable<MtgCardDef['resolveChoice']> = (state, choice, answer) =>
                assignCombatDamage(state,
                    (answer as { assignments: Record<string, Record<string, number>> }).assignments ?? {},
                    (choice.counters?.step as 'first' | 'regular' | undefined) ?? 'regular');
