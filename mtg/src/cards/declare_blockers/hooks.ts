/** Bespoke hooks for declare_blockers — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { calculatePower, currentSubtypes, hasKeyword, instanceColors, isCreatureNow, protectionColors } from '../../utils.js';

export const enumerateAnswers: NonNullable<MtgCardDef['enumerateAnswers']> = (state, _choice, chooserId) => {
                const active = state.turnState.activePlayerId;
                const attackers = (state.fields.battlefield[active ?? ''] || []).filter(c => c.counters?.attacking);
                const out: { blocks: { blockerId: string; attackerId: string }[] }[] = [{ blocks: [] }];
                for (const blocker of state.fields.battlefield[chooserId] || []) {
                    if (!isCreatureNow(state, blocker)) continue;
                    if (blocker.counters?.tapped || hasKeyword(state, blocker, 'cantBlock')) continue;
                    for (const attacker of attackers) {
                        out.push({ blocks: [{ blockerId: blocker.id, attackerId: attacker.id }] });
                    }
                }
                return out;
            };

export const validateAnswer: NonNullable<MtgCardDef['validateAnswer']> = (state, _choice, answer, chooserId) => {
                const blocks = (answer as { blocks?: unknown })?.blocks;
                if (!Array.isArray(blocks) || blocks.some(b => typeof b?.blockerId !== 'string' || typeof b?.attackerId !== 'string')) {
                    return 'Answer must be { blocks: { blockerId, attackerId }[] } (may be empty).';
                }
                const typed = blocks as { blockerId: string; attackerId: string }[];
                if (new Set(typed.map(b => b.blockerId)).size !== typed.length) {
                    return 'A creature can only block one attacker.';
                }
                const board = state.fields.battlefield[chooserId] || [];
                const enemyBoard = state.fields.battlefield[state.turnState.activePlayerId!] || [];
                for (const { blockerId, attackerId } of typed) {
                    const blocker = board.find(c => c.id === blockerId);
                    if (!blocker) return `'${blockerId}' is not a permanent you control.`;
                    if (!isCreatureNow(state, blocker)) return `'${blocker.name}' is not a creature.`;
                    if (blocker.counters?.tapped) return `'${blocker.name}' is tapped and can't block.`;
                    if (hasKeyword(state, blocker, 'cantBlock')) return `'${blocker.name}' can't block this turn.`;
                    const attacker = enemyBoard.find(c => c.id === attackerId);
                    if (!attacker || !attacker.counters?.attacking) {
                        return `'${attackerId}' is not an attacking creature.`;
                    }
                    if (hasKeyword(state, attacker, 'flying')
                        && !hasKeyword(state, blocker, 'flying') && !hasKeyword(state, blocker, 'reach')) {
                        return `'${attacker.name}' has flying and can only be blocked by creatures with flying or reach.`;
                    }
                    if (hasKeyword(state, attacker, 'cantBeBlocked')) {
                        return `'${attacker.name}' can't be blocked this turn.`;
                    }
                    // Landwalk (CR 702.13, Dwarven Grunt's Mountainwalk): the
                    // attacker can't be blocked while the DEFENDING player controls
                    // a permanent of the named land type.
                    const landwalk = getCardBehavior(getMtgDsl(), attacker).landwalkSubtype;
                    if (landwalk !== undefined && board.some(c => currentSubtypes(state, c).includes(landwalk))) {
                        return `'${attacker.name}' has ${landwalk.toLowerCase()}walk and can't be blocked while you control a ${landwalk}.`;
                    }
                    // Protection from a color (CR 702.16e): the protected attacker
                    // can't be blocked by a creature of that color.
                    const attackerProt = protectionColors(state, attacker);
                    if (attackerProt.length > 0) {
                        const clash = instanceColors(blocker).find(c => attackerProt.includes(c));
                        if (clash) return `'${attacker.name}' has protection from ${clash} and can't be blocked by a ${clash} creature.`;
                    }
                    // Blocker-side "can block only creatures with [keyword]"
                    // (Brazen Borrower, Drone token: flying): this blocker may only
                    // block an attacker that has the named keyword.
                    const onlyKw = getCardBehavior(getMtgDsl(), blocker).canBlockOnlyKeyword;
                    if (onlyKw !== undefined && !hasKeyword(state, attacker, onlyKw)) {
                        return `'${blocker.name}' can block only creatures with ${onlyKw}.`;
                    }
                    if (hasKeyword(state, attacker, 'shadow') !== hasKeyword(state, blocker, 'shadow')) {
                        return hasKeyword(state, attacker, 'shadow')
                            ? `'${attacker.name}' has shadow and can only be blocked by creatures with shadow.`
                            : `'${blocker.name}' has shadow and can only block creatures with shadow.`;
                    }
                    const maxBlockerPower = getCardBehavior(getMtgDsl(), attacker).cantBeBlockedByPowerLE;
                    if (maxBlockerPower !== undefined && calculatePower(state, blocker) <= maxBlockerPower) {
                        return `'${attacker.name}' can't be blocked by creatures with power ${maxBlockerPower} or less.`;
                    }
                    // "Can't block or be blocked by creatures without <subtype>"
                    // (Wan Shi Tong's Spirits) — checked from BOTH sides.
                    const blockerRestrict = getCardBehavior(getMtgDsl(), blocker).blockRestrictSubtype;
                    if (blockerRestrict !== undefined && !currentSubtypes(state, attacker).includes(blockerRestrict)) {
                        return `'${blocker.name}' can't block a creature that isn't a ${blockerRestrict}.`;
                    }
                    const attackerRestrict = getCardBehavior(getMtgDsl(), attacker).blockRestrictSubtype;
                    if (attackerRestrict !== undefined && !currentSubtypes(state, blocker).includes(attackerRestrict)) {
                        return `'${attacker.name}' can't be blocked by a creature that isn't a ${attackerRestrict}.`;
                    }
                }
                // Menace / parametric menace validate on the DECLARATION shape.
                const perAttacker = new Map<string, number>();
                for (const { attackerId } of typed) perAttacker.set(attackerId, (perAttacker.get(attackerId) ?? 0) + 1);
                for (const [attackerId, n] of perAttacker) {
                    const attacker = enemyBoard.find(c => c.id === attackerId)!;
                    if (n === 1 && hasKeyword(state, attacker, 'menace')) {
                        return `'${attacker.name}' has menace and can't be blocked by exactly one creature.`;
                    }
                    const min = getCardBehavior(getMtgDsl(), attacker).minBlockers;
                    if (min !== undefined && n > 0 && n < min) {
                        return `'${attacker.name}' can't be blocked except by ${min} or more creatures.`;
                    }
                }
                // "Blocks this turn if able" (Academic Dispute) — the
                // mustAttack mirror: an ABLE must-blocker may not sit out
                // while a blockable attacker exists (CR 509.1c: ability
                // judged against untapped + at least one legal block).
                for (const c of board) {
                    if (!getCardBehavior(getMtgDsl(), c).mustBlock && !hasKeyword(state, c, 'mustBlock')) continue;
                    if (typed.some(b => b.blockerId === c.id)) continue;
                    if (!isCreatureNow(state, c) || c.counters?.tapped || hasKeyword(state, c, 'cantBlock')) continue;
                    const blockable = enemyBoard.some(a => {
                        if (!a.counters?.attacking) return false;
                        if (hasKeyword(state, a, 'cantBeBlocked')) return false;
                        if (hasKeyword(state, a, 'flying')
                            && !hasKeyword(state, c, 'flying') && !hasKeyword(state, c, 'reach')) return false;
                        const prot = protectionColors(state, a);
                        if (prot.length > 0 && instanceColors(c).some(col => prot.includes(col))) return false;
                        const only = getCardBehavior(getMtgDsl(), c).canBlockOnlyKeyword;
                        if (only !== undefined && !hasKeyword(state, a, only)) return false;
                        return true;
                    });
                    if (blockable) return `'${c.name}' blocks this turn if able — it must be declared as a blocker.`;
                }
                return true;
            };

export const resolveChoice: NonNullable<MtgCardDef['resolveChoice']> = (_state, _choice, answer, chooserId) => {
                const blocks = (answer as { blocks: { blockerId: string; attackerId: string }[] }).blocks;
                if (blocks.length === 0) return [];
                return [{ type: 'DECLARE_BLOCKERS', playerId: chooserId, payload: { blocks } }];
            };
